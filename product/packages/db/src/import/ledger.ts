// The import ledger: every record read from the source store gets one row in
// import_records with its verbatim text and what became of it (event, same or
// raw). Nothing is skipped without a row, so the check can match the source
// line by line.

import type { DatabaseSync } from 'node:sqlite';

import type { ActorRef } from '../events.ts';
import { Statements, type J } from '../sql.ts';
import { sha256 } from './normalize.ts';

export interface ImportEvent { type: string; key: string; actor: ActorRef; source: string; origin: J | null; at: string; payload: J }
/**
 * Why a record is raw. The check after an import passes only the expected
 * codes; any other fails it unless the run names that code in allowRaw.
 *   other-voter    another voter’s board document, preserved outside the owner’s projections
 *   no-event-type  a kind the schema has no event type for yet
 *   cache          a session digest; digests are a cache, not events
 *   not-json, malformed, unsafe-id, empty   records ignored by the original server
 *   key-collision  its idempotency key already holds a different record
 */
export type RawCode = 'other-voter' | 'no-event-type' | 'cache' | 'not-json' | 'malformed' | 'unsafe-id' | 'empty' | 'key-collision';
export const EXPECTED_RAW: ReadonlySet<RawCode> = new Set<RawCode>(['other-voter', 'no-event-type', 'cache']);
export const RAW_CODES: readonly RawCode[] = ['other-voter', 'no-event-type', 'cache', 'not-json', 'malformed', 'unsafe-id', 'empty', 'key-collision'];

export interface Outcome { outcome: 'event' | 'same' | 'raw'; eventId?: string; code?: RawCode; reason?: string }
export const raw = (code: RawCode, reason: string): Outcome => ({ outcome: 'raw', code, reason });
/** The code at the front of a stored reason ("other-voter: ..."). */
export const codeOf = (reason: string): string => reason.split(':')[0] ?? '';
export interface SourceRecord { file: string; line: number; raw: string; kind: string; boardId?: string | null }

export interface KindCount { event: number; same: number; raw: number }
export interface Tally {
  records: number;
  added: number;
  counts: Record<string, number>;
  byKind: Record<string, KindCount>;
  rawReasons: Record<string, number>;
  clipped: Record<string, number>;
  files: number;
  fileBytes: number;
}

export const newTally = (): Tally => ({ records: 0, added: 0, counts: {}, byKind: {}, rawReasons: {}, clipped: {}, files: 0, fileBytes: 0 });
const bump = (m: Record<string, number>, k: string, n = 1): void => { m[k] = (m[k] ?? 0) + n; };

export class Ledger {
  readonly q: Statements;
  readonly ownerId: string;
  readonly importId: string;
  readonly startedAt: string;
  readonly tally: Tally = newTally();

  constructor(db: DatabaseSync, ownerId: string, importId: string, startedAt: string) {
    this.q = new Statements(db);
    this.ownerId = ownerId;
    this.importId = importId;
    this.startedAt = startedAt;
  }

  /** Appends one imported event. Its id comes from its key, so two imports of one store give the same ids. */
  emit(e: ImportEvent): Outcome {
    const id = `ev_${sha256(`${this.ownerId}\n${e.key}`).slice(0, 20)}`;
    const payload = JSON.stringify(e.payload);
    const auth = e.actor === 'system' ? 'system' : 'legacy';
    const changes = this.q.run(
      `INSERT INTO events (id, type, version, owner_id, actor, auth, source, idempotency_key, origin, created_at, payload)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      id, e.type, this.ownerId, e.actor, auth, e.source, e.key, e.origin ? JSON.stringify(e.origin) : null, e.at, payload,
    );
    if (changes > 0) {
      this.tally.added += 1;
      bump(this.tally.counts, e.type);
      return { outcome: 'event', eventId: id };
    }
    const held = this.q.get('SELECT id, type, payload FROM events WHERE owner_id = ? AND idempotency_key = ?', this.ownerId, e.key);
    if (held && held.type === e.type && held.payload === payload) return { outcome: 'same', eventId: String(held.id) };
    return raw('key-collision', 'its idempotency key already holds a different record');
  }

  /** Writes the record's ledger row. A record an earlier import already wrote (same file, line and text) adds nothing. */
  record(rec: SourceRecord, out: Outcome): void {
    const outcome = out.outcome === 'raw' || !out.eventId ? 'raw' : out.outcome;
    const reason = outcome === 'raw' ? `${out.code ?? 'malformed'}: ${out.reason ?? 'no event'}` : null;
    const added = this.q.run(
      `INSERT OR IGNORE INTO import_records (owner_id, import_id, file, line, sha256, kind, board_id, outcome, event_id, reason, raw, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      this.ownerId, this.importId, rec.file, rec.line, sha256(rec.raw), rec.kind, rec.boardId ?? null, outcome,
      outcome === 'raw' ? null : out.eventId, reason, rec.raw, this.startedAt,
    );
    this.tally.records += 1;
    const k = (this.tally.byKind[rec.kind] ??= { event: 0, same: 0, raw: 0 });
    // A row that was already there counts as same: an earlier import carried it.
    const shown = added ? outcome : (outcome === 'raw' ? 'raw' : 'same');
    k[shown] += 1;
    if (shown === 'raw') bump(this.tally.rawReasons, `${rec.kind}: ${reason}`);
  }

  clipped(field: string): void { bump(this.tally.clipped, field); }
}
