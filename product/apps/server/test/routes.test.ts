// The slice's routes in-process: posts, answers, boards, votes, the event
// record of who did what and how they signed in, the version handshake, the
// telemetry status and the page.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import { clientHeader, CLI_VERSION } from '@humanctl/api';
import { describe, expect, it, vi } from 'vitest';

import { DOC, ONE_CARD_BOARD, tempDir, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('posts', () => {
  it('recognizes identical questions reopened in the same millisecond', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const url = '/api/posts/mac/workshop/repeat';
    const read = async () => body(await t.req('GET', url, t.asUser()));
    const put = async () => expect((await t.req('PUT', url, t.asToken(token), { document: DOC, reopen: true })).status).toBe(200);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await put();
      const before = await read();
      await put();
      const after = await read();
      expect(before.updatedAt).toBe(after.updatedAt);
      expect(before.questionVersion).not.toBe(after.questionVersion);
      const headers = t.asUser({ 'x-humanctl-question': String(before.questionVersion) });
      expect((await t.req('POST', url + '/answer', headers, { choiceId: 'yes' })).status).toBe(409);
      expect((await read()).answer).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('rejects an old choice and condition when its label changes in transit', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const url = '/api/posts/mac/workshop/timing';
    await t.req('PUT', url, t.asToken(token), { document: DOC });
    const before = await body(await t.req('GET', url, t.asUser()));
    const changed = JSON.parse(JSON.stringify(DOC).replace('"Yes"', '"Publish tomorrow"')) as typeof DOC;
    expect((await t.req('PUT', url, t.asToken(token), { document: changed })).status).toBe(200);
    const answer = { choiceId: 'yes', note: 'After review' };
    const reply = async (version: unknown): Promise<Response> => t.req('POST', url + '/answer', t.asUser({ 'x-humanctl-question': String(version) }), answer);
    expect((await reply(before.questionVersion)).status).toBe(409);
    const after = await body(await t.req('GET', url, t.asUser()));
    expect(after.answer).toBeNull();
    expect((await reply(after.questionVersion)).status).toBe(200);
    expect((await body(await t.req('GET', url, t.asToken(token)))).answer).toMatchObject(answer);
  });
  it('an agent puts a post, the person reads it, answers once, and a second answer is refused', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const put = await t.req('PUT', '/api/posts/mac/humanctl/p1', t.asToken(token, { 'idempotency-key': 'k1' }), { document: DOC, origin: { harness: 'claude', agent: 'builder' } });
    expect(put.status).toBe(200);
    expect(await body(put)).toMatchObject({ key: 'post:mac/humanctl/p1', status: 'review', needsYou: true, deduped: false });
    const again = await t.req('PUT', '/api/posts/mac/humanctl/p1', t.asToken(token, { 'idempotency-key': 'k1' }), { document: DOC });
    expect(await body(again)).toMatchObject({ deduped: true });

    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect((feed.items as Json[]).map((i) => i.key)).toEqual(['post:mac/humanctl/p1']);
    expect((feed.items as Json[])[0]).toMatchObject({ title: 'Search opens in place', needsYou: true, agent: 'builder', answer: null });

    expect((await t.req('POST', '/api/posts/mac/humanctl/p1/answer', t.asUser(), { choiceId: 'maybe' })).status).toBe(400);
    const a = await t.req('POST', '/api/posts/mac/humanctl/p1/answer', t.asUser(), { choiceId: 'yes', note: 'go' });
    expect(a.status).toBe(200);
    expect(await body(a)).toMatchObject({ answer: { choiceId: 'yes', note: 'go', voterId: 'robin', via: 'page', outcome: 'held' } });
    const b = await t.req('POST', '/api/posts/mac/humanctl/p1/answer', t.asUser(), { choiceId: 'no' });
    expect(b.status).toBe(409);
    expect(await body(b)).toMatchObject({ answer: { choiceId: 'yes' } });
    expect(t.folder.db.prepare('SELECT outcome FROM answers ORDER BY seq').all().map((r) => r.outcome)).toEqual(['held', 'conflict']);
    const got = await body(await t.req('GET', '/api/posts/mac/humanctl/p1', t.asToken(token)));
    expect(got).toMatchObject({ needsYou: false, answer: { choiceId: 'yes' } });
  });

  it('records the actor and how it signed in on every event', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'yes' });
    const rows = t.folder.db.prepare('SELECT type, actor, auth, source FROM events ORDER BY seq').all();
    expect(rows.map((r) => [r.type, String(r.actor).split(':')[0], r.auth, r.source])).toEqual([
      ['voter.link', 'system', 'system', 'install'],
      ['token.issue', 'user', 'proxy', 'api'],
      ['post.put', 'token', 'token', 'api'],
      ['post.answer', 'user', 'proxy', 'page'],
    ]);
  });

  it('keeps a token to its own host and refuses what it cannot carry', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/posts/other/w/p1', t.asToken(token), { document: DOC })).status).toBe(403);
    const img = await t.req('PUT', '/api/posts/mac/w/p2', t.asToken(token), { document: { title: 'A shot of it', blocks: [{ type: 'image', path: '/tmp/a.png' }] } });
    expect(img.status).toBe(400);
    expect(String((await body(img)).error)).toMatch(/uploads/);
    const bad = await t.req('PUT', '/api/posts/mac/w/p3', t.asToken(token), { document: { title: '', blocks: [] } });
    expect(bad.status).toBe(400);
    expect(((await body(bad)).errors as string[]).length).toBeGreaterThan(0);
    expect((await t.req('PUT', '/api/posts/mac/w/p4', t.asUser(), { document: DOC })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/mac/w/p1/answer', t.asToken(token), { choiceId: 'yes' })).status).toBe(403);
    // New tokens can read their host's feed by default. A token without feed.read cannot.
    expect((await t.req('GET', '/api/feed', t.asToken(token))).status).toBe(200);
    expect((await t.req('GET', '/api/feed', t.asToken(await t.issue('mac', ['post'])))).status).toBe(403);
  });
});

