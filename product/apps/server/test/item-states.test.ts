// Archive, Not interested and Read belong to the person. Agents cannot read these marks. Each change records an item
// and time, and replaying events restores the same state.

import { reproject, Statements } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const FYI = { title: 'Shipped the fix', blocks: [{ type: 'text', text: 'Deployed.' }] };

async function setup() {
  const t = testApp();
  const token = await t.issue('mac');
  const put = async (id: string, doc: Json = FYI) => { const r = await t.req('PUT', `/api/posts/mac/w/${id}`, t.asToken(token), { document: doc }); expect(r.status, await r.text()).toBe(200); };
  const act = (id: string, what: 'archive' | 'not-interested' | 'read', b: Json, h: Record<string, string> = t.asUser()) => t.req('POST', `/api/posts/mac/w/${id}/${what}`, h, b);
  const feed = async (q = ''): Promise<{ items: Json[]; needsYou: number }> => (await body(await t.req('GET', `/api/feed${q}`, t.asUser()))) as { items: Json[]; needsYou: number };
  const ids = async (q = ''): Promise<string[]> => (await feed(q)).items.map((i) => String(i.id));
  return { ...t, token, put, act, feed, ids };
}

describe('archive, not interested and read', () => {
  it('is the person\'s only: a token gets 403, and its own reads carry no state and are not filtered', async () => {
    const t = await setup();
    await t.put('p1');
    for (const [what, b] of [['archive', { on: true }], ['not-interested', { on: true }], ['read', { read: true, via: 'toggle' }]] as const) {
      expect((await t.act('p1', what, b, t.asToken(t.token))).status, what).toBe(403);
    }
    expect((await t.act('p1', 'archive', { on: true })).status).toBe(200);
    const agentFeed = (await body(await t.req('GET', '/api/feed', t.asToken(t.token)))).items as Json[];
    expect(agentFeed.map((i) => i.id)).toEqual(['p1']);
    for (const k of ['archivedAt', 'notInterestedAt', 'readAt', 'unread']) expect(agentFeed[0]).not.toHaveProperty(k);
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asToken(t.token)))).not.toHaveProperty('archivedAt');
  });

  it('archives off the feed, lists it under ?archived=1, and unarchives; Needs you is unchanged', async () => {
    const t = await setup();
    await t.put('p1'); await t.put('p2');
    const before = (await t.feed()).needsYou;
    const a = await body(await t.act('p1', 'archive', { on: true }));
    expect(a).toMatchObject({ ok: true, state: { archivedAt: expect.any(String), notInterestedAt: null } });
    expect(await t.ids()).toEqual(['p2']);
    expect(await t.ids('?archived=1')).toEqual(['p1']);
    expect((await t.feed()).needsYou).toBe(before);
    // Archiving never deletes or answers: the post reads as before, with its state.
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ id: 'p1', archivedAt: expect.any(String) });
    await t.act('p1', 'archive', { on: false });
    expect(await t.ids()).toEqual(['p2', 'p1']);
    expect(await t.ids('?archived=1')).toEqual([]);
  });

  it('keeps an archived item in the feed and Needs you while it still needs a response', async () => {
    const t = await setup();
    await t.put('q1', DOC);
    const before = await t.feed();
    expect(before.needsYou).toBe(1);
    await t.act('q1', 'archive', { on: true });
    const after = await t.feed();
    expect(after.needsYou).toBe(1);
    expect(after.items.find((i) => i.id === 'q1')).toMatchObject({ needsYou: true, archivedAt: expect.any(String) });
    expect(await t.ids('?archived=1')).toEqual(['q1']);
  });

  it('Not interested archives too; its Undo puts back the state from before; Unarchive clears it', async () => {
    const t = await setup();
    await t.put('p1'); await t.put('p2');
    expect((await body(await t.act('p1', 'not-interested', { on: true }))).state).toMatchObject({ archivedAt: expect.any(String), notInterestedAt: expect.any(String) });
    expect(await t.ids()).toEqual(['p2']);
    expect((await body(await t.act('p1', 'not-interested', { on: false }))).state).toMatchObject({ archivedAt: null, notInterestedAt: null });
    expect(await t.ids()).toEqual(['p2', 'p1']);
    // Archived first: Undo of Not interested leaves it archived.
    await t.act('p2', 'archive', { on: true });
    await t.act('p2', 'not-interested', { on: true });
    expect((await body(await t.act('p2', 'not-interested', { on: false }))).state).toMatchObject({ archivedAt: expect.any(String), notInterestedAt: null });
    // Unarchive clears Not interested: back in the feed.
    await t.act('p1', 'not-interested', { on: true });
    expect((await body(await t.act('p1', 'archive', { on: false }))).state).toMatchObject({ archivedAt: null, notInterestedAt: null });
  });

  it('reads: items from before read state count as read; a new one is unread until opened; the dot stays on what waits', async () => {
    const t = await setup();
    // A new data folder sets read_since when it is made (schema.sql), not blank: install leaves it alone.
    expect(String((t.folder.db.prepare("SELECT value FROM settings WHERE key = 'read_since'").get() as { value: string }).value)).toMatch(/^\d{4}-\d\d-\d\dT/);
    await t.put('old');
    // As if read state began after this post (the migration's time on a data folder that had posts).
    new Statements(t.folder.db).run("UPDATE settings SET value = ? WHERE key = 'read_since'", new Date(Date.now() + 1000).toISOString());
    await new Promise((r) => { setTimeout(r, 1100); });
    await t.put('new'); await t.put('ask', DOC);
    const state = async (id: string): Promise<Json> => (await t.feed()).items.find((i) => i.id === id)!;
    expect(await state('old')).toMatchObject({ unread: false, readAt: null });
    expect(await state('new')).toMatchObject({ unread: true, readAt: null });
    expect((await body(await t.act('new', 'read', { read: true, via: 'open' }))).state).toMatchObject({ unread: false, readAt: expect.any(String) });
    expect((await body(await t.act('new', 'read', { read: false, via: 'toggle' }))).state).toMatchObject({ unread: true, readAt: null });
    expect((await body(await t.act('old', 'read', { read: false, via: 'toggle' }))).state).toMatchObject({ unread: true });
    // Read does not clear the dot on something that waits, and does not ack it (Seen stays for the agent's side).
    expect((await body(await t.act('ask', 'read', { read: true, via: 'open' }))).state).toMatchObject({ unread: true, readAt: expect.any(String) });
    expect(await state('ask')).toMatchObject({ needsYou: true, seenAt: null });
  });

  it('logs each change with the item and the time, keeps them from agents, and a rebuild gives the same state', async () => {
    const t = await setup();
    await t.put('p1'); await t.put('p2');
    await t.act('p1', 'archive', { on: true });
    await t.act('p2', 'not-interested', { on: true });
    await t.act('p2', 'read', { read: true, via: 'open' });
    const log = t.folder.db.prepare("SELECT type, actor, json_extract(payload, '$.item.id') AS id, json_extract(payload, '$.via') AS via, created_at FROM events WHERE type IN ('archive.set', 'not_interested.set', 'read.set') ORDER BY seq").all() as Json[];
    expect(log.map((e) => [e.type, e.id, e.via ?? null])).toEqual([['archive.set', 'p1', null], ['not_interested.set', 'p2', null], ['read.set', 'p2', 'open']]);
    expect(log.every((e) => e.actor === `user:${t.owner.userId}` && typeof e.created_at === 'string')).toBe(true);
    // The agent's inbox and changes hear none of it.
    const inbox = (await body(await t.req('GET', '/api/inbox', t.asToken(t.token)))).items as Json[];
    expect(inbox.filter((c) => ['archive.set', 'not_interested.set', 'read.set'].includes(String(c.kind)))).toEqual([]);
    const rows = (): unknown => t.folder.db.prepare('SELECT * FROM item_states ORDER BY item_key').all();
    const before = rows();
    expect(before).toHaveLength(2);
    reproject(t.folder.db);
    expect(rows()).toEqual(before);
  });

  it('acts on a hidden item only with ?hidden=1, as marks do', async () => {
    const t = await setup();
    await t.put('p1');
    expect((await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'p1', hidden: true })).status).toBe(200);
    expect((await t.act('p1', 'archive', { on: true })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/mac/w/p1/archive?hidden=1', t.asUser(), { on: true })).status).toBe(200);
  });
});
