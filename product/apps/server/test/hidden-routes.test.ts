// Test the person's Hidden controls through ?hidden=1, the feed summary and the GET and POST routes at /api/hidden.

import { readSse } from '@humanctl/api';
import { commit, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { ONE_CARD_BOARD, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

function setup() {
  const t = testApp();
  const me = t.owner.userId;
  const ev = (type: string, payload: J, origin: J | null = null) => ({ type, ownerId: me, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const, origin, payload });
  commit(t.folder.db, [
    ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'p', id: 'dinner' }, title: 'Dinner\nwith notes', blocks: [{ type: 'text', text: 'Friday' }], status: 'review' }, { host: 'laptop', harness: 'openclaw', repo: 'personal' }),
    ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'w', id: 'work' }, title: 'Work', blocks: [{ type: 'text', text: 'ok' }], status: 'fyi' }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
    ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'w', id: 'salary' }, title: 'Salary bands', blocks: [{ type: 'text', text: 'ok' }], status: 'blocked' }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
    ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'w', id: 'pic' }, title: 'A picture', blocks: [{ type: 'media', artifacts: ['shot-1'], layout: 'row' }], status: 'fyi' }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
    ev('artifact.put', { item: { type: 'artifact', host: 'laptop', workspace: 'w', id: 'shot-1' }, title: 'shot', kind: 'preview', render: { type: 'image', entry: 'media.png' }, body: { bytes: 1, sha256: '0'.repeat(64) } }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
    ev('board.put', { boardId: 'names', title: 'Names', cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec: ONE_CARD_BOARD as unknown as J, origin: { host: 'laptop', harness: 'claude-code', repo: 'app' } }),
    ev('board.put', { boardId: 'plans', title: 'Plans', cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec: ONE_CARD_BOARD as unknown as J, origin: { host: 'laptop', harness: 'openclaw', repo: 'personal' } }),
    ev('hide.set', { scope: 'source', key: 'harness=|repo=personal|host=', match: { repo: 'personal' }, hidden: true }),
    ev('hide.set', { scope: 'board', key: 'names', hidden: true }),
    ev('hide.set', { scope: 'item', key: 'post:laptop/w/salary', hidden: true }),
    ev('hide.set', { scope: 'item', key: 'post:laptop/w/pic', hidden: true }),
  ]);
  const ref = t.folder.blobs.putBytes(Buffer.from('png'));
  t.folder.db.prepare('INSERT INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(me, 'imp_test', 'artifacts/laptop/w/shot-1/media.png', ref.sha256, ref.bytes, new Date().toISOString());
  t.folder.db.prepare('INSERT INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(me, 'imp_test', 'decks/names/files/img/a.png', ref.sha256, ref.bytes, new Date().toISOString());
  return t;
}

const ids = (feed: Json): string[] => (feed.items as Json[]).map((i) => String(i.id)).sort();

describe('hidden things stay off every read until the person asks', () => {
  it('the feed carries the summary; ?hidden=1 brings hidden items back, flagged, with the rules', async () => {
    const t = setup();
    const off = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect(ids(off)).toEqual(['work']);
    expect(off.needsYou).toBe(0);
    // By default the summary includes counts and omits the rules.
    expect(off.hidden).toEqual({ showing: false, count: 3, needsYou: 2, boards: 2, rules: [] });
    const on = await body(await t.req('GET', '/api/feed?hidden=1', t.asUser()));
    expect(ids(on)).toEqual(['dinner', 'pic', 'salary', 'work']);
    expect((on.items as Json[]).filter((i) => i.hidden).map((i) => i.id).sort()).toEqual(['dinner', 'pic', 'salary']);
    expect((on.items as Json[]).find((i) => i.id === 'work')).not.toHaveProperty('hidden');
    expect(on.needsYou).toBe(2);
    expect(on.hidden).toEqual({ showing: true, count: 3, needsYou: 2, boards: 2, rules: [{ repo: 'personal' }] });
  });

  it('a token gets no hidden posts in its feed, ?hidden=1 or not, its host\'s hidden boards only with ?hidden=1, and no summary', async () => {
    const t = setup();
    const token = await t.issue('laptop', ['post', 'feed.read', 'answers.read']);
    const feed = await body(await t.req('GET', '/api/feed?hidden=1', t.asToken(token)));
    expect(ids(feed)).toEqual(['work']);
    expect(feed).not.toHaveProperty('hidden');
    // A token can still read its own post directly without a hidden flag.
    const own = await t.req('GET', '/api/posts/laptop/w/salary?hidden=1', t.asToken(token));
    expect(own.status).toBe(200);
    expect(await body(own)).not.toHaveProperty('hidden');
    // A token sees its host's hidden boards in the list only with ?hidden=1, flagged as hidden.
    expect((await body(await t.req('GET', '/api/boards', t.asToken(token)))).boards).toEqual([]);
    expect(((await body(await t.req('GET', '/api/boards?hidden=1', t.asToken(token)))).boards as Array<{ boardId: string; hidden?: boolean }>).map((b) => [b.boardId, b.hidden]).sort())
      .toEqual([['names', true], ['plans', true]]);
    // A token can list and hide its host's content.
    const mine = await body(await t.req('GET', '/api/hidden', t.asToken(token))) as { list: { sources: Json[]; items: Json[]; boards: Json[] } };
    // The person's host-less rule (repo personal) is not in it; what it hides on this host is listed one by one.
    expect([mine.list.sources.map((s) => s.match), mine.list.items.map((i) => i.id).sort(), mine.list.boards.map((b) => b.boardId).sort()]).toEqual([[], ['dinner', 'pic', 'salary'], ['names', 'plans']]);
    expect(((mine as unknown as { hidden: { rules: unknown[] } }).hidden.rules)).toEqual([]);
    expect((await t.req('POST', '/api/hidden', t.asToken(token), { scope: 'board', boardId: 'plans', hidden: true })).status).toBe(200);
    const other = await t.issue('desk', ['post']);
    expect((await t.req('POST', '/api/hidden', t.asToken(other), { scope: 'board', boardId: 'plans', hidden: false })).status).toBe(403);
  });

  it('the post, board and file routes answer the person with ?hidden=1 and refuse without it', async () => {
    const t = setup();
    expect((await t.req('GET', '/api/posts/laptop/p/dinner', t.asUser())).status).toBe(403);
    expect(await body(await t.req('GET', '/api/posts/laptop/p/dinner?hidden=1', t.asUser()))).toMatchObject({ id: 'dinner', hidden: true });
    expect(await body(await t.req('POST', '/api/posts/laptop/p/dinner/seen?hidden=1', t.asUser(), { on: true }))).toMatchObject({ id: 'dinner', hidden: true, needsYou: false });
    expect((await t.req('POST', '/api/posts/laptop/p/dinner/replies?hidden=1', t.asUser(), { text: 'ok' })).status).toBe(200);
    expect((await t.req('GET', '/api/boards/names', t.asUser())).status).toBe(403);
    expect(await body(await t.req('GET', '/api/boards/names?hidden=1', t.asUser()))).toMatchObject({ boardId: 'names', hidden: true });
    expect((await t.req('PUT', '/api/boards/plans/votes/c1?hidden=1', t.asUser(), { v: 'agree' })).status).toBe(200);
    expect((await t.req('POST', '/api/boards/plans/opened', t.asUser(), {})).status).toBe(403);
    expect((await t.req('POST', '/api/boards/plans/opened?hidden=1', t.asUser(), {})).status).toBe(200);
    const boards = await body(await t.req('GET', '/api/boards?hidden=1', t.asUser()));
    expect((boards.boards as Json[]).map((b) => [b.boardId, b.hidden ?? false]).sort()).toEqual([['names', true], ['plans', true]]);
    expect((await t.app.request('/api/files/laptop/w/shot-1', { headers: t.asUser() })).status).toBe(403);
    expect((await t.app.request('/api/files/laptop/w/shot-1?hidden=1', { headers: t.asUser() })).status).toBe(200);
    expect((await t.app.request('/api/boards/names/files/img/a.png', { headers: t.asUser() })).status).toBe(403);
    expect((await t.app.request('/api/boards/names/files/img/a.png?hidden=1', { headers: t.asUser() })).status).toBe(200);
  });
});

// All page writes on a visible hidden board accept ?hidden=1, including pins and the next round.
describe("a person's writes on a hidden board", () => {
  const SPEC = { meta: { title: 'Gifts', sitting: 1 }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [
    { id: 'p1', n: 1, kind: 'image', file: 'img/a.png', title: 'A', sitting: 1 }, { id: 'c2', n: 2, title: 'Two', sitting: 2 },
  ] }] }] };
  function hiddenBoard() {
    const t = setup();
    const ev = (type: string, payload: J) => ({ type, ownerId: t.owner.userId, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const, origin: null, payload });
    commit(t.folder.db, [
      ev('board.put', { boardId: 'gifts', title: 'Gifts', cards: 2, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec: SPEC as unknown as J, origin: { host: 'laptop', harness: 'claude-code', repo: 'app' } }),
      ev('hide.set', { scope: 'board', key: 'gifts', hidden: true }),
    ]);
    return t;
  }
  const pin = { n: 1, x: 0.5, y: 0.5, text: 'Too dark', t: '2026-12-02T10:00:00.000Z' };

  it('takes a vote, a note, a pin and the next round with ?hidden=1, and refuses each without it', async () => {
    const t = hiddenBoard();
    const tries: Array<[string, string, Json]> = [
      ['PUT', '/api/boards/gifts/votes/p1', { v: 'agree' }],
      // Add the pin before the note. Notes become comments in the stored pin list, so adding the pin afterward
      // without a fresh read would use a stale list.
      ['PUT', '/api/boards/gifts/pins/p1', { pins: [pin], op: 'add', pin: 1 }],
      ['PUT', '/api/boards/gifts/notes/p1', { text: 'for Sam' }],
      ['POST', '/api/boards/gifts/sitting', { sitting: 2 }],
    ];
    for (const [method, url, b] of tries) {
      const off = await t.req(method, url, t.asUser(), b);
      expect([url, off.status]).toEqual([url, 403]);
      expect(await body(off)).toMatchObject({ hidden: true });
    }
    for (const [method, url, b] of tries) expect([url, (await t.req(method, `${url}?hidden=1`, t.asUser(), b)).status]).toEqual([url, 200]);
    const read = await body(await t.req('GET', '/api/boards/gifts?hidden=1', t.asUser()));
    expect(read).toMatchObject({ hidden: true, sitting: 2 });
    expect((read.cardList as Json[]).find((c) => c.id === 'p1')).toMatchObject({ vote: 'agree', note: 'for Sam', pins: [{ n: 1, text: 'Too dark' }, { n: 2, text: 'for Sam' }] });
  });

  it('answers the next round flagged hidden, so the page keeps the flag for its pictures and writes', async () => {
    const t = hiddenBoard();
    expect(await body(await t.req('POST', '/api/boards/gifts/sitting?hidden=1', t.asUser(), { sitting: 2 }))).toMatchObject({ boardId: 'gifts', sitting: 2, hidden: true });
    expect(await body(await t.req('POST', '/api/boards/plans/sitting?hidden=1', t.asUser(), { sitting: 1 }))).toMatchObject({ boardId: 'plans', hidden: true });
    // A board nobody hid carries no flag.
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'board', boardId: 'gifts', hidden: false });
    expect(await body(await t.req('POST', '/api/boards/gifts/sitting', t.asUser(), { sitting: 2 }))).not.toHaveProperty('hidden');
  });
});

