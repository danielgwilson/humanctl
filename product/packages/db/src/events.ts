// The event log. Every domain write is one row appended to `events`; the
// projector (project.ts) is the only writer of the projection tables. Rows are
// never updated or deleted (schema.sql has triggers that refuse it).

import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { project, type ProjectResult } from './project.ts';
import { Statements, transaction, type J } from './sql.ts';

/** How the actor signed in (events.auth). */
export type Auth = 'proxy' | 'better-auth' | 'token' | 'legacy' | 'system';

/** Who wrote an event (events.actor). machine: is for imported agent writes only. */
export type ActorRef = `user:${string}` | `token:${string}` | `machine:${string}` | 'system';

export type EventSource = 'page' | 'api' | 'cli' | 'install' | `import:${string}`;

export interface NewEvent {
  type: string;
  ownerId: string;
  actor: ActorRef;
  auth: Auth;
  source: EventSource;
  payload: J;
  idempotencyKey?: string | null;
  origin?: J | null;
  /** Server time when omitted. Imported events keep their source time. */
  createdAt?: string;
  /** Random when omitted. The importer derives it from the idempotency key. */
  id?: string;
}

export interface Appended { seq: number; id: string; deduped: boolean }

/** The pairs the events table accepts (its CHECK says the same). */
export function authFits(actor: ActorRef, auth: Auth): boolean {
  if (actor === 'system') return auth === 'system';
  if (actor.startsWith('user:')) return auth === 'proxy' || auth === 'better-auth' || auth === 'legacy';
  if (actor.startsWith('token:')) return auth === 'token';
  if (actor.startsWith('machine:')) return auth === 'legacy';
  return false;
}

export const newEventId = (): string => `ev_${crypto.randomBytes(10).toString('hex')}`;

/**
 * Appends one event. A repeat of an idempotency key appends nothing and
 * returns the event that holds the key, with deduped: true.
 * Call inside a transaction when the projection must move with it (commit).
 */
export function appendEvent(db: DatabaseSync, e: NewEvent, q: Statements = new Statements(db)): Appended {
  if (!authFits(e.actor, e.auth)) throw new Error(`actor ${e.actor.split(':')[0]} cannot sign in with ${e.auth}`);
  const id = e.id ?? newEventId();
  const key = e.idempotencyKey ?? null;
  const row = q.get(
    `INSERT INTO events (id, type, version, owner_id, actor, auth, source, idempotency_key, origin, created_at, payload)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING seq`,
    id, e.type, e.ownerId, e.actor, e.auth, e.source, key, e.origin ? JSON.stringify(e.origin) : null,
    e.createdAt ?? new Date().toISOString(), JSON.stringify(e.payload),
  );
  if (row) return { seq: Number(row.seq), id, deduped: false };
  const held = key !== null
    ? q.get('SELECT seq, id FROM events WHERE owner_id = ? AND idempotency_key = ?', e.ownerId, key)
    : q.get('SELECT seq, id FROM events WHERE id = ?', id);
  if (!held) throw new Error('event was neither appended nor found');
  return { seq: Number(held.seq), id: String(held.id), deduped: true };
}

export interface Committed { events: Appended[]; projected: ProjectResult }

/** Appends events and moves the projections in one transaction. */
export function commit(db: DatabaseSync, events: NewEvent[]): Committed {
  return transaction(db, () => {
    const q = new Statements(db);
    const out = events.map((e) => appendEvent(db, e, q));
    return { events: out, projected: project(db) };
  });
}

export interface EventRow {
  seq: number; id: string; type: string; version: number; owner_id: string; actor: string; auth: Auth;
  source: string; idempotency_key: string | null; origin: string | null; created_at: string; payload: string;
}

export function lastSeq(db: DatabaseSync): number {
  return Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n);
}
