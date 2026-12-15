// Exercise reactions and marks as a person and verify the fields the page uses for Details, reactions and actions.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { parseUntil } from '../src/routes/marks.ts';
import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('reactions', () => {
  it('sets and takes back a reaction as the person, counted with mine, and shows it on the post', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC, origin: { harness: 'claude', repo: 'kiln', session: 's1', cwd: '/home/dev/code/kiln' } });
    const on = await t.req('POST', '/api/posts/mac/w/p1/reactions', t.asUser(), { emoji: '❤️' });
    expect(on.status).toBe(200);
    expect(await body(on)).toEqual({ ok: true, reactions: [{ emoji: '❤️', count: 1, mine: true }] });
    const post = await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()));
    expect(post).toMatchObject({ reactions: [{ emoji: '❤️', count: 1, mine: true }], snoozedUntil: null, supersededAt: null, details: null, origin: { repo: 'kiln', cwd: '/home/dev/code/kiln' } });
    const off = await body(await t.req('POST', '/api/posts/mac/w/p1/reactions', t.asUser(), { emoji: '❤️', on: false }));
    expect(off).toEqual({ ok: true, reactions: [] });
  });

  it('refuses an agent token and a missing item', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    expect((await t.req('POST', '/api/posts/mac/w/p1/reactions', t.asToken(token), { emoji: '👍' })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/mac/w/none/reactions', t.asUser(), { emoji: '👍' })).status).toBe(404);
    expect((await t.req('POST', '/api/posts/mac/w/p1/reactions', t.asUser(), { emoji: '' })).status).toBe(400);
  });
});

describe('a hidden post', () => {
  it('requires ?hidden=1 for reactions and marks on a hidden item, as for voice replies', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'item', key: 'post:mac/w/p1', hidden: true } }]);
    const react = await t.req('POST', '/api/posts/mac/w/p1/reactions', t.asUser(), { emoji: '👍' });
    expect(react.status).toBe(403);
    expect(await body(react)).toMatchObject({ hidden: true });
    expect((await t.req('POST', '/api/posts/mac/w/p1/marks', t.asUser(), { mark: 'saved', on: true })).status).toBe(403);
    expect(await body(await t.req('POST', '/api/posts/mac/w/p1/reactions?hidden=1', t.asUser(), { emoji: '👍' }))).toEqual({ ok: true, reactions: [{ emoji: '👍', count: 1, mine: true }] });
    expect(await body(await t.req('POST', '/api/posts/mac/w/p1/marks?hidden=1', t.asUser(), { mark: 'saved', on: true }))).toMatchObject({ ok: true, marks: { savedAt: expect.any(String) } });
    // An agent token's ?hidden=1 is ignored; it may not react in any case.
    expect((await t.req('POST', '/api/posts/mac/w/p1/reactions?hidden=1', t.asToken(token), { emoji: '👍' })).status).toBe(403);
  });
});

describe('marks', () => {
  it('saves, pins and snoozes an item, and undoes each, as the feed then shows', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const marks = '/api/posts/mac/w/p1/marks';
    const saved = await body(await t.req('POST', marks, t.asUser(), { mark: 'saved' }));
    expect(saved).toMatchObject({ ok: true, marks: { pinnedAt: null, snoozedUntil: null } });
    expect(typeof (saved.marks as Json).savedAt).toBe('string');
    await t.req('POST', marks, t.asUser(), { mark: 'pinned' });
    const snooze = await body(await t.req('POST', marks, t.asUser(), { mark: 'snoozed', until: '2h' }));
    expect(Date.parse(String((snooze.marks as Json).snoozedUntil)) - Date.now()).toBeGreaterThan(7_100_000);
    const post = await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()));
    expect(post.savedAt).toEqual(expect.any(String));
    expect(post.pinnedAt).toEqual(expect.any(String));
    expect(post.snoozedUntil).toEqual(expect.any(String));
    // A snoozed post does not count toward Needs you.
    expect((await body(await t.req('GET', '/api/feed', t.asUser()))).needsYou).toBe(0);
    for (const mark of ['saved', 'pinned', 'snoozed']) await t.req('POST', marks, t.asUser(), { mark, on: false });
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ savedAt: null, pinnedAt: null, snoozedUntil: null });
  });

  it('refuses a snooze with no usable time, another host\'s token and a missing item', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const marks = '/api/posts/mac/w/p1/marks';
    expect((await t.req('POST', marks, t.asUser(), { mark: 'snoozed', until: 'yesterday' })).status).toBe(400);
    expect((await t.req('POST', marks, t.asUser(), { mark: 'snoozed' })).status).toBe(400);
    // An agent marks its own host's items (test/marks-agent.test.ts); another host's token is refused.
    expect((await t.req('POST', marks, t.asToken(await t.issue('vm')), { mark: 'saved' })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/mac/w/none/marks', t.asUser(), { mark: 'saved' })).status).toBe(404);
    // The legacy route responds with the CLI upgrade message.
    expect((await t.req('POST', '/api/marks', t.asUser(), { type: 'post', host: 'mac', workspace: 'w', id: 'p1', mark: 'saved' })).status).toBe(426);
  });

  it("parses the supported snooze times", () => {
    const now = Date.UTC(2026, 11, 2, 12);
    expect(parseUntil('2h', now)).toBe(new Date(now + 7_200_000).toISOString());
    expect(parseUntil('30 min', now)).toBe(new Date(now + 1_800_000).toISOString());
    expect(parseUntil('2026-12-03T09:00:00Z', now)).toBe('2026-12-03T09:00:00.000Z');
    expect(parseUntil('2025-01-01T00:00:00Z', now)).toBeNull();
    expect(parseUntil('400d', now)).toBeNull();
    expect(parseUntil('', now)).toBeNull();
    expect(parseUntil('tomorrow', now)).not.toBeNull();
  });
});
