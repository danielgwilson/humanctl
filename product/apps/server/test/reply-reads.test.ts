// When a token reads a post, earlier agent replies include separate Seen and read marks. Send read marks directly
// here. The person's page and tokens for other hosts never receive them.

import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const REVIEW = { title: 'The search bar sits above the keyboard', blocks: [{ type: 'review', text: 'Look at it on the phone' }] };
const FYI = { title: 'Shipped the fix', blocks: [{ type: 'text', text: 'Deployed.' }] };
const tick = () => new Promise((r) => setTimeout(r, 5));

async function setup(doc: Json) {
  const t = testApp();
  const token = await t.issue('mac');
  await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: doc });
  const agentReplies = async (): Promise<Json[]> => (await body(await t.req('GET', '/api/posts/mac/w/p1', t.asToken(token)))).replies as Json[];
  return { ...t, token, agentReplies };
}

describe('seenAt and readAt on an agent reply', () => {
  it('are null until the person acts', async () => {
    const t = await setup(FYI);
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'Pushed', name: 'Claude' });
    expect(await t.agentReplies()).toMatchObject([{ from: 'agent', seenAt: null, readAt: null }]);
  });

  it('a post read mark applies to earlier agent replies and leaves Seen null', async () => {
    const t = await setup(FYI);
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'first' });
    await tick();
    expect((await t.req('POST', '/api/posts/mac/w/p1/read', t.asUser(), { read: true, via: 'open' })).status).toBe(200);
    await tick();
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'second' });
    const [a, b] = await t.agentReplies();
    expect(a).toMatchObject({ seenAt: null, readAt: expect.any(String) });
    expect(b).toMatchObject({ seenAt: null, readAt: null });
  });

  it('a new post read mark includes a later reply, and marking unread clears it', async () => {
    const t = await setup(FYI);
    const open = () => t.req('POST', '/api/posts/mac/w/p1/read', t.asUser(), { read: true, via: 'open' });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'first' });
    await tick(); await open(); await tick();
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'second' });
    await tick(); await open();
    expect(await t.agentReplies()).toMatchObject([{ readAt: expect.any(String) }, { readAt: expect.any(String) }]);
    await t.req('POST', '/api/posts/mac/w/p1/read', t.asUser(), { read: false, via: 'toggle' });
    expect(await t.agentReplies()).toMatchObject([{ readAt: null }, { readAt: null }]);
  });

  it('seenAt is set when the person settles a waiting post, and is separate from readAt', async () => {
    const t = await setup(REVIEW);
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'Pushed' });
    await tick();
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'Looks right' });
    const replies = await t.agentReplies();
    expect(replies[0]).toMatchObject({ from: 'agent', seenAt: expect.any(String), readAt: null });
    expect(replies[1]).not.toHaveProperty('seenAt');
  });

  it('are not on the person\'s page, and a token of another host cannot read the post', async () => {
    const t = await setup(FYI);
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(t.token), { text: 'Pushed' });
    await t.req('POST', '/api/posts/mac/w/p1/read', t.asUser(), { read: true, via: 'open' });
    const mine = (await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).replies as Json[];
    expect(mine[0]).not.toHaveProperty('readAt');
    expect(mine[0]).not.toHaveProperty('seenAt');
    const other = await t.issue('vm');
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asToken(other))).status).toBe(403);
  });
});
