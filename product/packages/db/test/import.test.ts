import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkImport, commit, importStore, liveStoreDir, LiveStoreError, openDataFolder, PROJECTION_TABLES, reproject, type DataFolder } from '../src/index.ts';
import { fingerprint, makeReadOnly, OWNER, tempDir, writeStore } from './fixture.ts';

// The fixture holds a torn line and an unsafe post id on purpose; a real run allows these codes by name.
const ALLOW = { allowRaw: ['not-json', 'unsafe-id'] };

const HOME0 = process.env.HOME;
let home: string;
beforeAll(() => { home = tempDir('home'); process.env.HOME = home; });
afterAll(() => { process.env.HOME = HOME0; });

function hashTables(db: DatabaseSync, tables: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of tables) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all();
    const pk = cols.filter((c) => Number(c.pk) > 0).sort((a, b) => Number(a.pk) - Number(b.pk)).map((c) => String(c.name));
    const rows = db.prepare(`SELECT * FROM ${t} ORDER BY ${(pk.length ? pk : cols.map((c) => String(c.name))).join(', ')}`).all();
    out[t] = crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  }
  return out;
}

function fresh(tag: string, tokens?: Record<string, unknown>): { folder: DataFolder; store: string; voiceId: string } {
  const dir = tempDir(tag);
  const { store, voiceId } = writeStore(dir, tokens ? { tokens } : {});
  return { folder: openDataFolder(path.join(dir, 'data')), store, voiceId };
}

