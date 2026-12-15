// Backups of a data folder: a consistent snapshot of the database (VACUUM INTO,
// never a raw copy of a live file) plus a copy of the blob store, with a
// manifest of row counts. Blobs never change after they are written and are
// written before the rows that name them, so copying them after the snapshot
// gives every blob the snapshot needs.
//
// A restore goes only into an empty folder, checks the snapshot first, and
// checks the restored folder's counts against the manifest.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { BlobStore } from './blobs.ts';
import { refuseLiveStore } from './guard.ts';
import { BLOB_DIR, DB_FILE, openDataFolder, SCHEMA_VERSION, type DataFolder } from './open.ts';

export const MANIFEST_FILE = 'manifest.json';

export interface SnapshotManifest { kind: 'humanctl-snapshot'; createdAt: string; schemaVersion: number; database: string; counts: Record<string, number>; blobs: number; blobBytes: number }

export function tableCounts(db: DatabaseSync): Record<string, number> {
  const out: Record<string, number> = {};
  const names = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map((r) => String(r.name));
  for (const t of names) out[t] = Number(db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get()?.n);
  return out;
}

function emptyOrMissing(dir: string): boolean {
  try { return fs.readdirSync(dir).length === 0; } catch { return !fs.existsSync(dir); }
}

/** Writes a snapshot of the folder into outDir, which must be empty or not exist yet. */
export function backupDataFolder(folder: DataFolder, outDir: string): SnapshotManifest {
  refuseLiveStore(outDir, 'backup folder');
  if (!emptyOrMissing(outDir)) throw new Error(`refusing backup into ${outDir}: it is not empty`);
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const dbOut = path.join(outDir, DB_FILE);
  folder.db.prepare('VACUUM INTO ?').run(dbOut);
  const outBlobs = new BlobStore(path.join(outDir, BLOB_DIR));
  // The blobs folder is made even when there are none, so a new store's first backup restores (it held no blobs/ and
  // restore failed on its copy).
  fs.mkdirSync(path.join(outDir, BLOB_DIR), { recursive: true, mode: 0o700 });
  let blobBytes = 0;
  const shas = folder.blobs.list();
  for (const sha of shas) {
    const dest = outBlobs.pathOf(sha);
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    fs.copyFileSync(folder.blobs.pathOf(sha), dest, fs.constants.COPYFILE_EXCL);
    blobBytes += fs.statSync(dest).size;
  }
  const snap = new DatabaseSync(dbOut, { readOnly: true });
  const counts = tableCounts(snap);
  snap.close();
  const manifest: SnapshotManifest = { kind: 'humanctl-snapshot', createdAt: new Date().toISOString(), schemaVersion: SCHEMA_VERSION, database: DB_FILE, counts, blobs: shas.length, blobBytes };
  fs.writeFileSync(path.join(outDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 1)}\n`, { mode: 0o600 });
  return manifest;
}

/** Checks a snapshot without changing it: integrity, counts against the manifest, every blob's hash. */
export function verifySnapshot(dir: string): { ok: boolean; problems: string[]; manifest: SnapshotManifest | null } {
  const problems: string[] = [];
  let manifest: SnapshotManifest | null = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST_FILE), 'utf8')) as SnapshotManifest; } catch { return { ok: false, problems: ['no readable manifest.json'], manifest }; }
  if (manifest.kind !== 'humanctl-snapshot') problems.push('manifest.json is not a humanctl snapshot');
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path.join(dir, DB_FILE), { readOnly: true });
    const integrity = String(db.prepare('PRAGMA integrity_check').get()?.integrity_check);
    if (integrity !== 'ok') problems.push(`integrity_check: ${integrity.slice(0, 200)}`);
    const counts = tableCounts(db);
    for (const [t, n] of Object.entries(manifest.counts)) if (counts[t] !== n) problems.push(`${t}: ${counts[t] ?? 'missing'} rows, the manifest says ${n}`);
  } catch (e) {
    problems.push(`database: ${(e as Error).message}`);
  } finally { db?.close(); }
  const blobs = new BlobStore(path.join(dir, BLOB_DIR));
  const shas = blobs.list();
  if (shas.length !== manifest.blobs) problems.push(`${shas.length} blobs, the manifest says ${manifest.blobs}`);
  for (const sha of shas) if (!blobs.verify(sha)) problems.push(`blob ${sha.slice(0, 12)} does not hash to its name`);
  return { ok: problems.length === 0, problems, manifest };
}

/** Restores a snapshot into an empty folder and checks the result. Returns the restored counts. */
export function restoreDataFolder(snapshotDir: string, targetDir: string): Record<string, number> {
  refuseLiveStore(targetDir, 'restore folder');
  if (!emptyOrMissing(targetDir)) throw new Error(`refusing restore into ${targetDir}: it is not empty`);
  const v = verifySnapshot(snapshotDir);
  if (!v.ok || !v.manifest) throw new Error(`snapshot ${snapshotDir} failed its check: ${v.problems.join('; ')}`);
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
  fs.copyFileSync(path.join(snapshotDir, DB_FILE), path.join(targetDir, DB_FILE), fs.constants.COPYFILE_EXCL);
  // A snapshot made before backups always wrote blobs/ has none when it holds no blobs (verifySnapshot has checked the
  // count against the manifest): there is nothing to copy.
  if (fs.existsSync(path.join(snapshotDir, BLOB_DIR))) fs.cpSync(path.join(snapshotDir, BLOB_DIR), path.join(targetDir, BLOB_DIR), { recursive: true, errorOnExist: true, force: false });
  const folder = openDataFolder(targetDir);
  try {
    const counts = tableCounts(folder.db);
    const diff = Object.entries(v.manifest.counts).filter(([t, n]) => counts[t] !== n);
    if (diff.length) throw new Error(`restored folder differs from the manifest: ${diff.map(([t, n]) => `${t} ${counts[t] ?? 'missing'} of ${n}`).join(', ')}`);
    return counts;
  } finally { folder.db.close(); }
}
