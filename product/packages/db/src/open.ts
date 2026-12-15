// The data folder of the new app: one SQLite file and a blob folder.
//
//   <dir>/humanctl.sqlite   events, projections, settings, users, the import ledger
//   <dir>/blobs/            files, content-addressed (blobs.ts)
//
// The folder may not be, contain or sit inside today's store (guard.ts).

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { BlobStore } from './blobs.ts';
import { refuseLiveStore } from './guard.ts';
import { migrate } from './migrate.ts';

export const SCHEMA_VERSION = 11;
export const DB_FILE = 'humanctl.sqlite';
export const BLOB_DIR = 'blobs';
const SCHEMA_FILE = path.join(import.meta.dirname, '..', 'schema.sql');

export function schemaSql(): string {
  return fs.readFileSync(SCHEMA_FILE, 'utf8');
}

/** Opens a database file, creating the schema when the file is new. */
export function openDatabase(file: string, opts: { readOnly?: boolean } = {}): DatabaseSync {
  refuseLiveStore(file, 'database');
  if (opts.readOnly) {
    const db = new DatabaseSync(file, { readOnly: true });
    checkVersion(db, file);
    return db;
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  // The wait first: a second process opening the file (the server starting while a backup runs) waits for the lock.
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  // Without this, INSERT OR REPLACE deletes a conflicting row without firing the append-only DELETE triggers.
  db.exec('PRAGMA recursive_triggers = ON');
  const tables = db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'`).get();
  if (Number(tables?.n) === 0) db.exec(schemaSql());
  else migrate(db, SCHEMA_VERSION);
  checkVersion(db, file);
  return db;
}

function checkVersion(db: DatabaseSync, file: string): void {
  const v = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (v !== SCHEMA_VERSION) {
    db.close();
    throw new Error(`${file} has schema version ${v}; this build reads version ${SCHEMA_VERSION}. Nothing was changed.`);
  }
}

export interface DataFolder { dir: string; file: string; db: DatabaseSync; blobs: BlobStore }

/** Opens (or creates) a data folder. */
export function openDataFolder(dir: string): DataFolder {
  refuseLiveStore(dir, 'data folder');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, DB_FILE);
  const db = openDatabase(file);
  return { dir, file, db, blobs: new BlobStore(path.join(dir, BLOB_DIR)) };
}
