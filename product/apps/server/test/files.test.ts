// Files from the blob store: an artifact's picture and pages, a board's picture, a voice clip; the sandbox on
// agent-made HTML; byte ranges; the owner and host fences; addresses that try to step out of their folder.

import fs from 'node:fs';
import path from 'node:path';

import { commit, ensureUser, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { INERT_CSP, PAGE_CSP } from '../src/routes/files.ts';
import { ONE_CARD_BOARD, testApp } from './helpers.ts';

type T = ReturnType<typeof testApp>;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4ad0000000049454e44ae426082', 'hex');
const WAV = Buffer.from('RIFF0123WAVEfmt data0123456789abcdef');

/** One file in the blob store, listed as an imported store's file would be. */
function stored(t: T, owner: string, storePath: string, bytes: Buffer): void {
  const ref = t.folder.blobs.putBytes(bytes);
  t.folder.db.prepare('INSERT INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(owner, 'imp_test', storePath, ref.sha256, ref.bytes, new Date().toISOString());
}

function artifact(t: T, owner: string, host: string, id: string, entry: string, type: string, files: Record<string, Buffer>): void {
  for (const [name, bytes] of Object.entries(files)) stored(t, owner, `artifacts/${host}/w/${id}/${name}`, bytes);
  const payload: J = { item: { type: 'artifact', host, workspace: 'w', id }, title: entry, kind: 'preview', render: { type, entry }, body: { bytes: 1, sha256: '0'.repeat(64) } };
  commit(t.folder.db, [{ type: 'artifact.put', ownerId: owner, actor: 'system', auth: 'system', source: 'cli', payload }]);
}

function setup(): T & { other: string } {
  const t = testApp();
  const me = t.owner.userId;
  artifact(t, me, 'mac', 'shot-1', 'media.png', 'image', { 'media.png': PNG });
  artifact(t, me, 'mac', 'report-1', 'index.html', 'html', { 'index.html': Buffer.from('<!doctype html><script>fetch("/api/feed")</script><p>report</p>'), 'app.js': Buffer.from('console.log(1)') });
  artifact(t, me, 'mac', 'guide-1', 'index.md', 'md', { 'index.md': Buffer.from('# Guide\n\n<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n') });
  stored(t, me, 'voice/0123456789abcdef01234567.wav', WAV);
  commit(t.folder.db, [{ type: 'reply.add', ownerId: me, actor: 'system', auth: 'system', source: 'cli', payload: { item: { type: 'post', host: 'mac', workspace: 'w', id: 'p1' }, text: 'yes', from: 'human', voice: { id: '0123456789abcdef01234567', seconds: 1, peaks: '' } } }]);
  const other = ensureUser(t.folder.db, { email: 'someone@example.test', name: 'Someone', addedVia: 'install' }).userId;
  artifact(t, other, 'mac', 'theirs-1', 'media.png', 'image', { 'media.png': PNG });
  return { ...t, other };
}

describe('files', () => {
  it('serves a picture with its type, a validator and HEAD', async () => {
    const t = setup();
    const r = await t.app.request('/api/files/mac/w/shot-1', { headers: t.asUser() });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toBe(INERT_CSP);
    expect(Buffer.from(await r.arrayBuffer())).toEqual(PNG);
    const again = await t.app.request('/api/files/mac/w/shot-1/media.png', { headers: t.asUser({ 'if-none-match': r.headers.get('etag')! }) });
    expect(again.status).toBe(304);
    const head = await t.app.request('/api/files/mac/w/shot-1', { method: 'HEAD', headers: t.asUser() });
    expect([head.status, head.headers.get('content-length'), await head.text()]).toEqual([200, String(PNG.length), '']);
  });

  it('serves agent HTML sandboxed on an opaque origin, never same-origin with the app', async () => {
    const t = setup();
    const r = await t.app.request('/api/files/mac/w/report-1', { headers: t.asUser() });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/^text\/html/);
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp).toBe(PAGE_CSP);
    expect(csp).toMatch(/^sandbox allow-scripts/);
    expect(csp).not.toMatch(/allow-same-origin/);
    expect(csp).toMatch(/form-action 'none'/);
    expect(csp).toMatch(/connect-src 'none'/);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).not.toMatch(/https?:|allow-popups/);
    // A file beside the entry is served from the same artifact, inert.
    const js = await t.app.request('/api/files/mac/w/report-1/app.js', { headers: t.asUser() });
    expect([js.status, js.headers.get('content-type')]).toEqual([200, 'text/javascript; charset=utf-8']);
    // A sandboxed page sends a null origin for modules and fonts. Allow those file reads but reject other requests
    // and all writes from opaque origins.
    const opaque = t.asUser({ origin: 'null', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' });
    expect((await t.app.request('/api/files/mac/w/report-1/app.js', { headers: opaque })).status).toBe(200);
    expect((await t.app.request('/api/files/mac/w/report-1/app.js', { method: 'HEAD', headers: opaque })).status).toBe(200);
    expect((await t.app.request('/api/feed', { headers: opaque })).status).toBe(403);
    expect((await t.app.request('/api/boards', { headers: opaque })).status).toBe(403);
    expect((await t.app.request('/api/files/mac/w/report-1/app.js', { method: 'POST', headers: opaque })).status).toBe(403);
    // Markdown is an escaped page that runs no script; ?raw=1 is the text.
    const md = await t.app.request('/api/files/mac/w/guide-1', { headers: t.asUser() });
    const page = await md.text();
    expect(md.headers.get('content-type')).toMatch(/^text\/html/);
    expect(md.headers.get('content-security-policy')).toBe(INERT_CSP);
    expect(page).toMatch(/<h1>Guide<\/h1>/);
    expect(page).toMatch(/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    expect(page).toMatch(/<table>/);
    // A URL in a link target must stay inside the href attribute.
    stored(t, t.owner.userId, 'artifacts/mac/w/guide-1/index.md', Buffer.from('[x](http://a.example/(http://b.example/x"onmouseover=alert(1)//)'));
    const nested = await (await t.app.request('/api/files/mac/w/guide-1', { headers: t.asUser() })).text();
    expect(nested).toMatch(/<a href="http:\/\/a\.example\/\(http:\/\/b\.example\/x&quot;onmouseover=alert\(1" target="_blank" rel="noopener noreferrer">x<\/a>/);
    expect((nested.match(/<a /g) ?? []).length).toBe(1);
    const raw = await t.app.request('/api/files/mac/w/guide-1?raw=1', { headers: t.asUser() });
    expect(raw.headers.get('content-type')).toMatch(/^text\/markdown/);
  });

  it('answers a byte range on a voice clip, as Safari needs to play it', async () => {
    const t = setup();
    const r = await t.app.request('/api/voice/0123456789abcdef01234567', { headers: t.asUser({ range: 'bytes=0-3' }) });
    expect(r.status).toBe(206);
    expect(r.headers.get('content-range')).toBe(`bytes 0-3/${WAV.length}`);
    expect(r.headers.get('accept-ranges')).toBe('bytes');
    expect(r.headers.get('content-type')).toBe('audio/wav');
    expect(r.headers.get('cache-control')).toBe('private, no-cache, must-revalidate');
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe('RIFF');
    const tail = await t.app.request('/api/voice/0123456789abcdef01234567', { headers: t.asUser({ range: 'bytes=-4' }) });
    expect([tail.status, Buffer.from(await tail.arrayBuffer()).toString()]).toEqual([206, 'cdef']);
    const past = await t.app.request('/api/voice/0123456789abcdef01234567', { headers: t.asUser({ range: `bytes=${WAV.length + 5}-` }) });
    expect([past.status, past.headers.get('content-range')]).toEqual([416, `bytes */${WAV.length}`]);
    // RFC 9110: a range that ends before it starts is invalid and ignored: the whole clip, 200.
    const backwards = await t.app.request('/api/voice/0123456789abcdef01234567', { headers: t.asUser({ range: 'bytes=3-1' }) });
    expect([backwards.status, backwards.headers.get('content-range'), Buffer.from(await backwards.arrayBuffer()).length]).toEqual([200, null, WAV.length]);
  });

  it('serves a board picture inert, fenced to the board host for a token', async () => {
    const t = setup();
    const mac = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(mac), { spec: ONE_CARD_BOARD });
    stored(t, t.owner.userId, 'decks/b1/files/img/a.png', PNG);
    const r = await t.app.request('/api/boards/b1/files/img/a.png', { headers: t.asUser() });
    expect([r.status, r.headers.get('content-type'), r.headers.get('content-security-policy')]).toEqual([200, 'image/png', INERT_CSP]);
    expect((await t.app.request('/api/boards/b1/files/img/a.png', { headers: t.asToken(mac) })).status).toBe(200);
    const other = await t.issue('build-box');
    expect((await t.app.request('/api/boards/b1/files/img/a.png', { headers: t.asToken(other) })).status).toBe(403);
    expect((await t.app.request('/api/boards/b1/files/img/none.png', { headers: t.asUser() })).status).toBe(404);
  });

  it("refuses another owner's file, another host's token, and anyone not signed in", async () => {
    const t = setup();
    expect((await t.app.request('/api/files/mac/w/theirs-1', { headers: t.asUser() })).status).toBe(404);
    const away = await t.issue('build-box');
    expect((await t.app.request('/api/files/mac/w/shot-1', { headers: t.asToken(away) })).status).toBe(403);
    expect((await t.app.request('/api/voice/0123456789abcdef01234567', { headers: t.asToken(away) })).status).toBe(403);
    const home = await t.issue('mac');
    expect((await t.app.request('/api/files/mac/w/shot-1', { headers: t.asToken(home) })).status).toBe(200);
    expect((await t.app.request('/api/files/mac/w/shot-1')).status).toBe(401);
  });

  it('refuses an address that tries to step out of its folder', async () => {
    const t = setup();
    for (const p of [
      '/api/files/mac/w/shot-1/..%2F..%2F..%2Fetc%2Fpasswd',
      '/api/files/mac/w/..%2Freport-1',
      '/api/files/mac/w/shot-1/a%5C..%5Cb',
      '/api/boards/b1/files/..%2F..%2Fhumanctl.sqlite',
      '/api/files/mac/w/shot-1/%00',
    ]) {
      const r = await t.app.request(p, { headers: t.asUser() });
      expect(r.status, p).toBe(400);
    }
    // Dot segments, plain or as %2e, are resolved by the URL parser before routing; what is left is looked up in
    // the owner's file list, which holds no path outside a store folder.
    for (const p of ['/api/files/mac/w/shot-1/../../../../humanctl.sqlite', '/api/files/mac/w/shot-1/%2e%2e/%2e%2e/%2e%2e/humanctl.sqlite', '/api/boards/b1/files/../../../humanctl.sqlite']) {
      const r = await t.app.request(p, { headers: t.asUser() });
      expect(r.status, p).not.toBe(200);
    }
  });

  it('isolates every agent frame from the app\'s origin in an opaque sandbox', () => {
    const app = path.join(import.meta.dirname, '..', '..', '..');
    const hits: string[] = [];
    const walk = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx?|css|html)$/.test(e.name) && /allow-same-origin/.test(fs.readFileSync(p, 'utf8').replace(/never allow-same-origin|without allow-same-origin/g, ''))) hits.push(path.relative(app, p));
      }
    };
    ['apps/web/src', 'apps/server/src', 'packages/ui/src'].forEach((r) => walk(path.join(app, r)));
    expect(hits).toEqual([]);
  });
});