describe('boards and votes', () => {
  it('an agent puts a board, the person votes, the agent reads the vote', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const put = await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    expect(await body(put)).toMatchObject({ ok: true, boardId: 'b1', cards: 1 });
    const view = await body(await t.req('GET', '/api/boards/b1', t.asUser()));
    expect(view).toMatchObject({ title: 'One card', host: 'mac', cards: 1, voted: 0, cardList: [{ id: 'c1', judge: 'agree', answers: ['agree', 'partly', 'disagree'], vote: null }] });

    expect((await t.req('PUT', '/api/boards/b1/votes/c9', t.asUser(), { v: 'agree' })).status).toBe(404);
    expect((await t.req('PUT', '/api/boards/b1/votes/c1', t.asToken(token), { v: 'agree' })).status).toBe(403);
    const v = await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    expect(await body(v)).toMatchObject({ boardId: 'b1', cardId: 'c1', voterId: 'robin', v: 'agree', prev: '' });
    const v2 = await body(await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'partly' }));
    expect(v2).toMatchObject({ v: 'partly', prev: 'agree' });
    expect(await body(await t.req('GET', '/api/boards/b1/votes', t.asToken(token)))).toMatchObject({ votes: [{ cardId: 'c1', v: 'partly' }] });
    const log = t.folder.db.prepare('SELECT voter_id, card_id, action, v, prev FROM board_log ORDER BY doc_v').all();
    expect(log).toEqual([
      { voter_id: 'robin', card_id: 'c1', action: 'vote', v: 'agree', prev: '' },
      { voter_id: 'robin', card_id: 'c1', action: 'vote', v: 'partly', prev: 'agree' },
    ]);
    // Keep an answer even if it falls outside the current judge's options.
    expect(await body(await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'love' }))).toMatchObject({ v: 'love', prev: 'partly' });
  });

  it("accepts empty boards and long notes and uses Look's answers for an unknown judge", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect(await body(await t.req('PUT', '/api/boards/empty', t.asToken(token), { spec: { meta: { title: 'Nothing yet' }, sections: [{ families: [{ items: [] }] }] } }))).toMatchObject({ ok: true, cards: 0 });
    const vibes = { meta: { title: 'Vibes' }, sections: [{ families: [{ judge: 'vibes', items: [{ id: 'a', n: 1, file: 'img/a.jpg', title: 'A' }] }] }] };
    expect((await t.req('PUT', '/api/boards/vibes', t.asToken(token), { spec: vibes })).status).toBe(200);
    const card = ((await body(await t.req('GET', '/api/boards/vibes', t.asUser()))).cardList as Json[])[0]!;
    expect(card.answers).toEqual(['love', 'maybe', 'no']); // Look's
    // Keep notes longer than 2,000 characters intact up to the 256 KiB document limit.
    const words = `${'More text. '.repeat(227)}End.`;
    expect(words.length).toBeGreaterThan(2500);
    expect((await t.req('PUT', '/api/boards/vibes/notes/a', t.asUser(), { text: words })).status).toBe(200);
    expect(((await body(await t.req('GET', '/api/boards/vibes', t.asUser()))).cardList as Json[])[0]).toMatchObject({ note: words });
    expect((await t.req('PUT', '/api/boards/vibes/notes/a', t.asUser(), { text: 'x'.repeat(256 * 1024 + 1) })).status).toBe(400);
  });

  it('keeps a board to the host that put it, and keeps votes when it is put again', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const other = await t.issue('other');
    await t.req('PUT', '/api/boards/b1', t.asToken(mac), { spec: ONE_CARD_BOARD });
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(other), { spec: ONE_CARD_BOARD })).status).toBe(403);
    expect((await t.req('GET', '/api/boards/b1/votes', t.asToken(other))).status).toBe(403);
    expect(await body(await t.req('GET', '/api/boards', t.asToken(other)))).toEqual({ boards: [] });
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    const two = { ...ONE_CARD_BOARD, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1' }, { id: 'c2' }] }] }] };
    await t.req('PUT', '/api/boards/b1', t.asToken(mac), { spec: two });
    expect(await body(await t.req('GET', '/api/boards/b1', t.asUser()))).toMatchObject({ cards: 2, voted: 1 });
    expect((await t.req('PUT', '/api/boards/b2', t.asToken(mac), { spec: { meta: { title: 'x' }, sections: [] } })).status).toBe(400);
  });
});