describe('import of a copy of today\'s store', () => {
  it('carries every record and file, and the check finds no difference', () => {
    const { folder, store } = fresh('imp');
    const restore = makeReadOnly(store);
    const before = fingerprint(store);
    let r;
    try { r = importStore(folder.db, folder.blobs, { store, owner: OWNER }); } finally { restore(); }
    expect(fingerprint(store)).toEqual(before);

    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.problems).toEqual([]);
    expect(c.ok).toBe(true);
    // serve.lock is the only file left out.
    expect(c.files.source).toBe(c.files.matched);
    expect(c.files.source).toBe(11);
    // 22 log lines (one empty line is not a record), 11 board lines, 1 manifest.
    const total = (k: 'source' | 'event' | 'same' | 'raw'): number => c.kinds.reduce((n, x) => n + x[k], 0);
    expect(total('source')).toBe(34);
    expect(total('event') + total('same') + total('raw')).toBe(34);
    const kind = (k: string) => c.kinds.find((x) => x.kind === k);
    expect(kind('machine')).toMatchObject({ source: 2, event: 1, same: 1, raw: 0 });
    expect(kind('digest')).toMatchObject({ source: 1, raw: 1 });
    expect(kind('pulse')).toMatchObject({ source: 1, raw: 1 });
    expect(kind('(not JSON)')).toMatchObject({ source: 1, raw: 1 });
    expect(kind('post')).toMatchObject({ source: 5, event: 4, raw: 1 });
    expect(kind('board doc snap/votes')).toMatchObject({ source: 3, event: 2, raw: 1 });
    expect(kind('board doc snap/settings')).toMatchObject({ source: 1, raw: 1 });
    expect(Object.keys(c.rawReasons).some((k) => k.includes('another voter'))).toBe(true);
    expect(r.tally.clipped).toEqual({});
    expect(c.clipped).toEqual({});
  });

  it('keeps every raw record verbatim, and every imported text at full length', () => {
    const { folder, store } = fresh('raw');
    importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const lines = fs.readFileSync(path.join(store, 'ingest.jsonl'), 'utf8').split('\n').filter(Boolean);
    const rows = folder.db.prepare(`SELECT raw FROM import_records WHERE file = 'ingest.jsonl' ORDER BY line`).all().map((x) => String(x.raw));
    expect(rows).toEqual(lines);
    const p3 = folder.db.prepare(`SELECT length(title) AS t, length(summary) AS s, length(body) AS b, length(agent) AS a FROM posts WHERE post_id = 'p3'`).get();
    expect(p3).toEqual({ t: 400, s: 5000, b: 6000, a: 100 });
    expect(folder.db.prepare(`SELECT length(body) AS b FROM posts WHERE post_id = 'p2'`).get()?.b).toBe(4500);
    const ev = JSON.parse(String(folder.db.prepare(`SELECT payload FROM events WHERE type = 'post.put' AND payload LIKE '%"id":"p3"%'`).get()?.payload)) as { summary: string };
    expect(ev.summary).toHaveLength(5000);
    const other = folder.db.prepare(`SELECT COUNT(*) AS n FROM import_records WHERE outcome = 'raw' AND reason LIKE 'other-voter:%'`).get();
    expect(Number(other?.n)).toBe(3);
  });

  it('projects the owner\'s board answers and leaves other voters out of the projections', () => {
    const { folder, store } = fresh('proj');
    importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const q = (sql: string) => folder.db.prepare(sql).all();
    expect(q(`SELECT voter_id, card_id, v, prev FROM votes`)).toEqual([{ voter_id: 'robin', card_id: 'c1', v: 'partly', prev: 'agree' }]);
    expect(q(`SELECT voter_id FROM voters ORDER BY voter_id`).map((x) => x.voter_id)).toEqual(['robin']);
    expect(q(`SELECT card_id FROM board_cards ORDER BY position`).map((x) => x.card_id)).toEqual(['c1', 'c2']);
    expect(q(`SELECT kind, post_id FROM posts ORDER BY item_key`).map((x) => `${String(x.kind)}:${String(x.post_id)}`)).toEqual(['note:n1', 'post:p1', 'post:p2', 'post:p3']);
    const p1 = folder.db.prepare(`SELECT blocks FROM posts WHERE post_id = 'p1'`).get();
    expect(JSON.parse(String(p1?.blocks)).map((b: { type: string }) => b.type)).toEqual(['media', 'check', 'link', 'stats']);
    expect(q(`SELECT choice_id, outcome FROM answers`)).toEqual([{ choice_id: 'yes', outcome: 'held' }]);
    expect(q(`SELECT COUNT(*) AS n FROM replies`)).toEqual([{ n: 2 }]);
  });

  it('imports today\'s calls as sealed predictions with empty odds, and indexes card text and notes', () => {
    const { folder, store } = fresh('pred');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const rows = folder.db.prepare(`SELECT card_id, predictor, pick, odds, why, source, card_rev = (SELECT rev FROM board_cards WHERE card_id = 'c1') AS same_rev FROM predictions ORDER BY predictor`).all();
    expect(rows).toEqual([
      { card_id: 'c1', predictor: 'Claude', pick: 'agree', odds: '{}', why: 'The user requested it', source: 'import', same_rev: 1 },
      { card_id: 'c1', predictor: 'second', pick: 'partly', odds: '{}', why: null, source: 'import', same_rev: 1 },
    ]);
    const hit = (term: string) => folder.db.prepare(`SELECT kind, board_id, card_id FROM board_text WHERE board_text MATCH ? ORDER BY kind`).all(term);
    expect(hit('search')).toEqual([{ kind: 'card', board_id: 'b1', card_id: 'c1' }]);
    expect(hit('half')).toEqual([{ kind: 'note', board_id: 'b1', card_id: 'c1' }]);
    expect(checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW).predictions).toBe(2);
  });

  it('copies voice clips, talk tracks and board files as blobs', () => {
    const { folder, store, voiceId } = fresh('blobs');
    importStore(folder.db, folder.blobs, { store, owner: OWNER });
    for (const rel of [`voice/${voiceId}.webm`, 'decks/b1/talk/track-1.webm', 'decks/b1/files/img/x.png', 'decks/b2/files/index.html', 'artifacts/mac/repo-a/orphan/old.png']) {
      const row = folder.db.prepare('SELECT sha256 FROM import_files WHERE path = ?').get(rel);
      expect(row, rel).toBeTruthy();
      expect(fs.readFileSync(folder.blobs.pathOf(String(row!.sha256)))).toEqual(fs.readFileSync(path.join(store, rel)));
    }
    expect(folder.db.prepare(`SELECT 1 FROM import_files WHERE path = 'serve.lock'`).get()).toBeUndefined();
  });

  it('imports today\'s tokens by digest at scope legacy:all', () => {
    const digest = crypto.createHash('sha256').update(`hct_${crypto.randomBytes(24).toString('hex')}`).digest('hex');
    const { folder, store } = fresh('tok', { [digest]: { host: 'Mac', label: 'laptop', createdAt: '2026-11-01T00:00:00.000Z', prefix: 'hct_abcdef' } });
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const t = folder.db.prepare('SELECT host, scopes, token_sha256 FROM agent_tokens').all();
    expect(t).toEqual([{ host: 'mac', scopes: '["legacy:all"]', token_sha256: digest }]);
    expect(checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW).ok).toBe(true);
  });

  it('adds nothing the second time, and two imports of one copy give the same tables', () => {
    const { folder, store } = fresh('twice');
    const a = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const before = hashTables(folder.db, ['events', ...PROJECTION_TABLES]);
    const b = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    expect(a.tally.added).toBeGreaterThan(0);
    expect(b.tally.added).toBe(0);
    expect(hashTables(folder.db, ['events', ...PROJECTION_TABLES])).toEqual(before);
    expect(checkImport(folder.db, folder.blobs, store, b.ownerId, b.ownerVoter, ALLOW).ok).toBe(true);

    const other = openDataFolder(path.join(tempDir('twice-b'), 'data'));
    importStore(other.db, other.blobs, { store, owner: OWNER });
    expect(hashTables(other.db, ['events', ...PROJECTION_TABLES])).toEqual(before);
  });

  it('rebuilds the same projections from events alone', () => {
    const { folder, store } = fresh('reproj');
    importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const before = hashTables(folder.db, PROJECTION_TABLES);
    reproject(folder.db);
    expect(hashTables(folder.db, PROJECTION_TABLES)).toEqual(before);
  });

  it('fails loudly when the database and the source differ', () => {
    const { folder, store } = fresh('tamper');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    folder.db.exec(`DELETE FROM votes`);
    const sha = String(folder.db.prepare(`SELECT sha256 FROM import_files WHERE path = 'decks/b1/talk/track-1.webm'`).get()?.sha256);
    fs.chmodSync(folder.blobs.pathOf(sha), 0o600);
    fs.writeFileSync(folder.blobs.pathOf(sha), 'changed');
    fs.appendFileSync(path.join(store, 'ingest.jsonl'), `${JSON.stringify({ kind: 'note', id: 'late', ts: '2026-11-30T00:00:00.000Z', origin: { host: 'mac', workspace: 'w' }, payload: { id: 'late', message: 'after the import' } })}\n`);
    const c = checkImport(folder.db, folder.blobs, store, r.ownerId, r.ownerVoter, ALLOW);
    expect(c.ok).toBe(false);
    expect(c.problems.some((p) => p.includes('votes has 0 rows'))).toBe(true);
    expect(c.problems.some((p) => p.includes('track-1.webm') && p.includes('blob'))).toBe(true);
    expect(c.problems.some((p) => p.includes('ingest.jsonl') && p.includes('no import record'))).toBe(true);
    expect(c.problems.some((p) => p.includes('note:mac/w/late has no row'))).toBe(true);
  });

  it('refuses today\'s store itself, and a data folder in, at or around it', () => {
    const live = liveStoreDir();
    expect(live.startsWith(home)).toBe(true);
    writeStore(path.dirname(live));
    fs.renameSync(path.join(path.dirname(live), 'store'), live);
    const before = fingerprint(live);
    const folder = openDataFolder(path.join(tempDir('live'), 'data'));
    expect(() => importStore(folder.db, folder.blobs, { store: live, owner: OWNER })).toThrow(LiveStoreError);
    expect(() => importStore(folder.db, folder.blobs, { store: path.join(live, 'decks'), owner: OWNER })).toThrow(LiveStoreError);
    expect(() => openDataFolder(live)).toThrow(LiveStoreError);
    expect(() => openDataFolder(path.join(live, 'next'))).toThrow(LiveStoreError);
    expect(() => openDataFolder(path.dirname(live))).toThrow(LiveStoreError);
    expect(fingerprint(live)).toEqual(before);
  });
});

