// The routes the page needs beyond the first path: Seen, replies, a card's
// note, the live stream, and the one line a refused page load shows.

import fs from 'node:fs';
import path from 'node:path';

import { readSse } from '@humanctl/api';
import { hiddenFilterHas } from '@humanctl/api/hidden-filter';
import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, ONE_CARD_BOARD, tempDir, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('Seen and replies', () => {
  it('Seen takes a post out of needs you, Mark unread puts it back, and a reply joins the thread', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC, origin: { harness: 'claude', repo: 'kiln', session: 's1' } });
    const first = await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()));
    expect(first).toMatchObject({ needsYou: true, seenAt: null, origin: { harness: 'claude', project: 'kiln', session: 's1' }, replies: [], media: [], machine: null, pinnedAt: null, savedAt: null });

    const seen = await t.req('POST', '/api/posts/mac/w/p1/seen', t.asUser(), { on: true });
    expect(seen.status).toBe(200);
    expect(await body(seen)).toMatchObject({ needsYou: false });
    const unread = await body(await t.req('POST', '/api/posts/mac/w/p1/seen', t.asUser(), { on: false }));
    expect(unread).toMatchObject({ needsYou: true, seenAt: null });

    const r = await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: '  Looks right to me  ' });
    expect(r.status).toBe(200);
    expect(await body(r)).toMatchObject({ reply: { from: 'human', text: 'Looks right to me' } });
    expect((await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: '   ' })).status).toBe(400);
    const after = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect((after.items as Json[])[0]).toMatchObject({ replies: [{ from: 'human', text: 'Looks right to me' }] });

    // An agent's reply cannot mark a post as seen by the person.
    expect((await t.req('POST', '/api/posts/mac/w/p1/seen', t.asToken(token), { on: true })).status).toBe(403);
    expect(await body(await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(token), { text: 'x' }))).toMatchObject({ reply: { from: 'agent', text: 'x' } });
    expect((await t.req('POST', '/api/posts/mac/w/nope/seen', t.asUser(), {})).status).toBe(404);
  });
});

describe('notes', () => {
  it('saves a note on a card with a log entry, returns it with the board, and clears it', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    const n = await t.req('PUT', '/api/boards/b1/notes/c1', t.asUser(), { text: 'only if the tests pass' });
    expect(n.status).toBe(200);
    expect(await body(n)).toMatchObject({ cardId: 'c1', voterId: 'robin', text: 'only if the tests pass' });
    const same = await t.req('PUT', '/api/boards/b1/notes/c1', t.asUser(), { text: 'only if the tests pass' });
    expect(same.status).toBe(200);
    const board = await body(await t.req('GET', '/api/boards/b1', t.asUser()));
    expect(board.cardList).toMatchObject([{ id: 'c1', vote: null, note: 'only if the tests pass' }]);
    const logs = t.folder.db.prepare(`SELECT action, text FROM board_log WHERE board_id = 'b1'`).all();
    expect(logs).toEqual([{ action: 'note', text: 'only if the tests pass' }]);
    await t.req('PUT', '/api/boards/b1/notes/c1', t.asUser(), { text: '' });
    expect((await body(await t.req('GET', '/api/boards/b1', t.asUser()))).cardList).toMatchObject([{ note: null }]);
    expect((await t.req('PUT', '/api/boards/b1/notes/zz', t.asUser(), { text: 'x' })).status).toBe(404);
    expect((await t.req('PUT', '/api/boards/b1/notes/c1', t.asToken(token), { text: 'x' })).status).toBe(403);
  });
});

