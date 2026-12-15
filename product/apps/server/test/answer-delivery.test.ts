import { INBOX_MAX, readSse, type InboxResponse } from '@humanctl/api';
import { commit, type NewEvent } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

const path = '/api/posts/mac/w/p1';

describe('answer delivery', () => {
  it('keeps each accepted answer across a reopen and leaves rejected attempts in the log', async () => {
    const t = testApp();
    const headers = t.asToken(await t.issue('mac'));
    const other = t.asToken(await t.issue('vm'));
    const put = (reopen: boolean) => t.req('PUT', path, headers, { document: DOC, reopen });
    const answer = (body: object) => t.req('POST', `${path}/answer`, t.asUser(), body);
    await put(false);
    expect((await answer({ choiceId: 'yes', note: 'ship' })).status).toBe(200);
    expect((await answer({ choiceId: 'no' })).status).toBe(409);
    await put(true);
    expect((await answer({ note: 'try again' })).status).toBe(200);
    expect((await answer({ note: 'try again' })).status).toBe(409);

    const rows = t.folder.db.prepare(`SELECT e.id, a.outcome FROM events e JOIN answers a ON a.answer_id = e.id
      WHERE e.type = 'post.answer' ORDER BY e.seq`).all();
    expect(rows.map((r) => r.outcome)).toEqual(['cleared', 'conflict', 'held', 'conflict']);
    const inbox = await (await t.req('GET', '/api/inbox', headers)).json() as InboxResponse;
    expect(inbox.items.map((c) => [c.id, c.choice, c.text])).toEqual([
      [rows[0]!.id, 'yes', 'ship'], [rows[2]!.id, undefined, 'try again'],
    ]);
    expect(await (await t.req('GET', '/api/inbox?host=mac', other)).json()).toMatchObject({ items: [] });
  });

  it('skips a conflict on the live stream and when resuming after the accepted answer', async () => {
    const t = testApp();
    const headers = t.asToken(await t.issue('mac', ['post', 'feed.read', 'answers.read']));
    await t.req('PUT', path, headers, { document: DOC });
    const ac = new AbortController();
    try {
      const live = readSse((await t.app.request('/api/stream', { headers, signal: ac.signal })).body!);
      expect((await live.next()).value).toMatchObject({ event: 'hello' });
      await t.req('POST', `${path}/answer`, t.asUser(), { choiceId: 'yes' });
      const accepted = (await live.next()).value!;
      expect(JSON.parse(accepted.data)).toMatchObject({ kind: 'post.answer', choice: 'yes' });
      expect((await t.req('POST', `${path}/answer`, t.asUser(), { choiceId: 'no' })).status).toBe(409);
      await t.req('POST', `${path}/replies`, t.asUser(), { text: 'next' });
      const replay = readSse((await t.app.request('/api/stream', { headers: { ...headers, 'last-event-id': accepted.id! }, signal: ac.signal })).body!);
      expect(JSON.parse((await replay.next()).value!.data)).toMatchObject({ resumed: true });
      for (const stream of [live, replay]) {
        expect(JSON.parse((await stream.next()).value!.data)).toMatchObject({ kind: 'reply.add', text: 'next' });
      }
    } finally { ac.abort(); }
  });

  it('filters imported ask conflicts before applying inbox and replay limits', async () => {
    const t = testApp();
    const headers = t.asToken(await t.issue('mac', ['feed.read', 'answers.read']));
    const item = { type: 'ask', host: 'mac', workspace: 'w', id: 'p1' };
    const ownerId = t.owner.userId;
    const answer = (note: string): NewEvent => ({
      type: 'ask.answer', ownerId, actor: `user:${ownerId}`, auth: 'legacy', source: 'import:test', payload: { item, voterId: t.owner.voterId, note },
    });
    const { events } = commit(t.folder.db, [
      answer('before the ask existed'),
      { type: 'ask.put', ownerId, actor: 'system', auth: 'system', source: 'import:test', payload: { item, title: 'Ship?', status: 'open' } },
      answer('ready'), ...Array.from({ length: INBOX_MAX }, () => answer('late')),
    ]);
    const expected = { kind: 'ask.answer', id: events[2]!.id, text: 'ready' };
    const inbox = await (await t.req('GET', '/api/inbox', headers)).json() as InboxResponse;
    expect(inbox.truncated).toBe(false);
    expect(inbox.items).toMatchObject([expected]);
    const ac = new AbortController();
    try {
      const replay = readSse((await t.app.request(`/api/stream?since=${events[1]!.seq}`, { headers, signal: ac.signal })).body!);
      expect(JSON.parse((await replay.next()).value!.data)).toMatchObject({ resumed: true });
      expect(JSON.parse((await replay.next()).value!.data)).toMatchObject(expected);
    } finally { ac.abort(); }
  });
});