describe('limits', () => {
  it('answers a body that is not JSON with 415, not 500', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const r = await t.app.request('/api/posts/mac/w/p1', { method: 'PUT', headers: { ...t.asToken(token), 'content-type': 'text/plain' }, body: JSON.stringify({ document: DOC }) });
    expect(r.status).toBe(415);
    expect(await body(r)).toMatchObject({ ok: false });
  });

  it('caps held waits per listener at 503, not per caller', async () => {
    const t = testApp({ maxWaits: 3 });
    const token = await t.issue('mac');
    const other = await t.issue('vm');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    await t.req('PUT', '/api/boards/b2', t.asToken(other), { spec: ONE_CARD_BOARD });
    const open = (tok: string, b: string) => t.app.request(`/api/boards/${b}/votes/stream?card=c1`, { headers: t.asToken(tok) });
    const held = [await open(token, 'b1'), await open(token, 'b1'), await open(other, 'b2')];
    expect(held.map((w) => w.status)).toEqual([200, 200, 200]);
    const full = await open(other, 'b2');
    expect(full.status).toBe(503);
    expect(String((await body(full)).error)).toMatch(/at most 3 open waits/);
    // A vote ends the waits on b1; their places free up.
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    await held[0]!.text(); await held[1]!.text();
    await new Promise((r) => setTimeout(r, 50));
    const again = await open(other, 'b2');
    expect(again.status).toBe(200);
    await again.body?.cancel(); await held[2]!.body?.cancel();
  });

  it('allows concurrent waits per caller and returns 503 at the listener\'s live stream limit', async () => {
    const t = testApp({ maxStreams: 2 });
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    const waits = await Promise.all([1, 2, 3, 4].map(() => t.app.request('/api/boards/b1/votes/stream?card=c1', { headers: t.asToken(token) })));
    expect(waits.map((w) => w.status)).toEqual([200, 200, 200, 200]);
    for (const w of waits) await w.body?.cancel();
    const stream = async () => t.app.request('/api/stream', { headers: t.asUser() });
    const first = await stream();
    const second = await stream();
    expect([first.status, second.status]).toEqual([200, 200]);
    const third = await stream();
    expect(third.status).toBe(503);
    expect(String((await body(third)).error)).toMatch(/at most 2 live streams/);
    await first.body?.cancel();
    await new Promise((r) => setTimeout(r, 50));
    const again = await stream();
    expect(again.status).toBe(200);
    await again.body?.cancel();
    await second.body?.cancel();
  });
});

