// A post at the same host, workspace and id replaces an imported ask in the feed. Show one card and preserve the
// owner's marks.

import { commit, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
type App = ReturnType<typeof testApp>;

function importAsks(t: App, ids: string[], workspace = 'w'): void {
  commit(t.folder.db, ids.map((id) => ({
    type: 'ask.put', ownerId: t.owner.userId, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const,
    origin: { host: 'mac', workspace, harness: 'claude-code' },
    payload: { item: { type: 'ask', host: 'mac', workspace, id }, title: `Imported ${id}?`, status: 'open', createdAt: '2026-11-28T19:00:00.000Z', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] } as J,
  })));
}
const cards = (f: Json): string[] => (f.items as Json[]).map((i) => `${String(i.kind)}:${String(i.id)}`).sort();
const listed = (h: Json): string[] => ((h.list as Json).items as Json[]).map((i) => `${String(i.type)}:${String(i.id)}`).sort();

describe('an imported ask and a post at its id', () => {
  it('shows one card and counts one in needs-you; the ask keeps its row, its events and its own read', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    importAsks(t, ['deposit', 'other']);
    const feed = async () => body(await t.req('GET', '/api/feed', t.asUser()));
    expect([cards(await feed()), (await feed()).needsYou]).toEqual([['ask:deposit', 'ask:other'], 2]);
    // Ask again at the same id using a post with a choices block.
    expect((await t.req('PUT', '/api/posts/mac/w/deposit', t.asToken(token), { document: DOC })).status).toBe(200);
    const after = await feed();
    expect([cards(after), after.needsYou]).toEqual([['ask:other', 'post:deposit'], 2]);
    // Another workspace's post at the same id leaves the ask alone.
    await t.req('PUT', '/api/posts/mac/w2/other', t.asToken(token), { document: DOC });
    expect(cards(await feed())).toEqual(['ask:other', 'post:deposit', 'post:other']);
    expect(await body(await t.req('GET', '/api/posts/mac/w/deposit?kind=ask', t.asUser()))).toMatchObject({ kind: 'ask', id: 'deposit', needsYou: true });
    expect(t.folder.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type = 'ask.put' AND json_extract(payload, '$.item.id') = 'deposit'`).get()).toEqual({ n: 1 });
  });

  it('copies the owner\'s hide, save, pin and snooze marks once as system events and lists the post as hidden', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    importAsks(t, ['secret', 'pinned', 'later']);
    const mark = (id: string, m: Json) => t.req('POST', `/api/posts/mac/w/${id}/marks?kind=ask`, t.asUser(), m);
    expect((await mark('secret', { mark: 'saved' })).status).toBe(200);
    expect((await mark('pinned', { mark: 'pinned' })).status).toBe(200);
    expect((await mark('later', { mark: 'snoozed', until: 'tomorrow' })).status).toBe(200);
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'ask', host: 'mac', workspace: 'w', id: 'secret', hidden: true });
    expect((await body(await t.req('GET', '/api/feed', t.asUser()))).needsYou).toBe(1);

    for (const id of ['secret', 'pinned', 'later']) expect((await t.req('PUT', `/api/posts/mac/w/${id}`, t.asToken(token), { document: DOC })).status).toBe(200);

    // The owner's read without ?hidden=1 gets 403. Only the post appears in the hidden list.
    expect((await t.req('GET', '/api/posts/mac/w/secret', t.asUser())).status).toBe(403);
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect(cards(feed)).toEqual(['post:later', 'post:pinned']);
    const hidden = await body(await t.req('GET', '/api/hidden', t.asUser()));
    expect(listed(hidden)).toEqual(['post:secret']);
    expect(hidden.hidden).toMatchObject({ count: 1, needsYou: 1 });
    // Saved, pinned, snoozed: kept, and the snoozed one stays out of needs-you (only the pinned post waits).
    const all = await body(await t.req('GET', '/api/feed?hidden=1', t.asUser()));
    const by = (id: string) => (all.items as Json[]).find((i) => i.id === id)!;
    expect(by('secret')).toMatchObject({ kind: 'post', hidden: true, savedAt: expect.any(String) });
    expect(by('pinned')).toMatchObject({ kind: 'post', pinnedAt: expect.any(String) });
    expect(by('later')).toMatchObject({ kind: 'post', snoozedUntil: expect.any(String) });
    expect(feed.needsYou).toBe(1);
    // The system copies the marks on behalf of the owner. An agent cannot remove them.
    const carried = t.folder.db.prepare(`SELECT type, actor, auth, json_extract(payload, '$.key') AS k, json_extract(payload, '$.mark') AS m FROM events WHERE actor = 'system' AND source = 'api' ORDER BY seq`).all();
    expect(carried).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'hide.set', auth: 'system', k: 'post:mac/w/secret' }),
      expect.objectContaining({ type: 'mark.set', auth: 'system', m: 'saved' }),
      expect.objectContaining({ type: 'mark.set', auth: 'system', m: 'pinned' }),
      expect.objectContaining({ type: 'mark.set', auth: 'system', m: 'snoozed' }),
    ]));
    expect(carried).toHaveLength(4);

    // After the owner unhides the post, a later update cannot restore the original mark.
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'secret', hidden: false });
    await t.req('PUT', '/api/posts/mac/w/secret', t.asToken(token), { document: DOC });
    expect((await t.req('GET', '/api/posts/mac/w/secret', t.asUser())).status).toBe(200);
  });

  it('keeps the post hidden when an agent first publishes it with --shown', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    importAsks(t, ['secret']);
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'ask', host: 'mac', workspace: 'w', id: 'secret', hidden: true });
    expect((await t.req('PUT', '/api/posts/mac/w/secret', t.asToken(token), { document: DOC, hidden: false })).status).toBe(200);
    expect((await t.req('GET', '/api/posts/mac/w/secret', t.asUser())).status).toBe(403);
  });

  it("keeps the owner's mark when an agent tries to unhide the post directly or through a later update", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    importAsks(t, ['secret']);
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'ask', host: 'mac', workspace: 'w', id: 'secret', hidden: true });
    await t.req('PUT', '/api/posts/mac/w/secret', t.asToken(token), { document: DOC });
    // The copied mark has system auth and an unknown set_by, so it counts as a mark made by the person.
    expect(t.folder.db.prepare(`SELECT hidden, set_by FROM hidden WHERE scope = 'item' AND key = 'post:mac/w/secret'`).get()).toEqual({ hidden: 1, set_by: null });
    const lift = await t.req('POST', '/api/hidden', t.asToken(token), { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'secret', hidden: false });
    expect([lift.status, (await body(lift)).error]).toEqual([403, 'only the owner can unhide post secret because they hid it']);
    const shown = await t.req('PUT', '/api/posts/mac/w/secret', t.asToken(token), { document: DOC, hidden: false });
    expect(await body(shown)).toMatchObject({ ok: true, note: 'stays hidden: only the owner can unhide post secret because they hid it' });
    expect((await t.req('GET', '/api/posts/mac/w/secret', t.asUser())).status).toBe(403);
  });
});
