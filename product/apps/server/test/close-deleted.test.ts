// The legacy `ask delete` command sent ask.close with status deleted. Keep that behavior for imported asks. They
// leave the queue and remain in the feed marked Deleted.

import { commit, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('a deleted close', () => {
  it('leaves needs-you, stays in the feed, the event log and the hidden list, and a reopen asks again', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    expect((await body(await t.req('GET', '/api/feed', t.asUser()))).needsYou).toBe(1);

    const closed = await t.req('POST', '/api/posts/mac/w/p1/close', t.asToken(token), { status: 'deleted' });
    expect(closed.status).toBe(200);
    expect(await body(closed)).toMatchObject({ needsYou: false, closed: { status: 'deleted' } });
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ needsYou: false, closed: { status: 'deleted' } });
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect(feed.needsYou).toBe(0);
    expect((feed.items as Json[]).map((i) => [i.id, i.needsYou, (i.closed as Json | null)?.status])).toEqual([['p1', false, 'deleted']]);
    const ev = t.folder.db.prepare(`SELECT json_extract(payload, '$.status') AS status FROM events WHERE type = 'post.close'`).all();
    expect(ev).toEqual([{ status: 'deleted' }]);

    // The owner can still hide the item and find it in the hidden list.
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'p1', hidden: true });
    expect((((await body(await t.req('GET', '/api/hidden', t.asUser()))).list as Json).items as Json[]).map((i) => i.id)).toEqual(['p1']);
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'item', type: 'post', host: 'mac', workspace: 'w', id: 'p1', hidden: false });

    // Reopening clears the deletion status like any other closure.
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC, reopen: true });
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ needsYou: true, closed: null });
  });

  it('closes an imported ask as deleted through ?kind=ask', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    commit(t.folder.db, [{
      type: 'ask.put', ownerId: t.owner.userId, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const,
      origin: { host: 'mac', workspace: 'w', harness: 'claude-code' },
      payload: { item: { type: 'ask', host: 'mac', workspace: 'w', id: 'hold' }, title: 'Hold the newsletter?', status: 'open', createdAt: '2026-11-28T19:00:00.000Z', options: [{ id: 'hold', label: 'Hold' }, { id: 'send', label: 'Send now' }] } as J,
    }]);
    const r = await t.req('POST', '/api/posts/mac/w/hold/close?kind=ask', t.asToken(token), { status: 'deleted' });
    expect(r.status).toBe(200);
    expect(await body(r)).toMatchObject({ needsYou: false, closed: { status: 'deleted' } });
    expect(await body(await t.req('GET', '/api/posts/mac/w/hold?kind=ask', t.asUser()))).toMatchObject({ closed: { status: 'deleted' } });
  });

  it('rejects an unsupported close status', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    expect((await t.req('POST', '/api/posts/mac/w/p1/close', t.asToken(token), { status: 'gone' })).status).toBe(400);
  });
});