describe('a resync after the owner used the new app', () => {
  it('leaves what the app wrote last out of the comparison, and still catches an imported row that differs', () => {
    const { folder, store } = fresh('resync');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const o = r.ownerId;
    const post = { type: 'post', host: 'mac', workspace: 'repo-a', id: 'p1' };
    const app = (type: string, payload: Record<string, unknown>) => ({ type, ownerId: o, actor: `user:${o}` as const, auth: 'proxy' as const, source: 'page' as const, payload });
    commit(folder.db, [
      // The user changes an imported vote, answers another card, clears a note, replies and removes a reaction.
      // An agent updates an imported post through the API.
      app('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'exactly', t: '2026-12-02T17:00:00.000Z', prev: 'partly' } }),
      app('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c2', op: 'set', data: { v: 'agree', t: '2026-12-02T17:00:01.000Z', prev: '' } }),
      app('board_note.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'delete', data: {} }),
      app('board.log', { boardId: 'b1', logId: 'robin-app-1', op: 'set', data: { voter: 'robin', item: 'c2', action: 'vote', v: 'agree' } }),
      app('reply.add', { item: post, from: 'human', authorUserId: o, name: 'Robin', text: 'From the new app' }),
      app('reaction.set', { item: post, emoji: '👍', by: 'robin', on: false }),
      { ...app('post.put', { item: post, title: 'Retitled in the new app' }), actor: 'token:tok_test' as const, auth: 'token' as const, source: 'api' as const },
    ]);
    const c = checkImport(folder.db, folder.blobs, store, o, r.ownerVoter, ALLOW);
    expect(c.problems).toEqual([]);
    // c1 vote, c1 note, c2 vote, one log row; the post, the reaction and the reply.
    expect(c.inApp).toEqual({ boardDocs: 4, feedItems: 3 });

    // An imported row beside the app's is still compared: a cut post body (the app set only the title) and a changed
    // imported reply both fail.
    folder.db.exec(`UPDATE posts SET body = 'Bo' WHERE item_key = 'post:mac/repo-a/p1'`);
    folder.db.exec(`UPDATE replies SET text = 'Looks bad' WHERE text = 'Looks good'`);
    const cut = checkImport(folder.db, folder.blobs, store, o, r.ownerVoter, ALLOW).problems;
    expect(cut).toContain('post post:mac/repo-a/p1: body is shorter than its source (2 of 4 characters)');
    expect(cut).toContain('reply 1 on post:mac/repo-a/p1: text differs from the source');
    folder.db.exec(`UPDATE posts SET body = 'Body' WHERE item_key = 'post:mac/repo-a/p1'`);
    folder.db.exec(`UPDATE replies SET text = 'Looks good' WHERE text = 'Looks bad'`);
    expect(checkImport(folder.db, folder.blobs, store, o, r.ownerVoter, ALLOW).problems).toEqual([]);

    // The same change written as if an import made it is compared, and fails.
    commit(folder.db, [{ ...app('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'disagree' } }), source: 'import:board-db' as const }]);
    expect(checkImport(folder.db, folder.blobs, store, o, r.ownerVoter, ALLOW).problems).toContain('board b1: votes robin/c1 differs from the source');
  });
});

describe('resync with an answer older than the current vote in the app', () => {
  it('retains the newer vote on the card, logs the older answer and passes the import check', () => {
    const { folder, store } = fresh('newer');
    const r = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    const o = r.ownerId;
    const vote = () => folder.db.prepare(`SELECT v FROM votes WHERE owner_id = ? AND board_id = 'b1' AND voter_id = 'robin' AND card_id = 'c1'`).get(o)?.v;
    // Cast a fresh vote on c1 in the app.
    commit(folder.db, [{ type: 'vote.set', ownerId: o, actor: `user:${o}`, auth: 'proxy', source: 'page',
      payload: { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'exactly', prev: 'partly' } } }]);
    expect(vote()).toBe('exactly');
    // The source store also received a vote for c1 before resync, with an earlier timestamp.
    const db = path.join(store, 'decks', 'b1', 'db.jsonl');
    fs.appendFileSync(db, `${JSON.stringify({ v: 20, path: 'snap/robin/votes/c1', op: 'set', data: { v: 'disagree', t: '2026-11-20T11:00:00.000Z' }, t: '2026-11-20T11:00:00.000Z' })}\n`);
    const again = importStore(folder.db, folder.blobs, { store, owner: OWNER });
    expect(again.tally.added).toBeGreaterThan(0);
    expect(vote()).toBe('exactly');
    expect(folder.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type = 'vote.set' AND source = 'import:board-db' AND payload LIKE '%disagree%'`).get()?.n).toBe(1);
    expect(checkImport(folder.db, folder.blobs, store, o, r.ownerVoter, ALLOW).problems).toEqual([]);
    // Replaying every event from the log gives the same card.
    reproject(folder.db);
    expect(vote()).toBe('exactly');

    // A store answer newer than the app's still lands, and is compared.
    fs.appendFileSync(db, `${JSON.stringify({ v: 21, path: 'snap/robin/votes/c1', op: 'set', data: { v: 'agree', t: '2099-01-01T00:00:00.000Z' }, t: '2099-01-01T00:00:00.000Z' })}\n`);
    importStore(folder.db, folder.blobs, { store, owner: OWNER });
    expect(vote()).toBe('agree');
    expect(checkImport(folder.db, folder.blobs, store, o, r.ownerVoter, ALLOW).problems).toEqual([]);
  });
});
