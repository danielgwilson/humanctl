// Show imported asks in the feed as posts with answer buttons. A person can answer an open ask once. Waiters receive
// the answer and closed asks reject new answers.

import { readSse } from '@humanctl/api';
import { commit, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

function asks(t: ReturnType<typeof testApp>): void {
  const ev = (type: string, payload: J) => ({ type, ownerId: t.owner.userId, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const, origin: { host: 'mac', workspace: 'w', harness: 'claude-code', repo: 'kiln', agent: 'Claude Code' }, payload });
  const item = (id: string): J => ({ type: 'ask', host: 'mac', workspace: 'w', id });
  commit(t.folder.db, [
    ev('ask.put', {
      item: item('deposit'), title: 'Which deposit for wheel classes?', prompt: 'No-shows cost two seats last month.', status: 'open', recommendedBy: 'agent',
      reason: 'it covers the clay', unblocks: 'the booking flow', createdAt: '2026-11-29T22:10:00.000Z',
      options: [{ id: 'none', label: 'No deposit', description: 'As today' }, { id: 'small', label: '$25 deposit', description: 'Taken off the class price', recommended: true }],
    }),
    ev('ask.put', { item: item('hold'), title: 'Hold the newsletter until Monday?', status: 'open', createdAt: '2026-11-28T19:00:00.000Z', options: [{ id: 'hold', label: 'Hold' }, { id: 'send', label: 'Send now' }] }),
    ev('ask.close', { item: item('hold'), status: 'withdrawn', proceededWith: 'hold', note: 'sent Monday' }),
  ]);
}

describe('imported asks', () => {
  it('rejects a late answer after a post replaces the imported ask at that address', async () => {
    const t = testApp();
    asks(t);
    const url = '/api/posts/mac/w/deposit';
    const read = async () => body(await t.req('GET', url + '?kind=ask', t.asUser()));
    const before = await read();
    const token = await t.issue('mac');
    expect((await t.req('PUT', url, t.asToken(token), { document: DOC })).status).toBe(200);
    const headers = t.asUser({ 'x-humanctl-question': String(before.questionVersion) });
    expect((await t.req('POST', url + '/answer?kind=ask', headers, { choiceId: 'small' })).status).toBe(409);
    expect((await read()).answer).toBeNull();
  });

  it('show on the feed among posts, newest first, with their answers and how they closed', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    asks(t);
    const feed = (await body(await t.req('GET', '/api/feed', t.asUser()))).items as Json[];
    expect(feed.map((i) => `${String(i.kind)}:${String(i.id)}`)).toEqual(['post:p1', 'ask:deposit', 'ask:hold']);
    expect(feed[1]).toMatchObject({
      key: 'ask:mac/w/deposit', title: 'Which deposit for wheel classes?', summary: 'No-shows cost two seats last month.', needsYou: true, answer: null, closed: null,
      origin: { project: 'kiln' },
      blocks: [{ type: 'choices', recommended: 'small', why: 'it covers the clay', options: [{ id: 'none', label: 'No deposit', description: 'As today' }, { id: 'small' }] }],
    });
    expect(feed[2]).toMatchObject({ needsYou: false, closed: { status: 'withdrawn', proceededWith: 'hold', note: 'sent Monday' } });
    const one = await body(await t.req('GET', '/api/posts/mac/w/deposit?kind=ask', t.asUser()));
    expect(one).toMatchObject({ kind: 'ask', id: 'deposit' });
    expect((await t.req('GET', '/api/posts/mac/w/deposit', t.asUser())).status).toBe(404);
  });

  it('answers an open ask once, refuses a closed one, and a wait hears the answer', async () => {
    const t = testApp();
    asks(t);
    const token = await t.issue('mac', ['answers.read']);
    const wait = await t.app.request('/api/posts/mac/w/deposit/answer/stream?kind=ask', { headers: t.asToken(token) });
    expect(wait.status).toBe(200);
    const events = readSse(wait.body!);
    expect((await events.next()).value).toMatchObject({ event: 'ready' });
    expect((await t.req('POST', '/api/posts/mac/w/deposit/answer?kind=ask', t.asUser(), { choiceId: 'large' })).status).toBe(400);
    const a = await t.req('POST', '/api/posts/mac/w/deposit/answer?kind=ask', t.asUser(), { choiceId: 'small', note: 'off the class price' });
    expect(a.status).toBe(200);
    expect(await body(a)).toMatchObject({ answer: { choiceId: 'small', note: 'off the class price', via: 'page', outcome: 'held' } });
    expect((await events.next()).value).toMatchObject({ event: 'answer' });
    const again = await t.req('POST', '/api/posts/mac/w/deposit/answer?kind=ask', t.asUser(), { choiceId: 'none' });
    expect(again.status).toBe(409);
    const after = await body(await t.req('GET', '/api/posts/mac/w/deposit?kind=ask', t.asUser()));
    // Only details contains unblocks. Once the ask is settled, the page displays that field as a fact row.
    expect(after).toMatchObject({ needsYou: false, answer: { choiceId: 'small' }, blocks: [{ type: 'choices' }], details: { unblocks: 'the booking flow' } });
    const closed = await t.req('POST', '/api/posts/mac/w/hold/answer?kind=ask', t.asUser(), { choiceId: 'send' });
    expect(closed.status).toBe(409);
    expect(await body(closed)).toMatchObject({ error: /closed/ });
    expect((await t.req('POST', '/api/posts/mac/w/deposit/seen?kind=ask', t.asUser(), { on: true })).status).toBe(400);
    const reply = await t.req('POST', '/api/posts/mac/w/deposit/replies?kind=ask', t.asUser(), { text: 'thanks' });
    expect(reply.status).toBe(200);
    expect(t.folder.db.prepare(`SELECT item_key FROM replies`).all().map((r) => r.item_key)).toEqual(['ask:mac/w/deposit']);
  });

  it("reports block for --escalation block and defaults to ask", async () => {
    const t = testApp();
    const ev = (id: string, extra: J) => ({ type: 'ask.put', ownerId: t.owner.userId, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const,
      origin: { host: 'mac', workspace: 'w', harness: 'claude-code' },
      payload: { item: { type: 'ask', host: 'mac', workspace: 'w', id }, title: id, status: 'blocked', createdAt: '2026-11-28T19:00:00.000Z', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], ...extra } as J });
    commit(t.folder.db, [ev('esc', { escalation: 'block' }), ev('plain', {})]);
    const get = async (id: string) => body(await t.req('GET', `/api/posts/mac/w/${id}?kind=ask`, t.asUser()));
    expect(await get('esc')).toMatchObject({ details: { escalation: 'block' } });
    expect(await get('plain')).toMatchObject({ details: { escalation: 'ask' } });
  });
});
