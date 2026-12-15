// Reopening a post clears the current answer and closure so the question needs another response. The event log keeps
// the old answer. A normal update preserves the answer.

import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;

describe('post reopen', () => {
  it('clears the held answer and the close on reopen; a plain re-put keeps the answer', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const put = (extra: Json = {}) => t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC, ...extra });
    const view = async (): Promise<Json> => (await (await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).json()) as Json;
    expect((await put()).status).toBe(200);
    expect((await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'yes' })).status).toBe(200);
    expect(await view()).toMatchObject({ answer: { choiceId: 'yes' }, needsYou: false });
    // A plain re-put, as posts update or a retry: the answer stands.
    expect((await put()).status).toBe(200);
    expect(await view()).toMatchObject({ answer: { choiceId: 'yes' } });
    // Creating the ask again clears the answer and returns the post to Needs you.
    const r = await put({ reopen: true });
    const body = await r.json();
    expect(body, JSON.stringify(body)).toMatchObject({ needsYou: true });
    expect(await view()).toMatchObject({ answer: null, needsYou: true, closed: null });
    expect(t.folder.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type = 'post.answer'`).get()).toEqual({ n: 1 });
    // The owner's new answer becomes the current one.
    expect((await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'no' })).status).toBe(200);
    expect(await view()).toMatchObject({ answer: { choiceId: 'no' } });
    // A close goes on reopen too.
    expect((await t.req('POST', '/api/posts/mac/w/p1/close', t.asToken(token), { status: 'withdrawn' })).status).toBe(200);
    expect(await view()).toMatchObject({ closed: { status: 'withdrawn' } });
    await put({ reopen: true });
    expect(await view()).toMatchObject({ closed: null, answer: null, needsYou: true });
  });
});
