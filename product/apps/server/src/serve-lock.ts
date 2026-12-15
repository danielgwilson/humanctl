// One server per data folder: every serve, the live unit included, holds a kernel lock on <data>/serve.lock for its
// life, and a second serve on the same folder is refused while the first runs. The lock is SQLite's on that file (an
// exclusive transaction in exclusive locking mode, an fcntl lock on an fd the connection keeps open): the kernel drops
// it when the process ends, however it ends, so a killed or crashed server never leaves a lock behind, and nothing
// (no pid, no marker) is written into the file. The file sits in the folder, so any spelling of the folder (relative,
// with .., through a symlink) reaches the same lock. Imports skip the legacy serve.lock file, which recorded a
// process id.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SERVE_LOCK = 'serve.lock';

export class ServeLockError extends Error {
  constructor(dir: string) {
    super(`another server is serving ${dir}; stop it first, or pick another folder`);
    this.name = 'ServeLockError';
  }
}

/** The connections that hold a lock, kept so the process holds them until it ends or releases them. */
const held = new Set<DatabaseSync>();

/** Takes the folder's serve lock, or throws ServeLockError when another running server holds it. Returns the release. */
export function takeServeLock(dir: string): () => void {
  const db = new DatabaseSync(path.join(dir, SERVE_LOCK));
  try {
    db.exec('PRAGMA journal_mode = OFF');
    db.exec('PRAGMA locking_mode = EXCLUSIVE');
    db.exec('BEGIN EXCLUSIVE');
  } catch (e) {
    db.close();
    if (/locked|busy/i.test((e as Error).message)) throw new ServeLockError(dir);
    throw e;
  }
  held.add(db);
  return () => { if (held.delete(db)) { try { db.close(); } catch { /* closed */ } } };
}
