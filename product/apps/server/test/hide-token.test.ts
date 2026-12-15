// An agent can manage and list hidden items, boards and sources only on its own host.

import { describe, expect, it } from 'vitest';

import { DOC, ONE_CARD_BOARD, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('hide from an agent', () => {
  it("hides its own post, artifact, board and source; another host's is refused; its list is its own", async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const vm = await t.issue('vm');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(mac), { document: DOC });
    await t.req('PUT', '/api/posts/vm/w/v1', t.asToken(vm), { document: DOC });
    await t.req('PUT', '/api/artifacts/mac/w/shot', t.asToken(mac), { name: 'shot.png', content: PNG });
    await t.req('PUT', '/api/boards/b1', t.asToken(mac), { spec: ONE_CARD_BOARD });
    const hide = (token: string, body: Json) => t.req('POST', '/api/hidden', t.asToken(token), body);
    expect((await hide(mac, { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'p1', hidden: true })).status).toBe(200);
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).status).toBe(403);
    expect((await hide(mac, { scope: 'item', type: 'artifact', host: 'mac', workspace: 'w', id: 'shot', hidden: true })).status).toBe(200);
    expect((await t.req('GET', '/api/files/mac/w/shot', t.asUser())).status).toBe(403);
    expect((await hide(mac, { scope: 'board', boardId: 'b1', hidden: true })).status).toBe(200);
    expect((await t.req('GET', '/api/boards/b1', t.asUser())).status).toBe(403);
    // A source rule from a token is on its own machine.
    expect((await hide(mac, { scope: 'source', match: { repo: 'kiln' }, hidden: true })).status).toBe(200);
    const list = (await (await t.req('GET', '/api/hidden', t.asToken(mac))).json()) as { hidden: Json; list: { sources: { match: Json }[]; items: Json[]; boards: Json[] } };
    expect(list.list.sources.map((s) => s.match)).toEqual([{ repo: 'kiln', host: 'mac' }]);
    expect(list.list.items.map((i) => i.id)).toEqual(['p1']);
    expect(list.list.boards.map((b) => b.boardId)).toEqual(['b1']);
    // Another host's post, and a rule on another machine, are refused; the vm token's list holds none of mac's.
    expect((await hide(mac, { scope: 'item', type: 'post', host: 'vm', workspace: 'w', id: 'v1', hidden: true })).status).toBe(403);
    expect((await hide(mac, { scope: 'source', match: { repo: 'kiln', host: 'vm' }, hidden: true })).status).toBe(403);
    expect((await hide(vm, { scope: 'board', boardId: 'b1', hidden: false })).status).toBe(403);
    const theirs = (await (await t.req('GET', '/api/hidden', t.asToken(vm))).json()) as { list: { items: Json[]; boards: Json[]; sources: Json[] } };
    expect([theirs.list.items, theirs.list.boards, theirs.list.sources]).toEqual([[], [], []]);
    // Shown again.
    expect((await hide(mac, { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'p1', hidden: false })).status).toBe(200);
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).status).toBe(200);
  });

  it("respects the owner's choices and reports when nothing is hidden", async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const put = (id: string, repo = 'work') => t.req('PUT', `/api/posts/mac/w/${id}`, t.asToken(mac), { document: DOC, origin: { repo } });
    for (const id of ['p1', 'p3', 'p4']) await put(id);
    await put('p2', 'kiln');
    await t.req('PUT', '/api/boards/b1', t.asToken(mac), { spec: ONE_CARD_BOARD });
    const person = (body: Json) => t.req('POST', '/api/hidden', t.asUser(), body);
    const agent = (body: Json) => t.req('POST', '/api/hidden', t.asToken(mac), body);
    const item = (id: string, hidden: boolean): Json => ({ scope: 'item', type: 'post', host: 'mac', workspace: 'w', id, hidden });
    expect((await person(item('p1', true))).status).toBe(200);
    expect((await person({ scope: 'source', match: { repo: 'kiln' }, hidden: true })).status).toBe(200);
    expect((await person({ scope: 'source', match: { repo: 'app', host: 'mac' }, hidden: true })).status).toBe(200);
    expect((await person({ scope: 'board', boardId: 'b1', hidden: true })).status).toBe(200);
    const refused = async (r: Response, line: RegExp) => { expect(r.status).toBe(403); expect(((await r.json()) as Json).error).toMatch(line); };
    // Check the owner's item mark, rule across hosts, rule on this host and board mark.
    await refused(await agent(item('p1', false)), /only the owner can unhide post p1 because they hid it/);
    await refused(await agent(item('p2', false)), /only the owner can unhide post p2 because their rule hides it/);
    await refused(await agent({ scope: 'source', match: { repo: 'app' }, hidden: false }), /only the owner can remove the rule they set for source repo=app host=mac/);
    await refused(await agent({ scope: 'board', boardId: 'b1', hidden: false }), /only the owner can unhide board b1 because they hid it/);
    for (const path of ['/api/posts/mac/w/p1', '/api/posts/mac/w/p2', '/api/boards/b1']) expect((await t.req('GET', path, t.asUser())).status, path).toBe(403);
    // What an agent hid, an agent shows; hiding anything on its host stays open to it.
    expect((await agent(item('p3', true))).status).toBe(200);
    expect((await agent(item('p3', false))).status).toBe(200);
    expect((await agent({ scope: 'source', match: { repo: 'scratch' }, hidden: true })).status).toBe(200);
    expect((await agent({ scope: 'source', match: { repo: 'scratch' }, hidden: false })).status).toBe(200);
    expect((await agent(item('p1', true))).status).toBe(200);
    // A show that changes nothing says so.
    const none = await agent(item('p4', false));
    expect([none.status, ((await none.json()) as Json).error]).toEqual([404, 'post p4 is not hidden']);
    expect((await agent({ scope: 'source', match: { repo: 'none' }, hidden: false })).status).toBe(404);
    // Only rules naming the token's host appear. The owner's rule across hosts hides p2, so p2 appears without
    // disclosing the rule or the repo name.
    const mine = (await (await t.req('GET', '/api/hidden', t.asToken(mac))).json()) as { hidden: Json; list: { sources: { match: Json }[]; items: Json[]; boards: Json[] } };
    expect([mine.list.sources.map((x) => x.match), mine.list.items.map((x) => x.id), mine.list.boards.map((b) => b.boardId)]).toEqual([[{ repo: 'app', host: 'mac' }], ['p2', 'p1'], ['b1']]);
    expect([JSON.stringify(mine.list.sources), JSON.stringify(mine.hidden.rules)].join()).not.toContain('kiln');
    // The person shows anything.
    expect((await person(item('p1', false))).status).toBe(200);
    expect((await person({ scope: 'source', match: { repo: 'kiln' }, hidden: false })).status).toBe(200);
  });

  it('preserves owner marks and rules across updates and repeated agent requests', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const put = (id: string, repo = 'work', extra: Json = {}) => t.req('PUT', `/api/posts/mac/w/${id}`, t.asToken(mac), { document: { ...DOC, title: `Post ${id}` }, origin: { repo }, ...extra });
    for (const id of ['p2', 'p6', 'p7']) await put(id);
    await put('p5', 'secret');
    await t.req('PUT', '/api/boards/b2', t.asToken(mac), { spec: ONE_CARD_BOARD });
    const person = (body: Json) => t.req('POST', '/api/hidden', t.asUser(), body);
    const agent = (body: Json) => t.req('POST', '/api/hidden', t.asToken(mac), body);
    const item = (id: string, hidden: boolean): Json => ({ scope: 'item', type: 'post', host: 'mac', workspace: 'w', id, hidden });
    const seen = async (path: string) => (await t.req('GET', path, t.asUser())).status;
    const setBy = (key: string) => t.folder.db.prepare('SELECT set_by FROM hidden WHERE key = ?').get(key);

    // 1. An agent can edit a post with --shown, but the post stays hidden if the owner hid it.
    await person(item('p2', true));
    const shown = await put('p2', 'work', { hidden: false, document: { ...DOC, title: 'Post p2, edited' } });
    expect(shown.status).toBe(200);
    expect(await shown.json()).toMatchObject({ note: 'stays hidden: only the owner can unhide post p2 because they hid it' });
    expect(await seen('/api/posts/mac/w/p2')).toBe(403);
    expect(await (await t.req('GET', '/api/posts/mac/w/p2?hidden=1', t.asUser())).json()).toMatchObject({ title: 'Post p2, edited' });

    // 2. Hiding the same item again leaves the person recorded as the one who set the mark.
    await person(item('p6', true));
    expect((await agent(item('p6', true))).status).toBe(200);
    expect(setBy('post:mac/w/p6')).toEqual({ set_by: 'person' });
    expect((await agent(item('p6', false))).status).toBe(403);
    await person({ scope: 'board', boardId: 'b2', hidden: true });
    expect((await agent({ scope: 'board', boardId: 'b2', hidden: true })).status).toBe(200);
    expect((await agent({ scope: 'board', boardId: 'b2', hidden: false })).status).toBe(403);
    expect(await seen('/api/posts/mac/w/p6')).toBe(403);

    // 3. An agent cannot bypass the owner's rule by adding a mark and then trying to remove it.
    await person({ scope: 'source', match: { repo: 'secret' }, hidden: true });
    expect((await agent(item('p5', true))).status).toBe(200);
    const lift = await agent(item('p5', false));
    expect([lift.status, ((await lift.json()) as Json).error]).toEqual([403, 'only the owner can unhide post p5 because their rule hides it']);
    expect(await seen('/api/posts/mac/w/p5')).toBe(403);
    // The rule also covers boards.
    expect((await t.req('PUT', '/api/boards/sb', t.asToken(mac), { spec: ONE_CARD_BOARD, origin: { repo: 'secret' } })).status).toBe(200);
    expect((await agent({ scope: 'board', boardId: 'sb', hidden: true })).status).toBe(200);
    expect((await agent({ scope: 'board', boardId: 'sb', hidden: false })).status).toBe(403);
    expect(await seen('/api/boards/sb')).toBe(403);
    // Without an owner mark or rule, an agent can remove its own mark. No explicit visibility mark remains.
    expect((await agent(item('p7', true))).status).toBe(200);
    expect((await agent(item('p7', false))).status).toBe(200);
    expect(setBy('post:mac/w/p7')).toBeUndefined();
    expect(await seen('/api/posts/mac/w/p7')).toBe(200);
  });

  it("says when its own rule keeps a post hidden after --shown or unhide, and how to lift the rule", async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p8', t.asToken(mac), { document: DOC, origin: { repo: 'scratch' } });
    expect((await t.req('POST', '/api/hidden', t.asToken(mac), { scope: 'source', match: { repo: 'scratch' }, hidden: true })).status).toBe(200);
    const line = 'stays hidden: your rule repo=scratch host=mac hides post p8; lift it with humanctl unhide --source --repo scratch';
    const shown = await t.req('PUT', '/api/posts/mac/w/p8', t.asToken(mac), { document: DOC, origin: { repo: 'scratch' }, hidden: false });
    expect([shown.status, ((await shown.json()) as Json).note]).toEqual([200, line]);
    const unhide = await t.req('POST', '/api/hidden', t.asToken(mac), { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'p8', hidden: false });
    expect([unhide.status, ((await unhide.json()) as Json).note]).toEqual([200, line]);
    expect((await t.req('GET', '/api/posts/mac/w/p8', t.asUser())).status).toBe(403);
    // Lifting the rule, as the line says, shows it.
    expect((await t.req('POST', '/api/hidden', t.asToken(mac), { scope: 'source', match: { repo: 'scratch' }, hidden: false })).status).toBe(200);
    expect((await t.req('GET', '/api/posts/mac/w/p8', t.asUser())).status).toBe(200);
  });
});
