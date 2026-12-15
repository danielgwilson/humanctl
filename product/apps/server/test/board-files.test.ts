// A board's files (routes/board-files.ts): an agent uploads the pictures a board's cards name, puts the board, and the
// page reads them at /api/boards/<board>/files/<path>, where an upload wins over the imported file at that path.

import crypto from 'node:crypto';

import { BOARD_FILE_MAX_BYTES } from '@humanctl/api';
import { blobInUse, commit, reproject, Statements } from '@humanctl/db';

import { sweepAbandonedUploads } from '../src/routes/board-files.ts';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const b64 = (s: string | Buffer): string => Buffer.from(s).toString('base64');
/** The `files` map names each file by path and SHA-256 hash. A board put publishes just those files. */
const named = (files: Record<string, string | Buffer>): Record<string, string> => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, crypto.createHash('sha256').update(Buffer.from(b)).digest('hex')]));
const board = (title: string, file: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'Cloud', kind: 'image', file }] }] }] });
const fileEvents = (t: ReturnType<typeof testApp>): number => Number(new Statements(t.folder.db).get(`SELECT COUNT(*) AS n FROM events WHERE type = 'board.file.put'`)?.n);

describe('board files', () => {
  it('uploads a picture, puts the board, and serves the bytes at the path the card names', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const up = await t.req('POST', '/api/boards/clouds/files', t.asToken(token), { path: 'img/cloud 01.jpg', content: b64('jpeg bytes') });
    expect(up.status).toBe(200);
    expect(await body(up)).toMatchObject({ ok: true, boardId: 'clouds', path: 'img/cloud 01.jpg', bytes: 10, url: '/api/boards/clouds/files/img/cloud%2001.jpg', deduped: false });
    expect((await t.req('PUT', '/api/boards/clouds', t.asToken(token), { spec: board('Clouds', 'img/cloud 01.jpg'), files: named({ 'img/cloud 01.jpg': 'jpeg bytes' }) })).status).toBe(200);

    const f = await t.app.request('/api/boards/clouds/files/img/cloud%2001.jpg', { headers: t.asUser() });
    expect(f.status).toBe(200);
    expect(f.headers.get('content-type')).toBe('image/jpeg');
    expect(await f.text()).toBe('jpeg bytes');
    // A token reads its own host's board files too.
    expect((await t.app.request('/api/boards/clouds/files/img/cloud%2001.jpg', { headers: t.asToken(token) })).status).toBe(200);
    expect((await t.app.request('/api/boards/clouds/files/img/none.jpg', { headers: t.asUser() })).status).toBe(404);
  });

  it('writes nothing for the same bytes again, and a later put of older bytes wins over newer ones', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const put = (s: string) => t.req('POST', '/api/boards/b/files', t.asToken(token), { path: 'img/a.png', content: b64(s) });
    expect((await body(await put('one'))).deduped).toBe(false);
    expect((await body(await put('one'))).deduped).toBe(true);
    expect(fileEvents(t)).toBe(1);
    await put('two');
    await put('one');
    expect(fileEvents(t)).toBe(3);
    await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: board('B', 'img/a.png'), files: named({ 'img/a.png': 'one' }) });
    expect(await (await t.app.request('/api/boards/b/files/img/a.png', { headers: t.asUser() })).text()).toBe('one');
    // The idempotency key of a retried request dedupes it.
    const k = { 'idempotency-key': 'k1' };
    expect((await body(await t.req('POST', '/api/boards/b/files', t.asToken(token, k), { path: 'img/c.png', content: b64('c') }))).deduped).toBe(false);
    expect((await body(await t.req('POST', '/api/boards/b/files', t.asToken(token, k), { path: 'img/c.png', content: b64('c2') }))).deduped).toBe(true);
  });

  it("keeps each host's uploads apart: another host's board, and files put under an id before another host took it", async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const vm = await t.issue('studio');
    // studio uploads under an id nobody has put; mac then puts that board with its own file at the same path.
    await t.req('POST', '/api/boards/shared/files', t.asToken(vm), { path: 'img/a.png', content: b64('studio picture') });
    await t.req('POST', '/api/boards/shared/files', t.asToken(mac), { path: 'img/a.png', content: b64('mac picture') });
    expect((await t.req('PUT', '/api/boards/shared', t.asToken(mac), { spec: board('Shared', 'img/a.png'), files: named({ 'img/a.png': 'mac picture' }) })).status).toBe(200);
    expect(await (await t.app.request('/api/boards/shared/files/img/a.png', { headers: t.asUser() })).text()).toBe('mac picture');
    // Now the board is mac's: studio may not add to it.
    const refused = await t.req('POST', '/api/boards/shared/files', t.asToken(vm), { path: 'img/b.png', content: b64('x') });
    expect(refused.status).toBe(403);
    expect((await body(refused)).error).toMatch(/belongs to mac/);
    // The person does not upload board files; agents put boards.
    expect((await t.req('POST', '/api/boards/shared/files', t.asUser(), { path: 'img/c.png', content: b64('x') })).status).toBe(403);
  });

  it('refuses a path that steps out, an empty file and one over 16 MB, and takes a 5 MB file the board JSON limit would refuse', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    for (const p of ['../a.png', 'img/../../a.png', '/img/a.png', 'img//a.png', 'img\\a.png', '.git/config', 'img/.hidden.png', 'a/b/c/d/e/f/g/h/i.png']) {
      expect((await t.req('POST', '/api/boards/b/files', t.asToken(token), { path: p, content: b64('x') })).status, p).toBe(400);
    }
    expect((await t.req('POST', '/api/boards/b/files', t.asToken(token), { path: 'img/e.png', content: '' })).status).toBe(400);
    const five = crypto.randomBytes(5 * 1024 * 1024);
    const ok = await t.req('POST', '/api/boards/b/files', t.asToken(token), { path: 'clip.mp4', content: five.toString('base64') });
    expect(ok.status).toBe(200);
    expect((await body(ok)).sha256).toBe(crypto.createHash('sha256').update(five).digest('hex'));
    const big = await t.req('POST', '/api/boards/b/files', t.asToken(token), { path: 'big.mp4', content: Buffer.alloc(BOARD_FILE_MAX_BYTES + 1).toString('base64') });
    expect(big.status).toBe(413);
  });

  it("serves an upload over the imported file at the same path once a board put names it, and the imported one where nothing was uploaded", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/old', t.asToken(token), { spec: board('Old', 'img/a.png') });
    // Two files as an import leaves them (import_files, decks/<board>/files/<path>).
    const q = new Statements(t.folder.db);
    for (const [p, s] of [['img/a.png', 'imported a'], ['img/b.png', 'imported b']] as const) {
      const blob = t.folder.blobs.putBytes(Buffer.from(s));
      q.run('INSERT INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)', t.owner.userId, 'imp_1', `decks/old/files/${p}`, blob.sha256, blob.bytes, '2026-12-01T00:00:00Z');
    }
    expect(await (await t.app.request('/api/boards/old/files/img/a.png', { headers: t.asUser() })).text()).toBe('imported a');
    await t.req('POST', '/api/boards/old/files', t.asToken(token), { path: 'img/a.png', content: b64('uploaded a') });
    // Uploading files changes nothing on the page until a board put names them.
    expect(await (await t.app.request('/api/boards/old/files/img/a.png', { headers: t.asUser() })).text()).toBe('imported a');
    await t.req('PUT', '/api/boards/old', t.asToken(token), { spec: board('Old', 'img/a.png'), files: named({ 'img/a.png': 'uploaded a' }) });
    expect(await (await t.app.request('/api/boards/old/files/img/a.png', { headers: t.asUser() })).text()).toBe('uploaded a');
    expect(await (await t.app.request('/api/boards/old/files/img/b.png', { headers: t.asUser() })).text()).toBe('imported b');
    // The projection rebuilt from the log serves the same.
    reproject(t.folder.db);
    expect(await (await t.app.request('/api/boards/old/files/img/a.png', { headers: t.asUser() })).text()).toBe('uploaded a');
  });

  it('serves only named files and keeps the current files after an incomplete upload or JSON-only update', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const up = (p: string, s: string) => t.req('POST', '/api/boards/b1/files', t.asToken(token), { path: p, content: b64(s) });
    const get = async (p: string) => { const r = await t.app.request(`/api/boards/b1/files/${p}`, { headers: t.asUser() }); return r.status === 200 ? r.text() : r.status; };
    expect((await up('img/a.png', 'first bytes')).status).toBe(200);
    // Not served before any put names the board.
    expect(await get('img/a.png')).toBe(404);
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: board('B1', 'img/a.png'), files: named({ 'img/a.png': 'first bytes' }) });
    expect(await get('img/a.png')).toBe('first bytes');
    // New bytes at the same path, and a new file, with no put after: the board as it was.
    await up('img/a.png', 'second, longer bytes');
    await up('img/new.png', 'not put yet');
    expect([await get('img/a.png'), await get('img/new.png')]).toEqual(['first bytes', 404]);
    // The blob the page still serves is in use, so no sweep removes it.
    const first = crypto.createHash('sha256').update('first bytes').digest('hex');
    expect(blobInUse(t.folder.db, first)).toBe(true);
    // A title-only put names no files, so it cannot publish an interrupted build's leftovers.
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: board('B1, retitled', 'img/a.png') });
    expect([await get('img/a.png'), await get('img/new.png')]).toEqual(['first bytes', 404]);
    // A put naming a file whose newest upload is other bytes promotes nothing for it.
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: board('B1', 'img/a.png'), files: named({ 'img/a.png': 'bytes never uploaded' }) });
    expect(await get('img/a.png')).toBe('first bytes');
    // The full put names both: it serves both; a rebuild from the log serves the same.
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: board('B1', 'img/a.png'), files: named({ 'img/a.png': 'second, longer bytes', 'img/new.png': 'not put yet' }) });
    expect([await get('img/a.png'), await get('img/new.png')]).toEqual(['second, longer bytes', 'not put yet']);
    reproject(t.folder.db);
    expect([await get('img/a.png'), await get('img/new.png')]).toEqual(['second, longer bytes', 'not put yet']);
  });

  it('replays a legacy put without a named field by publishing its uploads', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('POST', '/api/boards/old2/files', t.asToken(token), { path: 'img/a.png', content: b64('before named') });
    // A legacy board.put event has no `named` field.
    commit(t.folder.db, [{ type: 'board.put', ownerId: t.owner.userId, actor: 'token:tok_old', auth: 'token', source: 'api', origin: { host: 'mac' }, payload: {
      boardId: 'old2', title: 'Old2', origin: { host: 'mac' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10, spec: board('Old2', 'img/a.png'),
    } }]);
    const get = async () => { const r = await t.app.request('/api/boards/old2/files/img/a.png', { headers: t.asUser() }); return r.status === 200 ? r.text() : r.status; };
    expect(await get()).toBe('before named');
    reproject(t.folder.db);
    expect(await get()).toBe('before named');
    // A put from this server with no files writes named {} and promotes nothing, also after a rebuild.
    await t.req('POST', '/api/boards/old2/files', t.asToken(token), { path: 'img/a.png', content: b64('after') });
    await t.req('PUT', '/api/boards/old2', t.asToken(token), { spec: board('Old2', 'img/a.png') });
    expect(new Statements(t.folder.db).get(`SELECT json_extract(payload, '$.named') AS n FROM events WHERE type = 'board.put' ORDER BY seq DESC LIMIT 1`)).toEqual({ n: '{}' });
    expect(await get()).toBe('before named');
    reproject(t.folder.db);
    expect(await get()).toBe('before named');
  });

  it('removes uploads under an id nobody put an hour after the last one, and never the files of a board', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const up = (board: string, p: string, s: string) => t.req('POST', `/api/boards/${board}/files`, t.asToken(mac), { path: p, content: b64(s) });
    const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
    await up('kept', 'img/a.png', 'shared bytes');
    await t.req('PUT', '/api/boards/kept', t.asToken(mac), { spec: board('Kept', 'img/a.png'), files: named({ 'img/a.png': 'shared bytes' }) });
    await up('abandoned', 'img/a.png', 'shared bytes');
    await up('abandoned', 'img/b.png', 'only here');
    await up('fresh', 'img/c.png', 'still uploading');
    const rows = (id: string) => Number(new Statements(t.folder.db).get('SELECT COUNT(*) AS n FROM board_files WHERE board_id = ?', id)?.n);

    // Within the hour nothing goes.
    expect(sweepAbandonedUploads(t.folder, Date.now() + 30 * 60e3).dropped).toEqual([]);
    // An hour after the last upload: the id nobody put goes, with the blob only it named; the board and its blob stay.
    const late = Date.now() + 61 * 60e3;
    await t.req('POST', '/api/boards/fresh/files', t.asToken(mac), { path: 'img/d.png', content: b64('later') });
    new Statements(t.folder.db).run(`UPDATE board_files SET updated_at = ? WHERE board_id = 'fresh'`, new Date(late - 5 * 60e3).toISOString());
    const r = sweepAbandonedUploads(t.folder, late);
    expect(r.dropped).toEqual([{ ownerId: t.owner.userId, boardId: 'abandoned', host: 'mac', files: 2 }]);
    expect(r.blobsRemoved).toBe(1);
    expect(t.folder.blobs.has(sha('only here'))).toBe(false);
    expect(t.folder.blobs.has(sha('shared bytes'))).toBe(true);
    expect([rows('abandoned'), rows('kept'), rows('fresh')]).toEqual([0, 1, 2]);
    expect(await (await t.app.request('/api/boards/kept/files/img/a.png', { headers: t.asUser() })).text()).toBe('shared bytes');
    // The drop is an event: the projection rebuilt from the log agrees.
    reproject(t.folder.db);
    expect([rows('abandoned'), rows('kept'), rows('fresh')]).toEqual([0, 1, 2]);
    expect(new Statements(t.folder.db).get(`SELECT actor, auth FROM events WHERE type = 'board.file.drop'`)).toEqual({ actor: 'system', auth: 'system' });
    // The id can be used again; a new upload under it lands as before.
    expect((await up('abandoned', 'img/b.png', 'only here')).status).toBe(200);
    expect(t.folder.blobs.has(sha('only here'))).toBe(true);
  });

  it("keeps a blob an older event names: an artifact or a board file put over since, with the abandoned upload's bytes", async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
    const png = (s: string) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(s)]);
    // An artifact put twice: its row names the second bytes, its first event the first.
    expect((await t.req('PUT', '/api/artifacts/mac/w/shot.png', t.asToken(mac), { name: 'shot.png', content: png('first shot').toString('base64') })).status).toBe(200);
    await t.req('PUT', '/api/artifacts/mac/w/shot.png', t.asToken(mac), { name: 'shot.png', content: png('second shot').toString('base64') });
    // A board's file put twice at one path: the row names "board v2", the first event "board v1".
    await t.req('POST', '/api/boards/real/files', t.asToken(mac), { path: 'img/a.png', content: b64('board v1') });
    await t.req('POST', '/api/boards/real/files', t.asToken(mac), { path: 'img/a.png', content: b64('board v2') });
    await t.req('PUT', '/api/boards/real', t.asToken(mac), { spec: board('Real', 'img/a.png'), files: named({ 'img/a.png': 'board v2' }) });
    // An id nobody puts, uploading those older bytes and bytes nothing else names.
    await t.req('POST', '/api/boards/gone/files', t.asToken(mac), { path: 'img/1.png', content: png('first shot').toString('base64') });
    await t.req('POST', '/api/boards/gone/files', t.asToken(mac), { path: 'img/2.png', content: b64('board v1') });
    await t.req('POST', '/api/boards/gone/files', t.asToken(mac), { path: 'img/3.png', content: b64('nobody else') });

    const r = sweepAbandonedUploads(t.folder, Date.now() + 61 * 60e3);
    expect(r.dropped.map((d) => d.boardId)).toEqual(['gone']);
    expect(r.blobsRemoved).toBe(1);
    expect(t.folder.blobs.has(sha('nobody else'))).toBe(false);
    expect(t.folder.blobs.has(crypto.createHash('sha256').update(png('first shot')).digest('hex'))).toBe(true);
    expect(t.folder.blobs.has(sha('board v1'))).toBe(true);
    expect(t.folder.blobs.has(sha('board v2'))).toBe(true);
  });
});
