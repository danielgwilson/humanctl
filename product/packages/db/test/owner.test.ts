// The check fails when the import would hide votes or keep records raw for a
// reason nobody allowed: a wrong owner voter, an unexpected raw reason, an
// idempotency collision, a store entry that was not copied, a feed field that
// differs from the source.

import fs from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkImport, importStore, openDataFolder, OwnerVoterError } from '../src/index.ts';
import { OWNER, tempDir, writeStore } from './fixture.ts';

const ALLOW = { allowRaw: ['not-json', 'unsafe-id'] };
const HOME0 = process.env.HOME;
beforeAll(() => { process.env.HOME = tempDir('home'); });
afterAll(() => { process.env.HOME = HOME0; });

function setup(tag: string) {
  const dir = tempDir(tag);
  const { store } = writeStore(dir);
  return { store, folder: openDataFolder(path.join(dir, 'data')) };
}

describe('the owner\'s voter', () => {
  it('is read from the store, not made from the name', () => {
    const { store, folder } = setup('own-name');
    const r = importStore(folder.db, folder.blobs, { store, owner: { email: OWNER.email, name: 'Robin Lee' } });
    expect(r.ownerVoter).toBe('robin');
    expect(r.ownerVoterFrom).toBe('store');
    expect(r.voters.map((v) => `${v.voter}:${v.lines}`)).toEqual(['robin:7', 'room:3']);
    expect(folder.db.prepare('SELECT COUNT(*) AS n FROM votes').get()?.n).toBe(1);
    expect(checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW).ok).toBe(true);
  });

  it('fails the check when the voter given has no documents and another voter does', () => {
    const { store, folder } = setup('own-none');
    const r = importStore(folder.db, folder.blobs, { store, owner: { ...OWNER, voterId: 'robin-lee' } });
    expect(folder.db.prepare('SELECT COUNT(*) AS n FROM votes').get()?.n).toBe(0);
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.ok).toBe(false);
    expect(c.problems.some((p) => p.includes('robin-lee has no board documents'))).toBe(true);
    expect(c.rawCodes['other-voter']).toBe(10);
  });

  it('fails the check when another voter has more documents than the one given', () => {
    const { store, folder } = setup('own-room');
    const r = importStore(folder.db, folder.blobs, { store, owner: { ...OWNER, voterId: 'room' } });
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.ok).toBe(false);
    expect(c.problems.some((p) => p.includes('voter robin has 7 board document lines, more than the owner\'s voter room'))).toBe(true);
  });

  it('refuses to guess between two voters with the same weight, and a voter other than the one this folder links', () => {
    const { store, folder } = setup('own-tie');
    fs.appendFileSync(path.join(store, 'decks', 'b1', 'db.jsonl'), ['voters/room', 'snap/room/notes/c1', 'snap/room/pins/c2', 'log/room-2-cccc'].map((p, i) => JSON.stringify({ v: 20 + i, path: p, op: 'set', data: { voter: 'room' }, t: '2026-11-20T11:00:00.000Z' })).join('\n') + '\n');
    expect(() => importStore(folder.db, folder.blobs, { store, owner: OWNER })).toThrow(OwnerVoterError);
    const ok = setup('own-linked');
    importStore(ok.folder.db, ok.folder.blobs, { store: ok.store, owner: OWNER });
    expect(() => importStore(ok.folder.db, ok.folder.blobs, { store: ok.store, owner: { ...OWNER, voterId: 'room' } })).toThrow(/answers as robin/);
  });
});

describe('the check fails loudly', () => {
  it('on raw records with a reason nobody allowed', () => {
    const { store, folder } = setup('raw-codes');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter);
    expect(c.ok).toBe(false);
    expect(c.rawCodes).toEqual({ 'not-json': 2, 'unsafe-id': 1, 'cache': 1, 'no-event-type': 2, 'other-voter': 3 });
    expect(c.problems.filter((p) => p.includes('kept raw with reason'))).toEqual([
      '2 records kept raw with reason not-json; see rawReasons (allow with --allow-raw not-json)',
      '1 records kept raw with reason unsafe-id; see rawReasons (allow with --allow-raw unsafe-id)',
    ]);
  });

  it('on an idempotency key that already holds a different record', () => {
    const { store, folder } = setup('collide');
    const line = { kind: 'machine', id: 'm1', ts: new Date(Date.UTC(2026, 10, 20, 10, 14)).toISOString(), origin: { host: 'hub', workspace: 'hub' }, payload: { host: 'mac', name: 'Other name' } };
    fs.appendFileSync(path.join(store, 'ingest.jsonl'), `${JSON.stringify(line)}\n`);
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.ok).toBe(false);
    expect(c.rawCodes['key-collision']).toBe(1);
    expect(c.problems).toContain('1 records kept raw with reason key-collision; see rawReasons (allow with --allow-raw key-collision)');
  });

  it('on a store entry that was not copied, unless the run allows it, and lists it either way', () => {
    const { store, folder } = setup('skip');
    fs.symlinkSync('/etc/hostname', path.join(store, 'voice', 'link.webm'));
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    expect(r.skipped).toEqual([{ path: 'voice/link.webm', why: 'symlink (not followed)' }]);
    const strict = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(strict.ok).toBe(false);
    expect(strict.problems).toContain('store entry voice/link.webm was not copied: symlink (not followed) (allow with --allow-skipped)');
    const loose = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, { ...ALLOW, allowSkipped: true });
    expect(loose.ok).toBe(true);
    expect(loose.skipped).toHaveLength(1);
  });

  it('on imported text shorter than its source, and on an import that says it shortened anything', () => {
    const { store, folder } = setup('clip');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    expect(checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW).clipped).toEqual({});
    folder.db.exec(`UPDATE posts SET summary = substr(summary, 1, 1000) WHERE post_id = 'p3'`);
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.ok).toBe(false);
    expect(c.clipped).toEqual({ 'post.summary': 1 });
    expect(c.problems).toContain('post post:mac/repo-a/p3: summary is shorter than its source (1000 of 5000 characters)');

    const fresh = setup('clip-tally');
    const r2 = importStore(fresh.folder.db, fresh.folder.blobs, { store: fresh.store, owner: OWNER });
    fresh.folder.db.prepare(`INSERT INTO imports (owner_id, import_id, source, source_digest, added, skipped, counts, unplaced, started_at, finished_at) VALUES (?, 'imp_x', 'hub-store', 'd', 0, 0, '{}', ?, '9999-01-01T00:00:00.000Z', '9999-01-01T00:00:00.000Z')`)
      .run(r2.ownerId, JSON.stringify({ clipped: { 'post.title': 2 } }));
    const c2 = checkImport(fresh.folder.db, fresh.folder.blobs, fresh.store, r2.ownerId, r2.ownerVoter, ALLOW);
    expect(c2.ok).toBe(false);
    expect(c2.clipped).toEqual({ 'import:post.title': 2 });
  });

  it('on a feed field that differs from the source', () => {
    const { store, folder } = setup('feed');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    folder.db.exec(`UPDATE posts SET title = 'changed', status = 'fyi' WHERE post_id = 'p1'`);
    folder.db.exec(`DELETE FROM reactions`);
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.ok).toBe(false);
    expect(c.problems).toEqual(expect.arrayContaining(['post post:mac/repo-a/p1: title differs from the source', 'post post:mac/repo-a/p1: status differs from the source']));
    expect(c.problems.some((p) => p.startsWith('reaction post:mac/repo-a/p1'))).toBe(true);
  });
});
