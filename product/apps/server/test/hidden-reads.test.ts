// A person needs ?hidden=1 for a hidden board's votes or a hidden post's waits. Tokens can read their own host's
// hidden items directly.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, ONE_CARD_BOARD, testApp } from './helpers.ts';

type T = ReturnType<typeof testApp>;
const hide = (t: T, scope: string, key: string) => commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope, key, hidden: true } }]);

/** Opens a read and closes it at once; a stream's 200 is enough. */
async function statusOf(t: T, path: string, headers: Record<string, string>): Promise<number> {
  const r = await t.app.request(path, { headers });
  await r.body?.cancel();
  return r.status;
}

describe('hidden boards and posts on the read routes', () => {
  it('refuses a hidden board\'s votes and vote stream to a person without ?hidden=1', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    hide(t, 'board', 'b1');
    const votes = await t.req('GET', '/api/boards/b1/votes', t.asUser());
    expect(votes.status).toBe(403);
    expect(await votes.json()).toMatchObject({ hidden: true });
    expect(await statusOf(t, '/api/boards/b1/votes/stream?card=c1', t.asUser())).toBe(403);
    expect(await statusOf(t, '/api/boards/b1/votes?hidden=1', t.asUser())).toBe(200);
    expect(await statusOf(t, '/api/boards/b1/votes/stream?card=c1&hidden=1', t.asUser())).toBe(200);
    // The agent that published the board can still read its votes.
    expect(await statusOf(t, '/api/boards/b1/votes', t.asToken(token))).toBe(200);
    expect(await statusOf(t, '/api/boards/b1/votes/stream?card=c1', t.asToken(token))).toBe(200);
  });

  it('exports a hidden board to its host\'s token and to a person with ?hidden=1', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    hide(t, 'board', 'b1');
    expect(await statusOf(t, '/api/boards/b1/export', t.asUser())).toBe(403);
    expect(await statusOf(t, '/api/boards/b1/export?hidden=1', t.asUser())).toBe(200);
    const own = await t.req('GET', '/api/boards/b1/export', t.asToken(token));
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ voters: ['robin'] });
    expect(await statusOf(t, '/api/boards/b1/export', t.asToken(await t.issue('vm')))).toBe(403);
  });

  it('refuses a hidden post\'s answer and reply waits to a person without ?hidden=1', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'private words' });
    hide(t, 'item', 'post:mac/w/p1');
    for (const p of ['/api/posts/mac/w/p1/answer/stream', '/api/posts/mac/w/p1/replies/stream']) {
      expect(await statusOf(t, p, t.asUser()), p).toBe(403);
      expect(await statusOf(t, `${p}?hidden=1`, t.asUser()), p).toBe(200);
      expect(await statusOf(t, p, t.asToken(token)), p).toBe(200);
    }
  });
});
