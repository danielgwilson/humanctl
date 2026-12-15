// Check the shared visibility rules in src/reads/hidden.ts with table tests, then exercise them through the feed,
// counts, posts, boards, files and live stream.

import { readSse } from '@humanctl/api';
import { commit, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { boardHidden, hideMatchFrom, hideMatches, itemHidden, type HideMatch, type HideState, type Origin } from '../src/reads/hidden.ts';
import { DOC, ONE_CARD_BOARD, testApp } from './helpers.ts';

const work: Origin = { host: 'laptop', harness: 'claude-code', repo: 'app' };
const personal: Origin = { host: 'laptop', harness: 'openclaw', repo: 'personal' };
const vm: Origin = { host: 'vm-1', harness: 'openclaw', repo: 'app' };
const state = (s: { items?: Record<string, boolean>; boards?: Record<string, boolean>; rules?: HideMatch[] }): HideState =>
  ({ items: new Map(Object.entries(s.items ?? {})), boards: new Map(Object.entries(s.boards ?? {})), rules: s.rules ?? [] });

// [case, hidden state, item key, origin, linked board, expected visibility flag]
const ITEMS: Array<[string, HideState, string, Origin, string | undefined, boolean]> = [
  ['nothing is hidden until something says so', state({}), 'post:laptop/p/p1', personal, undefined, false],
  ['a rule on a source hides every item from it', state({ rules: [{ harness: 'openclaw' }] }), 'post:laptop/p/p1', personal, undefined, true],
  ['the same rule leaves another source alone', state({ rules: [{ harness: 'openclaw' }] }), 'post:laptop/w/w1', work, undefined, false],
  ['written hidden hides', state({ items: { 'post:laptop/w/w2': true } }), 'post:laptop/w/w2', work, undefined, true],
  ['written shown beats the source rule', state({ items: { 'post:laptop/p/p2': false }, rules: [{ repo: 'personal' }] }), 'post:laptop/p/p2', personal, undefined, false],
  ['an item marked hidden hides an ordinary post', state({ items: { 'post:laptop/w/w1': true }, rules: [{ repo: 'personal' }] }), 'post:laptop/w/w1', work, undefined, true],
  ['a rule needs every field it names: a codex rule misses claude-code in app', state({ rules: [{ harness: 'codex', repo: 'app' }] }), 'post:laptop/w/w1', work, undefined, false],
  ['a rule on a harness and a host leaves the same harness on another host alone', state({ rules: [{ harness: 'openclaw', host: 'vm-1' }] }), 'post:laptop/p/p1', personal, undefined, false],
  ['and hides it on its own host', state({ rules: [{ harness: 'openclaw', host: 'vm-1' }] }), 'post:vm-1/a/v2', vm, undefined, true],
  ['repo on a rule also matches the project the page shows', state({ rules: [{ repo: 'personal' }] }), 'post:laptop/x/x1', { host: 'laptop', harness: 'claude-code', repo: 'dotfiles', project: 'personal' }, undefined, true],
  ['a hidden board takes its feed post with it', state({ boards: { names: true } }), 'post:laptop/w/board-post-2', work, 'names', true],
  ['a board marked to show keeps its feed post although the source is hidden', state({ boards: { plans: false }, rules: [{ harness: 'openclaw' }] }), 'post:laptop/p/board-post', personal, 'plans', false],
  ['the post\'s own mark wins over its board\'s', state({ items: { 'post:laptop/w/board-post-2': false }, boards: { names: true } }), 'post:laptop/w/board-post-2', work, 'names', false],
  ['an item with no origin matches no rule', state({ rules: [{ harness: 'openclaw' }] }), 'ask:laptop/p/a1', {}, undefined, false],
];

// [case, hidden state, board id, origin, expected visibility flag]
const BOARDS: Array<[string, HideState, string, Origin, boolean]> = [
  ['a board follows its own mark', state({ boards: { names: true } }), 'names', work, true],
  ['the source rule reaches the board', state({ rules: [{ harness: 'openclaw' }] }), 'plans', personal, true],
  ['a board marked to show beats its source rule', state({ boards: { plans: false }, rules: [{ harness: 'openclaw' }] }), 'plans', personal, false],
  ['another source\'s board is untouched', state({ rules: [{ harness: 'openclaw' }] }), 'names', work, false],
];

describe('visibility rules', () => {
  it.each(ITEMS)('%s', (_what, h, key, origin, board, hidden) => {
    expect(itemHidden(h, key, origin, board)).toBe(hidden);
  });
  it.each(BOARDS)('%s', (_what, h, id, origin, hidden) => {
    expect(boardHidden(h, { id, origin })).toBe(hidden);
  });
  it('drops a rule with no usable field, and matches nothing without an origin', () => {
    expect(hideMatchFrom({})).toBeNull();
    expect(hideMatchFrom({ harness: '  ', repo: '' })).toBeNull();
    expect(hideMatchFrom({ repo: ' personal ', other: 'x' })).toEqual({ repo: 'personal' });
    expect(hideMatches({ harness: 'openclaw' }, undefined)).toBe(false);
  });
});

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('every reader uses them', () => {
  function setup() {
    const t = testApp();
    const me = t.owner.userId;
    const ev = (type: string, payload: J, origin: J | null = null) => ({ type, ownerId: me, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const, origin, payload });
    commit(t.folder.db, [
      ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'p', id: 'dinner' }, title: 'Dinner', blocks: [{ type: 'text', text: 'Friday' }], status: 'review' }, { host: 'laptop', harness: 'openclaw', repo: 'personal' }),
      ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'w', id: 'work' }, title: 'Work', blocks: [{ type: 'text', text: 'ok' }], status: 'fyi' }, { host: 'laptop', harness: 'claude-code', project: 'personal', repo: 'site' }),
      ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'w', id: 'board-post' }, title: 'Names board', blocks: [{ type: 'board', boardId: 'names', cards: 1 }], status: 'fyi' }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
      ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'w', id: 'pic' }, title: 'A picture', blocks: [{ type: 'media', artifacts: ['shot-1'], layout: 'row' }], status: 'fyi' }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
      ev('artifact.put', { item: { type: 'artifact', host: 'laptop', workspace: 'w', id: 'shot-1' }, title: 'shot', kind: 'preview', render: { type: 'image', entry: 'media.png' }, body: { bytes: 1, sha256: '0'.repeat(64) } }, { host: 'laptop', harness: 'claude-code', repo: 'app' }),
      ev('board.put', { boardId: 'names', title: 'Names', cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec: ONE_CARD_BOARD as unknown as J, origin: { host: 'laptop', harness: 'claude-code', repo: 'app' } }),
      ev('board.put', { boardId: 'plans', title: 'Plans', cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec: ONE_CARD_BOARD as unknown as J, origin: { host: 'laptop', harness: 'openclaw', repo: 'personal' } }),
      ev('hide.set', { scope: 'source', key: 'harness=|repo=personal|host=', match: { repo: 'personal' }, hidden: true }),
      ev('hide.set', { scope: 'board', key: 'names', hidden: true }),
      ev('hide.set', { scope: 'item', key: 'post:laptop/w/pic', hidden: true }),
    ]);
    const ref = t.folder.blobs.putBytes(Buffer.from('png'));
    t.folder.db.prepare('INSERT INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(me, 'imp_test', 'artifacts/laptop/w/shot-1/media.png', ref.sha256, ref.bytes, new Date().toISOString());
    t.folder.db.prepare('INSERT INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(me, 'imp_test', 'decks/names/files/img/a.png', ref.sha256, ref.bytes, new Date().toISOString());
    return t;
  }

  it('the feed, its count and the boards list leave hidden things out', async () => {
    const t = setup();
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    // Dinner: the repo rule. Work: the same rule through its project. The names board's post: its board. The picture: its own mark.
    expect((feed.items as Json[]).map((i) => i.id)).toEqual([]);
    expect(feed.needsYou).toBe(0);
    const boards = await body(await t.req('GET', '/api/boards', t.asUser()));
    // names by its mark, plans by the source rule: the Taste list and its badge are empty.
    expect(boards.boards).toEqual([]);
  });

  it('the post routes, a board and the files refuse what is hidden', async () => {
    const t = setup();
    for (const p of ['/api/posts/laptop/p/dinner', '/api/posts/laptop/w/work', '/api/posts/laptop/w/board-post']) {
      const r = await t.req('GET', p, t.asUser());
      expect(r.status, p).toBe(403);
      expect(await body(r)).toMatchObject({ hidden: true });
    }
    expect((await t.req('POST', '/api/posts/laptop/p/dinner/answer', t.asUser(), { note: 'no' })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/laptop/p/dinner/replies', t.asUser(), { text: 'no' })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/laptop/p/dinner/seen', t.asUser(), { on: true })).status).toBe(403);
    expect(await body(await t.req('GET', '/api/boards/names', t.asUser()))).toMatchObject({ hidden: true, error: 'this board is hidden' });
    expect((await t.req('PUT', '/api/boards/plans/votes/c1', t.asUser(), { v: 'agree' })).status).toBe(403);
    expect((await t.req('PUT', '/api/boards/plans/notes/c1', t.asUser(), { text: 'x' })).status).toBe(403);
    expect((await t.app.request('/api/files/laptop/w/shot-1', { headers: t.asUser() })).status).toBe(403);
    expect((await t.app.request('/api/boards/names/files/img/a.png', { headers: t.asUser() })).status).toBe(403);
    // Shown again, they come back.
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'item', key: 'post:laptop/w/pic', hidden: false } }]);
    expect((await t.app.request('/api/files/laptop/w/shot-1', { headers: t.asUser() })).status).toBe(200);
  });

  it('the live stream stays quiet about hidden items and other hosts', async () => {
    const t = setup();
    const laptop = await t.issue('laptop');
    const other = await t.issue('vm-1', ['post', 'feed.read']);
    const listen = async (headers: Record<string, string>) => {
      const ac = new AbortController();
      const res = await t.app.request('/api/stream', { headers, signal: ac.signal });
      const events = readSse(res.body!);
      expect((await events.next()).value).toMatchObject({ event: 'hello' });
      const heard: string[] = [];
      void (async () => { for await (const e of events) heard.push(e.event); })().catch(() => undefined);
      return { heard, stop: () => ac.abort() };
    };
    const person = await listen(t.asUser());
    const vmToken = await listen(t.asToken(other));
    // A reply on a hidden post: the person hears nothing; the vm token hears nothing (another host).
    const write = (key: string, payload: J) => t.deps.bus.committed(99, t.owner.userId, [{ key, host: String((payload.item as J).host) }]);
    write('post:laptop/p/dinner', { item: { host: 'laptop' } });
    await new Promise((r) => setTimeout(r, 50));
    expect(person.heard).toEqual([]);
    // A new post from the laptop that is not hidden: the person hears it; the vm token does not.
    await t.req('PUT', '/api/posts/laptop/w2/fresh', t.asToken(laptop), { document: DOC });
    await new Promise((r) => setTimeout(r, 50));
    expect(person.heard).toEqual(['change']);
    expect(vmToken.heard).toEqual([]);
    // Another owner's commit reaches nobody here.
    t.deps.bus.committed(100, 'someone-else', [{ key: 'post:laptop/w/x', host: 'laptop' }]);
    await new Promise((r) => setTimeout(r, 50));
    expect(person.heard).toEqual(['change']);
    person.stop();
    vmToken.stop();
  });
});