describe('GET and POST /api/hidden', () => {
  it('lists each rule with what it hides, then items and boards hidden one by one', async () => {
    const t = setup();
    const r = await body(await t.req('GET', '/api/hidden', t.asUser()));
    const list = r.list as { sources: Json[]; items: Json[]; boards: Json[] };
    expect(list.sources).toMatchObject([{ key: 'harness=|repo=personal|host=', match: { repo: 'personal' }, posts: 1, boards: 1 }]);
    // The salary post and the picture by their own marks; dinner is under the rule; the first line of a title.
    expect(list.items.map((i) => [i.id, i.type, i.project])).toEqual([['pic', 'post', 'app'], ['salary', 'post', 'app']]);
    expect(list.boards).toEqual([{ boardId: 'names', title: 'Names' }]);
    expect(r.hidden).toMatchObject({ showing: true, rules: [{ repo: 'personal' }] });
  });

  it('hides and shows an item, a board and a source, and refuses what is not there', async () => {
    const t = setup();
    const set = (b: Json) => t.req('POST', '/api/hidden', t.asUser(), b);
    expect(await body(await set({ scope: 'item', type: 'post', host: 'laptop', workspace: 'w', id: 'work' }))).toMatchObject({ ok: true, hidden: { count: 4 } });
    expect((await t.req('GET', '/api/posts/laptop/w/work', t.asUser())).status).toBe(403);
    // An explicit choice to show an item takes precedence over its source rule.
    await set({ scope: 'item', type: 'post', host: 'laptop', workspace: 'p', id: 'dinner', hidden: false });
    expect((await t.req('GET', '/api/posts/laptop/p/dinner', t.asUser())).status).toBe(200);
    await set({ scope: 'board', boardId: 'plans', hidden: false });
    expect((await t.req('GET', '/api/boards/plans', t.asUser())).status).toBe(200);
    // Removing the rule; a second rule from the page on a whole project.
    await set({ scope: 'source', match: { repo: 'personal' }, hidden: false });
    expect(await body(await set({ scope: 'source', match: { repo: 'app' } }))).toMatchObject({ hidden: { rules: [{ repo: 'app' }] } });
    expect(ids(await body(await t.req('GET', '/api/feed', t.asUser())))).toEqual(['dinner']);
    expect((await set({ scope: 'item', type: 'post', host: 'laptop', workspace: 'w', id: 'nope' })).status).toBe(404);
    expect((await set({ scope: 'board', boardId: 'nope' })).status).toBe(404);
    expect((await set({ scope: 'source', match: {} })).status).toBe(400);
    expect((await set({ scope: 'board', board: 'names' })).status).toBe(400);
  });

  it('a hide is one hide.set event from the page, heard on the live stream', async () => {
    const t = setup();
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'post', host: 'laptop', workspace: 'w', id: 'work' });
    const ev = t.folder.db.prepare(`SELECT type, source, actor, payload FROM events WHERE type = 'hide.set' ORDER BY seq DESC LIMIT 1`).get() as Json;
    expect(ev.source).toBe('page');
    expect(String(ev.actor)).toMatch(/^user:/);
    expect(JSON.parse(String(ev.payload))).toEqual({ scope: 'item', key: 'post:laptop/w/work', hidden: true });
  });

  it('answers every board read the same way for the same caller: list, read, score, card, files, votes, vote stream, export (reads/board-access.ts)', async () => {
    const t = setup();
    const own = await t.issue('laptop', ['answers.read']);
    const other = await t.issue('desk', ['answers.read']);
    const reads = (q: string) => ['/api/boards/names', '/api/boards/names/score', '/api/boards/names/cards/c1/html', '/api/boards/names/files/x.png', '/api/boards/names/votes', '/api/boards/names/votes/stream', '/api/boards/names/export']
      .map((p) => `${p}${q}`);
    const verdict = async (h: Record<string, string>, q: string) => Promise.all(reads(q).map(async (p) => {
      // The vote stream stays open when reached: read its status, then let it go.
      const ac = new AbortController();
      const r = await t.app.request(p, { headers: h, signal: ac.signal });
      const b = r.status === 403 ? await r.json() as { error?: string } : {};
      ac.abort();
      return r.status === 403 ? (b.error === 'this board is hidden' ? 'hidden' : 'denied') : 'reached';
    }));
    const listed = async (h: Record<string, string>, q: string) => ((await body(await t.req('GET', `/api/boards${q}`, h))).boards as Array<{ boardId: string }>).map((b) => b.boardId).sort();
    // The person: refused everywhere without ?hidden=1, reached everywhere with it.
    const all = (v: string) => Array.from({ length: 7 }, () => v);
    expect(await verdict(t.asUser(), '')).toEqual(all('hidden'));
    expect(await verdict(t.asUser(), '?hidden=1')).toEqual(all('reached'));
    expect([await listed(t.asUser(), ''), await listed(t.asUser(), '?hidden=1')]).toEqual([[], ['names', 'plans']]);
    // The board's own host's token: reaches it on every read; lists it only with ?hidden=1.
    expect(await verdict(t.asToken(own), '')).toEqual(all('reached'));
    expect([await listed(t.asToken(own), ''), await listed(t.asToken(own), '?hidden=1')]).toEqual([[], ['names', 'plans']]);
    // Another host's token: held off by can(), never told it is hidden, and never lists it.
    expect(await verdict(t.asToken(other), '?hidden=1')).toEqual(all('denied'));
    expect(await listed(t.asToken(other), '?hidden=1')).toEqual([]);
  });

  it("reports the owner's actions on hidden boards and posts to the token for that host", async () => {
    const t = setup();
    const own = await t.issue('laptop', ['answers.read']);
    expect((await body(await t.req('GET', '/api/inbox', t.asToken(own)))).items).toEqual([]);
    expect((await t.req('PUT', '/api/boards/names/votes/c1?hidden=1', t.asUser(), { v: 'agree' })).status).toBe(200);
    expect((await t.req('POST', '/api/posts/laptop/w/salary/replies?hidden=1', t.asUser(), { text: 'on the hidden post' })).status).toBe(200);
    expect((await t.req('POST', '/api/posts/laptop/w/work/replies', t.asUser(), { text: 'on the open post' })).status).toBe(200);
    const items = (await body(await t.req('GET', '/api/inbox', t.asToken(own)))).items as Array<{ kind: string; vote?: { board: string }; item?: { id: string } }>;
    // The owner's reply also marks the blocked post as seen.
    expect(items.map((c) => [c.kind, c.vote?.board ?? c.item?.id])).toEqual([['vote.set', 'names'], ['reply.add', 'salary'], ['post.seen', 'salary'], ['reply.add', 'work']]);
  });

  it("streams the owner's hidden post reply and board vote only to the affected host", async () => {
    const t = setup();
    const own = await t.issue('laptop', ['answers.read', 'feed.read']);
    const other = await t.issue('desk', ['answers.read', 'feed.read']);
    const listen = async (headers: Record<string, string>) => {
      const ac = new AbortController();
      const res = await t.app.request('/api/stream', { headers, signal: ac.signal });
      const events = readSse(res.body!);
      expect((await events.next()).value).toMatchObject({ event: 'hello' });
      const heard: string[] = [];
      void (async () => {
        for await (const e of events) {
          if (e.event !== 'change') continue;
          const c = JSON.parse(e.data) as { kind: string; vote?: { board: string }; item?: { id: string } };
          heard.push(`${c.kind} ${c.vote?.board ?? c.item?.id ?? ''}`);
        }
      })().catch(() => undefined);
      return { heard, stop: () => ac.abort() };
    };
    const ownStream = await listen(t.asToken(own));
    const otherStream = await listen(t.asToken(other));
    expect((await t.req('PUT', '/api/boards/names/votes/c1?hidden=1', t.asUser(), { v: 'agree' })).status).toBe(200);
    expect((await t.req('POST', '/api/posts/laptop/w/salary/replies?hidden=1', t.asUser(), { text: 'on the hidden post' })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(ownStream.heard).toEqual(['vote.set names', 'reply.add salary', 'post.seen salary']);
    expect(otherStream.heard).toEqual([]);
    expect((await body(await t.req('GET', '/api/inbox', t.asToken(other)))).items).toEqual([]);
    ownStream.stop();
    otherStream.stop();
  });

  it('deals hidden boards into the run as the board list lists them: a token its own host\'s, never another\'s', async () => {
    const t = setup();
    const own = await t.issue('laptop', ['answers.read']);
    const other = await t.issue('mac', ['answers.read']);
    const plan = async (h: Record<string, string>, q: string, b: Json = {}) => ((await body(await t.req('POST', `/api/taste-run${q}`, h, b))).run as { stints: Array<{ boardId: string }> }).stints.map((s) => s.boardId).sort();
    expect(await plan(t.asUser(), '')).toEqual([]);
    expect(await plan(t.asUser(), '?hidden=1')).toEqual(['names', 'plans']);
    // Include the token's own hidden boards in a run with either ?hidden=1 or the hidden flag in the request body.
    // The queue also accepts ?hidden=1.
    expect(await plan(t.asToken(own), '')).toEqual([]);
    expect(await plan(t.asToken(own), '?hidden=1')).toEqual(['names', 'plans']);
    expect(await plan(t.asToken(own), '', { hidden: true })).toEqual(['names', 'plans']);
    expect(await plan(t.asUser(), '', { hidden: true })).toEqual(['names', 'plans']);
    // Another host's token: both boards are laptop's, so none, however it asks.
    expect(await plan(t.asToken(other), '?hidden=1')).toEqual([]);
    expect(await plan(t.asToken(other), '', { hidden: true })).toEqual([]);
  });
});