describe('the live stream', () => {
  it('says hello, then sends a change with its seq for each write', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const ac = new AbortController();
    const res = await t.app.request('/api/stream', { headers: t.asUser(), signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    const events = readSse(res.body!);
    expect((await events.next()).value).toMatchObject({ event: 'hello' });
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const change = await events.next();
    expect(change.value).toMatchObject({ event: 'change' });
    expect((JSON.parse(change.value!.data) as { seq: number }).seq).toBeGreaterThan(0);
    ac.abort();
    await events.return(undefined);
  });

  it('needs feed.read from a token', async () => {
    const t = testApp();
    const token = await t.issue('mac', ['post']);
    expect((await t.req('GET', '/api/stream', t.asToken(token))).status).toBe(403);
  });
});

describe('sign-in', () => {
  it('a refused page load shows one plain line; a refused API call stays JSON', async () => {
    const t = testApp();
    const page = await t.app.request('/taste/b1');
    expect(page.status).toBe(401);
    expect(page.headers.get('content-type')).toMatch(/text\/html/);
    expect(await page.text()).toMatch(/<p>Sign-in needed: [^<]+<\/p>/);
    const api = await t.app.request('/api/feed');
    expect(api.status).toBe(401);
    expect(await body(api)).toMatchObject({ ok: false });
    const wrong = await t.app.request('/', { headers: { 'x-humanctl-proxy-secret': 'x'.repeat(64), 'x-humanctl-email': 'owner@example.test' } });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toMatch(/Sign-in needed/);
  });

  it('names the email the proxy signed in when that email has no account, escaped', async () => {
    const t = testApp();
    const page = await t.app.request('/', { headers: t.asUser({ 'x-humanctl-email': 'a<b>@example.test' }) });
    expect(page.status).toBe(403);
    const html = await page.text();
    expect(html).toMatch(/<p>Sign-in needed: you are signed in as a&#60;b&#62;@example\.test, which has no account on this server\./);
    expect(html).not.toMatch(/<b>/);
  });
});

describe('Hidden', () => {
  it('omits hidden posts and boards from the feed and board list when Hidden is off', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC, origin: { repo: 'errands' } });
    await t.req('PUT', '/api/posts/mac/w/p2', t.asToken(token), { document: DOC, origin: { repo: 'kiln' } });
    await t.req('PUT', '/api/posts/mac/w/p3', t.asToken(token), { document: DOC, origin: { repo: 'errands' } });
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: ONE_CARD_BOARD });
    const hide = (payload: Record<string, unknown>) => ({ type: 'hide.set', ownerId: t.owner.userId, actor: 'system' as const, auth: 'system' as const, source: 'cli' as const, payload });
    commit(t.folder.db, [
      hide({ scope: 'source', key: 'harness=|repo=errands|host=', match: { repo: 'errands' }, hidden: true }),
      hide({ scope: 'item', key: 'post:mac/w/p3', hidden: false }),
      hide({ scope: 'item', key: 'post:mac/w/p2', hidden: true }),
      hide({ scope: 'board', key: 'b2', hidden: true }),
    ]);
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    // The feed includes b1's card and omits b2's card because its board is hidden.
    expect((feed.items as Json[]).map((i) => i.id)).toEqual(['board-b1', 'p3']);
    const boards = await body(await t.req('GET', '/api/boards', t.asUser()));
    expect((boards.boards as Json[]).map((b) => b.boardId)).toEqual(['b1']);
    const b2 = await t.req('GET', '/api/boards/b2', t.asUser());
    expect(b2.status).toBe(403);
    expect(await body(b2)).toMatchObject({ hidden: true });
  });
});

