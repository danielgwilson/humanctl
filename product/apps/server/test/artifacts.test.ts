// The agent uploads a picture or page and references it by id in a post. The page reads it at /api/files. A post
// with missing uploads is rejected with a list of paths.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
// A 1 by 1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// A PNG header that says 1170 by 2532 (an iPhone screenshot); the size is read from these bytes.
const TALL = (() => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.write('\r\n\x1a\n', 4, 'latin1'); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(1170, 16); b.writeUInt32BE(2532, 20); return b.toString('base64'); })();

describe('uploads', () => {
  it('stores a picture and a page, serves their bytes, and lets a post name them', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const pic = await t.req('PUT', '/api/artifacts/mac/w/p1-1.png', t.asToken(token), { name: 'search-phone.png', content: TALL });
    expect(pic.status).toBe(200);
    expect(await body(pic)).toMatchObject({ ok: true, key: 'artifact:mac/w/p1-1.png', type: 'image', entry: 'media.png', w: 1170, h: 2532, bytes: 33, title: 'search-phone.png', url: '/api/files/mac/w/p1-1.png', deduped: false });
    const page = await t.req('PUT', '/api/artifacts/mac/w/p1-2.md', t.asToken(token), { name: 'notes.md', title: 'Run notes', content: Buffer.from('# Notes\n\n| a | b |\n|---|---|\n| 1 | 2 |\n').toString('base64') });
    expect(await body(page)).toMatchObject({ type: 'markdown', entry: 'index.md', w: null, title: 'Run notes' });

    const doc = { title: 'Search opens in place', blocks: [{ type: 'image', path: 'p1-1.png', caption: 'Phone' }, { type: 'page', path: 'p1-2.md' }, { type: 'review', text: 'Look at the phone shot' }] };
    const put = await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: doc });
    expect(put.status).toBe(200);
    const view = await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()));
    expect(view.blocks).toEqual(doc.blocks);
    expect(view.media).toEqual([{ id: 'p1-1.png', type: 'image', title: 'search-phone.png', w: 1170, h: 2532 }, { id: 'p1-2.md', type: 'markdown', title: 'Run notes', w: null, h: null }]);

    const f = await t.app.request('/api/files/mac/w/p1-1.png', { headers: t.asUser() });
    expect(f.status).toBe(200);
    expect(f.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await f.arrayBuffer()).toString('base64')).toBe(TALL);
    const md = await t.app.request('/api/files/mac/w/p1-2.md', { headers: t.asUser() });
    expect(md.headers.get('content-type')).toMatch(/text\/html/);
    expect(await md.text()).toMatch(/<table>/);
    expect((await t.app.request('/api/files/mac/w/p1-2.md?raw=1', { headers: t.asUser() })).headers.get('content-type')).toMatch(/text\/markdown/);

    // Putting the same id again replaces the file.
    await t.req('PUT', '/api/artifacts/mac/w/p1-1.png', t.asToken(token), { name: 'search-phone.png', content: PNG });
    const again = await t.app.request('/api/files/mac/w/p1-1.png', { headers: t.asUser() });
    expect(Buffer.from(await again.arrayBuffer()).toString('base64')).toBe(PNG);
    expect((await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).media).toMatchObject([{ w: 1, h: 1 }, {}]);
  });

  it('refuses a post that names a file nobody uploaded, or a picture where a page goes, or a diff path', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/artifacts/mac/w/a.png', t.asToken(token), { name: 'a.png', content: PNG });
    const r = await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: { title: 'Two shots of it', blocks: [
      { type: 'images', paths: ['a.png', 'b.png'] }, { type: 'page', path: 'a.html' }, { type: 'diff', path: 'x.diff' },
    ] } });
    expect(r.status).toBe(400);
    const e = await body(r);
    expect(e.errors).toEqual([
      'blocks[2] (diff): send the diff as text; the CLI reads x.diff in',
      'b.png: no picture artifact by that id; upload it first with PUT /api/artifacts/mac/w/<id>',
      'a.html: no page artifact by that id; upload it first with PUT /api/artifacts/mac/w/<id>',
    ]);
    expect(t.folder.db.prepare('SELECT COUNT(*) AS n FROM posts').get()).toEqual({ n: 0 });
  });

  it('keeps a token to its own host, takes only pictures and pages, and caps the size', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/artifacts/other/w/a.png', t.asToken(token), { name: 'a.png', content: PNG })).status).toBe(403);
    expect((await t.req('PUT', '/api/artifacts/mac/w/a.png', t.asUser(), { name: 'a.png', content: PNG })).status).toBe(403);
    expect((await t.req('PUT', '/api/artifacts/mac/w/a.exe', t.asToken(token), { name: 'a.exe', content: PNG })).status).toBe(400);
    expect((await t.req('PUT', '/api/artifacts/mac/w/a.png', t.asToken(token), { name: 'a.png', content: 'not base64!' })).status).toBe(400);
    const big = Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64');
    expect((await t.req('PUT', '/api/artifacts/mac/w/a.png', t.asToken(token), { name: 'a.png', content: big })).status).toBe(413);
    // Reject uploads above the 256 MB limit per host without removing any stored files.
    commit(t.folder.db, [{ type: 'artifact.put', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: {
      item: { type: 'artifact', host: 'mac', workspace: 'old', id: 'big' }, title: 'big.png', kind: 'image', render: { type: 'image', entry: 'media.png' }, body: { bytes: 256 * 1024 * 1024 - 10, sha256: '0'.repeat(64) },
    } }]);
    const full = await t.req('PUT', '/api/artifacts/mac/w/one-more.png', t.asToken(token), { name: 'a.png', content: PNG });
    expect(full.status).toBe(413);
    expect(String((await body(full)).error)).toMatch(/host mac holds 268435446 bytes of uploads .* the cap is 268435456 bytes \(256 MB\) per host, and nothing stored is removed/);
    expect(t.folder.db.prepare(`SELECT COUNT(*) AS n FROM artifacts WHERE artifact_id = 'big'`).get()).toEqual({ n: 1 });
    // Another host has its own cap.
    const vm = await t.issue('vm');
    expect((await t.req('PUT', '/api/artifacts/vm/w/a.png', t.asToken(vm), { name: 'a.png', content: PNG })).status).toBe(200);
    const reader = await t.issue('mac', ['answers.read']);
    expect((await t.req('PUT', '/api/artifacts/mac/w/a.png', t.asToken(reader), { name: 'a.png', content: PNG })).status).toBe(403);
  });
});
