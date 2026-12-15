// Retrying the current answer with its Idempotency-Key returns 200 without another write. A different or missing key
// returns 409.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const URL = '/api/posts/mac/w/p1/answer';

async function setup() {
  const t = testApp();
  const token = await t.issue('mac');
  await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
  const send = (b: Json, key?: string, kind = 'post') => t.req('POST', `${URL}?kind=${kind}`, t.asUser(key ? { 'idempotency-key': key } : {}), b);
  const answerEvents = (): number => Number(t.folder.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type = 'post.answer'`).get()!.n);
  return { t, token, send, answerEvents };
}

describe('answer idempotency', () => {
  it('the same key twice answers 200 both times and writes one event', async () => {
    const { send, answerEvents } = await setup();
    const a = await send({ choiceId: 'yes' }, 'k1');
    const b = await send({ choiceId: 'yes' }, 'k1');
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await body(b)).answer).toEqual((await body(a)).answer);
    expect(answerEvents()).toBe(1);
  });

  it('the same key with another body returns the first answer', async () => {
    const { send, answerEvents } = await setup();
    await send({ choiceId: 'yes' }, 'k1');
    const b = await send({ choiceId: 'no' }, 'k1');
    expect(b.status).toBe(200);
    expect(await body(b)).toMatchObject({ ok: true, answer: { choiceId: 'yes' } });
    expect(answerEvents()).toBe(1);
  });

  it('a different key, or none, is a conflict with the held answer', async () => {
    const { send, answerEvents } = await setup();
    await send({ choiceId: 'yes' }, 'k1');
    for (const key of ['k2', undefined]) {
      const r = await send({ choiceId: 'no' }, key);
      expect(r.status).toBe(409);
      expect(await body(r)).toMatchObject({ answer: { choiceId: 'yes' } });
    }
    expect(answerEvents()).toBe(3);
  });

  it('a retry of a conflicting send stays a conflict', async () => {
    const { send } = await setup();
    await send({ choiceId: 'yes' }, 'k1');
    expect((await send({ choiceId: 'no' }, 'k2')).status).toBe(409);
    expect((await send({ choiceId: 'no' }, 'k2')).status).toBe(409);
  });

  it('without a key a repeat is a 409 as before', async () => {
    const { send } = await setup();
    expect((await send({ choiceId: 'yes' })).status).toBe(200);
    expect((await send({ choiceId: 'yes' })).status).toBe(409);
  });

  it('the same key returns the held answer after the post is closed or hidden', async () => {
    const { t, token, send } = await setup();
    await send({ choiceId: 'yes' }, 'k1');
    await t.req('POST', '/api/posts/mac/w/p1/close', t.asToken(token), { note: 'done' });
    expect((await send({ choiceId: 'yes' }, 'k1')).status).toBe(200);
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'item', key: 'post:mac/w/p1', hidden: true } }]);
    expect((await send({ choiceId: 'yes' }, 'k1')).status).toBe(200);
    expect((await send({ choiceId: 'yes' }, 'k9')).status).toBe(403);
  });
});