describe('the feed past its first 200', () => {
  it('counts needs you across the store and keeps waiting, pinned and saved items past the page', async () => {
    const t = testApp();
    const me = t.owner.userId;
    const ev = (type: string, payload: Record<string, unknown>) => ({ type, ownerId: me, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const, origin: { host: 'mac', workspace: 'w' }, payload });
    const old = (i: number): string => new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString();
    commit(t.folder.db, [
      ev('ask.put', { item: { type: 'ask', host: 'mac', workspace: 'w', id: 'old-ask' }, title: 'Still open?', status: 'open', createdAt: old(0), options: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] }),
      ev('post.put', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-pin' }, title: 'Pinned long ago', blocks: [{ type: 'text', text: 'x' }], status: 'fyi', createdAt: old(1) }),
      ev('post.put', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-save' }, title: 'Saved long ago', blocks: [{ type: 'text', text: 'x' }], status: 'fyi', createdAt: old(2) }),
      ev('post.put', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-snoozed' }, title: 'Snoozed review', blocks: [{ type: 'review', text: 'look' }], status: 'review', createdAt: old(3) }),
      ev('post.put', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-plain' }, title: 'Plain old', blocks: [{ type: 'text', text: 'x' }], status: 'fyi', createdAt: old(4) }),
      ev('mark.set', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-pin' }, mark: 'pinned', on: true }),
      ev('mark.set', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-save' }, mark: 'saved', on: true }),
      ev('mark.set', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old-snoozed' }, mark: 'snoozed', on: true, until: new Date(Date.now() + 3600e3).toISOString() }),
      ...Array.from({ length: 201 }, (_, i) => ev('post.put', { item: { type: 'post', host: 'mac', workspace: 'w', id: `new-${i}` }, title: `New ${i}`, blocks: [{ type: 'text', text: 'x' }], status: i === 0 ? 'review' : 'fyi', createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() })),
    ]);
    const feed = await body(await t.req('GET', '/api/feed?limit=200', t.asUser()));
    const ids = (feed.items as Json[]).map((i) => String(i.id));
    expect(ids.slice(0, 200).every((id) => id.startsWith('new-'))).toBe(true);
    // Beyond the newest 200, keep pending items (the newest review, the snoozed review and the open ask) and items
    // the owner pinned or saved. Leave out the older ordinary post.
    expect(ids.slice(200)).toEqual(['new-0', 'old-snoozed', 'old-save', 'old-pin', 'old-ask']);
    expect(ids).not.toContain('old-plain');
    // Count the older open ask and the newest review. Skip the snoozed review.
    expect(feed.needsYou).toBe(2);
  });
});

describe('the page\'s hidden content filter', () => {
  it('puts a filter of every hidden post in the signed-in page, and none in a refused one', async () => {
    const dist = tempDir('web');
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head><script type="module" src="/assets/a.js"></script></head><body></body></html>');
    const t = testApp({ webDist: dist });
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC, origin: { repo: 'errands' } });
    await t.req('PUT', '/api/posts/mac/w/p2', t.asToken(token), { document: DOC, origin: { repo: 'kiln' } });
    const filterOf = async (headers: Record<string, string>): Promise<string | null> => {
      const html = await (await t.app.request('/', { headers })).text();
      return /<meta name="humanctl-hidden" content="([^"]*)">/.exec(html)?.[1] ?? null;
    };
    expect(await filterOf(t.asUser())).toBe('0.');
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'source', key: 'harness=|repo=errands|host=', match: { repo: 'errands' }, hidden: true } }]);
    const f = await filterOf(t.asUser());
    expect(f).toMatch(/^256\.[0-9a-f]{64}$/);
    expect(hiddenFilterHas(f, 'post:mac/w/p1')).toBe(true);
    expect(hiddenFilterHas(f, 'post:mac/w/p2')).toBe(false);
    // A load refused for no sign-in gets the app with no filter, so it draws no copy.
    expect(await filterOf({})).toBeNull();
  });

  it('puts a hidden board in the filter as board:<id>, and the owner id in the page', async () => {
    const dist = tempDir('web');
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    const t = testApp({ webDist: dist });
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: ONE_CARD_BOARD });
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'board', key: 'b2', hidden: true } }]);
    const html = await (await t.app.request('/', { headers: t.asUser() })).text();
    const f = /<meta name="humanctl-hidden" content="([^"]*)">/.exec(html)?.[1];
    expect(hiddenFilterHas(f, 'board:b2')).toBe(true);
    expect(hiddenFilterHas(f, 'board:b1')).toBe(false);
    expect(/<meta name="humanctl-person" content="([^"]*)">/.exec(html)?.[1]).toBe(t.owner.userId);
    const refused = await (await t.app.request('/', { headers: {} })).text();
    expect(refused).not.toMatch(/humanctl-person/);
  });
});

describe('the page and its writes', () => {
  it('serves the built page with a fresh nonce CSP that no frame may hold', async () => {
    const dist = tempDir('web');
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" crossorigin href="/assets/a.css"><script type="module" crossorigin src="/assets/a.js"></script></head><body></body></html>');
    const t = testApp({ webDist: dist });
    const a = await t.app.request('/', { headers: t.asUser() });
    const b = await t.app.request('/taste/b1', { headers: t.asUser() });
    const csp = a.headers.get('content-security-policy') ?? '';
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toMatch(/default-src 'none'/);
    expect(csp).toMatch(/script-src 'nonce-[^']+' 'strict-dynamic'/);
    expect(csp).toMatch(/frame-ancestors 'none'/);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
    expect(a.headers.get('x-frame-options')).toBe('DENY');
    expect(a.headers.get('referrer-policy')).toBe('no-referrer');
    const html = await a.text();
    expect(html).toContain(`<script nonce="${nonce}" type="module"`);
    expect(html).toContain(`<link nonce="${nonce}" rel="stylesheet"`);
    expect(b.headers.get('content-security-policy')).not.toBe(csp);
    // The placeholder before a build carries the same headers.
    const bare = testApp();
    const p = await bare.app.request('/', { headers: bare.asUser() });
    expect([p.headers.get('x-frame-options'), /frame-ancestors 'none'/.test(p.headers.get('content-security-policy') ?? '')]).toEqual(['DENY', true]);
    // So does the one line a refused load gets.
    const refused = await bare.app.request('/');
    expect([refused.status, refused.headers.get('x-frame-options'), refused.headers.get('content-security-policy')]).toEqual([401, 'DENY', "default-src 'none'; frame-ancestors 'none'"]);
  });

  it("refuses an opaque origin, and a person's write without the client header", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    expect((await t.req('GET', '/api/feed', t.asUser({ origin: 'null' }))).status).toBe(403);
    const { 'x-humanctl-client': _client, ...bare } = t.asUser();
    expect(_client).toBe('page');
    const r = await t.req('POST', '/api/posts/mac/w/p1/answer', bare, { choiceId: 'yes' });
    expect(r.status).toBe(403);
    expect(await body(r)).toMatchObject({ error: /x-humanctl-client/ });
    expect((await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'yes' })).status).toBe(200);
  });
});
