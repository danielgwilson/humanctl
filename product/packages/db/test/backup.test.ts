import fs from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { backupDataFolder, importStore, install, liveStoreDir, LiveStoreError, openDataFolder, restoreDataFolder, tableCounts, verifySnapshot } from '../src/index.ts';
import { OWNER, tempDir, writeStore } from './fixture.ts';

const HOME0 = process.env.HOME;
beforeAll(() => { process.env.HOME = tempDir('home'); });
afterAll(() => { process.env.HOME = HOME0; });

function imported() {
  const dir = tempDir('bk');
  const { store } = writeStore(dir);
  const folder = openDataFolder(path.join(dir, 'data'));
  importStore(folder.db, folder.blobs, { store, owner: OWNER });
  return { dir, folder };
}

describe('backups', () => {
  it('writes a snapshot that restores into an empty folder with equal counts and blobs', () => {
    const { dir, folder } = imported();
    const snap = path.join(dir, 'snap');
    const m = backupDataFolder(folder, snap);
    expect(m.counts.events).toBeGreaterThan(20);
    expect(m.blobs).toBe(folder.blobs.list().length);
    expect(verifySnapshot(snap).ok).toBe(true);

    // The live folder keeps taking writes after the snapshot; the snapshot does not move.
    folder.db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('later', 'x', 'now')`).run();

    const target = path.join(tempDir('restore'), 'data');
    const counts = restoreDataFolder(snap, target);
    expect(counts).toEqual(m.counts);
    const back = openDataFolder(target);
    expect(tableCounts(back.db)).toEqual(m.counts);
    expect(back.blobs.list()).toEqual(folder.blobs.list());
    for (const sha of back.blobs.list()) expect(back.blobs.verify(sha)).toBe(true);
    expect(back.db.prepare(`SELECT v FROM votes`).get()?.v).toBe('partly');
  });

  it("restores a new store's first backup, which holds no blobs, and an older snapshot with no blobs folder", () => {
    // A backup with no blobs can omit the blobs directory. Restore should handle the missing directory.
    const dir = tempDir('noblobs');
    const folder = openDataFolder(path.join(dir, 'data'));
    install(folder.db, OWNER);
    const snap = path.join(dir, 'snap');
    expect(backupDataFolder(folder, snap)).toMatchObject({ blobs: 0 });
    expect(fs.statSync(path.join(snap, 'blobs')).isDirectory()).toBe(true);
    const counts = restoreDataFolder(snap, path.join(dir, 'restored'));
    expect(counts).toEqual(tableCounts(folder.db));
    // A snapshot from before this fix: no blobs/ at all.
    const old = path.join(dir, 'old');
    backupDataFolder(folder, old);
    fs.rmSync(path.join(old, 'blobs'), { recursive: true });
    expect(verifySnapshot(old)).toMatchObject({ ok: true });
    expect(restoreDataFolder(old, path.join(dir, 'restored-old'))).toEqual(tableCounts(folder.db));
    folder.db.close();
  });

  it('rejects a snapshot with listed blobs but no blobs directory before writing any files', () => {
    const { dir, folder } = imported();
    const snap = path.join(dir, 'snap-lost');
    const m = backupDataFolder(folder, snap);
    expect(m.blobs).toBeGreaterThan(0);
    fs.rmSync(path.join(snap, 'blobs'), { recursive: true });
    expect(verifySnapshot(snap)).toMatchObject({ ok: false, problems: [`0 blobs, the manifest says ${m.blobs}`] });
    const target = path.join(dir, 'restored-lost');
    expect(() => restoreDataFolder(snap, target)).toThrow(new RegExp(`failed its check: 0 blobs, the manifest says ${m.blobs}`));
    expect(fs.existsSync(target)).toBe(false);
    folder.db.close();
  });

  it('refuses a non-empty target, a target in today\'s store, and a damaged snapshot', () => {
    const { dir, folder } = imported();
    const snap = path.join(dir, 'snap');
    backupDataFolder(folder, snap);
    expect(() => backupDataFolder(folder, snap)).toThrow(/not empty/);
    expect(() => backupDataFolder(folder, path.join(liveStoreDir(), 'backup'))).toThrow(LiveStoreError);
    const busy = tempDir('busy');
    fs.writeFileSync(path.join(busy, 'x'), 'x');
    expect(() => restoreDataFolder(snap, busy)).toThrow(/not empty/);

    const sha = folder.blobs.list()[0]!;
    const blob = path.join(snap, 'blobs', sha.slice(0, 2), sha);
    fs.chmodSync(blob, 0o600);
    fs.writeFileSync(blob, 'damaged');
    expect(verifySnapshot(snap).ok).toBe(false);
    expect(() => restoreDataFolder(snap, path.join(tempDir('restore2'), 'data'))).toThrow(/failed its check/);
  });
});
