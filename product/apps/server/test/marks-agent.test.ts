// Agent tokens can save, pin and snooze items only on their own host.

import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('marks from an agent', () => {
  it('marks its own host\'s post, not another host\'s', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const vm = await t.issue('vm');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const pin = await t.req('POST', '/api/posts/mac/w/p1/marks', t.asToken(token), { mark: 'pinned' });
    expect(pin.status).toBe(200);
    expect(await body(pin)).toMatchObject({ ok: true, marks: { pinnedAt: expect.any(String) } });
    const snooze = await body(await t.req('POST', '/api/posts/mac/w/p1/marks', t.asToken(token), { mark: 'snoozed', until: '2h' }));
    expect((snooze.marks as Json).snoozedUntil).toEqual(expect.any(String));
    expect((await t.req('POST', '/api/posts/mac/w/p1/marks', t.asToken(vm), { mark: 'saved' })).status).toBe(403);
    expect((await t.req('POST', '/api/posts/mac/w/p1/marks', t.asToken(await t.issue('mac', ['answers.read'])), { mark: 'saved' })).status).toBe(403);
    expect(t.folder.db.prepare(`SELECT source FROM events WHERE type = 'mark.set' ORDER BY seq`).all()).toEqual([{ source: 'api' }, { source: 'api' }]);
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ pinnedAt: expect.any(String), snoozedUntil: expect.any(String) });
  });
});
