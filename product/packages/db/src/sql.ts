// Small helpers shared by the projector, the importer and the reads.

import type { DatabaseSync, SQLInputValue, SQLOutputValue, StatementSync } from 'node:sqlite';

export type J = Record<string, unknown>;
export type Row = Record<string, SQLOutputValue>;

/** A value as SQLite takes it: undefined becomes NULL, a boolean 0 or 1, an object its JSON. */
export function sqlv(v: unknown): SQLInputValue {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint') return v;
  if (v instanceof Uint8Array) return v;
  return JSON.stringify(v);
}

export const json = (v: unknown): string => JSON.stringify(v ?? null);
export const parseJson = <T>(s: unknown, fallback: T): T => (typeof s === 'string' ? (JSON.parse(s) as T) : fallback);
export const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const obj = (v: unknown): J | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : undefined);

/** Prepared statements cached per database, so hot paths do not re-prepare. */
export class Statements {
  private readonly cache = new Map<string, StatementSync>();
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
  }
  prepare(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }
  get(sql: string, ...args: unknown[]): Row | undefined {
    return this.prepare(sql).get(...args.map(sqlv));
  }
  all(sql: string, ...args: unknown[]): Row[] {
    return this.prepare(sql).all(...args.map(sqlv));
  }
  run(sql: string, ...args: unknown[]): number {
    return Number(this.prepare(sql).run(...args.map(sqlv)).changes);
  }
}

/** Runs fn inside BEGIN IMMEDIATE and COMMIT, or ROLLBACK when it throws. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw e;
  }
}