describe('the version handshake', () => {
  it('answers an old or silent CLI with 426 and does no work', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const before = t.folder.db.prepare('SELECT COUNT(*) AS n FROM events').get()?.n;
    for (const client of [undefined, 'cli/0.0.1 wire/0', 'page']) {
      const h: Record<string, string> = { authorization: `Bearer ${token}`, ...(client ? { 'x-humanctl-client': client } : {}) };
      const r = await t.req('PUT', '/api/posts/mac/w/p1', h, { document: DOC });
      expect(r.status).toBe(426);
      expect(String((await body(r)).error)).toMatch(/humanctl .* or newer/);
    }
    expect(t.folder.db.prepare('SELECT COUNT(*) AS n FROM events').get()?.n).toBe(before);
    const ok = await t.req('GET', '/api/me', t.asToken(token, { 'x-humanctl-client': clientHeader() }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-humanctl-latest')).toBe(CLI_VERSION);
    expect(ok.headers.get('x-humanctl-min-wire')).toBe('1');
  });

  it('directs legacy agent calls to the current CLI', async () => {
    const t = testApp();
    for (const p of ['/api/ingest', '/api/asks/mac/w/q1', '/api/decks/b1/upload']) {
      const r = await t.req('POST', p, { authorization: 'Bearer hct_old' }, {});
      expect(r.status).toBe(426);
      expect(String((await body(r)).error)).toMatch(/Update humanctl/);
    }
  });
});

describe('telemetry', () => {
  it('keeps the compatibility response disabled and refuses forwarding', async () => {
    const t = testApp();
    expect(await body(await t.req('GET', '/api/analytics', t.asUser()))).toMatchObject({ enabled: false, key: null });
    expect((await t.app.request('/ph/e/', { headers: t.asUser() })).status).toBe(404);
  });
});

describe('the page', () => {
  it('serves a placeholder until apps/web is built, then its files, only when signed in', async () => {
    const t = testApp();
    expect((await t.app.request('/')).status).toBe(401);
    expect(await (await t.app.request('/', { headers: t.asUser() })).text()).toMatch(/web page is not built yet/);
    const dist = tempDir('web');
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>built</title>');
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
    const w = testApp({ webDist: dist });
    expect(await (await w.app.request('/boards/b1', { headers: w.asUser() })).text()).toMatch(/built/);
    const js = await w.app.request('/assets/app.js', { headers: w.asUser() });
    expect(js.headers.get('content-type')).toMatch(/javascript/);
    expect(js.headers.get('cache-control')).toMatch(/immutable/);
    // Send compressed text assets only when the browser accepts that encoding.
    const big = 'const hello = "world";\n'.repeat(400);
    fs.writeFileSync(path.join(dist, 'assets', 'big.js'), big);
    const plain = await w.app.request('/assets/big.js', { headers: w.asUser() });
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toBe(big);
    // The first request starts the compression and is sent plain; once it is ready the next ones are compressed.
    const ask = async (enc: string): Promise<Response> => {
      for (let i = 0; i < 100; i++) {
        const r = await w.app.request('/assets/big.js', { headers: { ...w.asUser(), 'accept-encoding': enc } });
        if (r.headers.get('content-encoding')) return r;
        await new Promise((x) => setTimeout(x, 20));
      }
      throw new Error('never compressed');
    };
    const br = await ask('gzip, deflate, br');
    expect(br.headers.get('content-encoding')).toBe('br');
    expect(br.headers.get('vary')).toBe('accept-encoding');
    expect(zlib.brotliDecompressSync(Buffer.from(await br.arrayBuffer())).toString()).toBe(big);
    const gz = await ask('gzip');
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    expect(zlib.gunzipSync(Buffer.from(await gz.arrayBuffer())).toString()).toBe(big);
    expect(await (await w.app.request('/assets/..%2F..%2Fetc%2Fpasswd', { headers: w.asUser() })).text()).toMatch(/built/);
    expect((await w.app.request('/healthz')).status).toBe(200);
    expect(await (await w.app.request('/healthz')).json()).toMatchObject({ ok: true, build: expect.any(String) });
    expect((await w.app.request('/openapi.json', { headers: w.asUser() })).status).toBe(200);
  });
});
