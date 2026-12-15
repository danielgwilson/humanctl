// After posting, an agent can reply, withdraw a question, wait for a person's reply, read the inbox and follow
// changes with replay after reconnect. It can also export a board for read_votes.py.

import { readSse, talkTrack, type Change } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { commit } from '@humanctl/db';

import { DOC, ONE_CARD_BOARD, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const REVIEW = { title: 'The search bar sits above the keyboard', blocks: [{ type: 'review', text: 'Look at it on the phone' }] };

describe('replies and closes', () => {
  it('an agent replies as the agent on its own host; the person\'s reply settles a waiting post', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: REVIEW });
    const r = await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(token), { text: 'Pushed the fix', name: 'Claude' });
    expect(await body(r)).toMatchObject({ reply: { from: 'agent', name: 'Claude', text: 'Pushed the fix' } });
    expect((await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).needsYou).toBe(true);
    const other = await t.issue('vm');
    expect((await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(other), { text: 'x' })).status).toBe(403);
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'Looks right' });
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ needsYou: false, replies: [{ from: 'agent' }, { from: 'human', text: 'Looks right' }] });
  });

  it('a person\'s reply does not settle a post that asks a question or offers choices', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/q1', t.asToken(token), { document: DOC });
    await t.req('PUT', '/api/posts/mac/w/q2', t.asToken(token), { document: { title: 'Which layout for the bar?', blocks: [{ type: 'question', text: 'Top or bottom?' }] } });
    for (const id of ['q1', 'q2']) {
      await t.req('POST', `/api/posts/mac/w/${id}/replies`, t.asUser(), { text: 'thinking about it' });
      expect(await body(await t.req('GET', `/api/posts/mac/w/${id}`, t.asUser())), id).toMatchObject({ needsYou: true, seenAt: null, answer: null });
    }
  });

  it('accepts an answer only on a post with a question or choices', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/r1', t.asToken(token), { document: REVIEW });
    const note = await t.req('POST', '/api/posts/mac/w/r1/answer', t.asUser(), { note: 'looks good' });
    expect(note.status).toBe(400);
    expect((await body(note)).error).toBe('this post asks no question; reply in its thread or mark it seen');
    // Nothing was held and it still waits on the person.
    expect(await body(await t.req('GET', '/api/posts/mac/w/r1', t.asUser()))).toMatchObject({ answer: null, needsYou: true, seenAt: null });
    await t.req('PUT', '/api/posts/mac/w/q1', t.asToken(token), { document: { title: 'Top or bottom for the bar?', blocks: [{ type: 'question', text: 'Where?' }] } });
    expect((await t.req('POST', '/api/posts/mac/w/q1/answer', t.asUser(), { note: 'top' })).status).toBe(200);
  });

  it('a closed question leaves needs-you, refuses an answer, and ends a wait', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const ac = new AbortController();
    const res = await t.app.request('/api/posts/mac/w/p1/answer/stream', { headers: t.asToken(token), signal: ac.signal });
    const events = readSse(res.body!);
    expect((await events.next()).value).toMatchObject({ event: 'ready' });
    expect((await t.req('POST', '/api/posts/mac/w/p1/close', t.asUser(), {})).status).toBe(403);
    const closed = await body(await t.req('POST', '/api/posts/mac/w/p1/close', t.asToken(token), { proceededWith: 'yes', note: 'merged it myself' }));
    expect(closed).toMatchObject({ needsYou: false, closed: { status: 'withdrawn', proceededWith: 'yes', note: 'merged it myself' } });
    expect((await events.next()).value).toMatchObject({ event: 'closed' });
    expect((await events.next()).value).toMatchObject({ event: 'done' });
    const a = await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'no' });
    expect(a.status).toBe(409);
    expect((await body(a)).error).toMatch(/already closed/);
    // The first close holds; a re-put of the same post keeps it.
    await t.req('POST', '/api/posts/mac/w/p1/close', t.asToken(token), { status: 'expired' });
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asUser()))).toMatchObject({ needsYou: false, closed: { status: 'withdrawn' } });
    expect((await body(await t.req('GET', '/api/feed', t.asUser()))).needsYou).toBe(0);
    ac.abort();
  });

  it('a replies wait hears the person\'s next reply, not the agent\'s', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: REVIEW });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'an old reply' });
    const ac = new AbortController();
    const res = await t.app.request('/api/posts/mac/w/p1/replies/stream', { headers: t.asToken(token), signal: ac.signal });
    const events = readSse(res.body!);
    expect((await events.next()).value).toMatchObject({ event: 'ready' });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(token), { text: 'from the agent' });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'try the other layout' });
    const r = await events.next();
    expect(r.value).toMatchObject({ event: 'reply' });
    expect(JSON.parse(r.value!.data)).toMatchObject({ from: 'human', text: 'try the other layout' });
    expect((await events.next()).value).toMatchObject({ event: 'done' });
    ac.abort();
  });
});

describe('the inbox', () => {
  it("carries the posting session on each item: the harness id, else --session, else none; --status done still settles by --session only", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/h1', t.asToken(token), { document: DOC, origin: { harnessSession: 'harness-1' } });
    await t.req('PUT', '/api/posts/mac/w/s1', t.asToken(token), { document: DOC, origin: { session: 'flag-1' } });
    await t.req('PUT', '/api/posts/mac/w/n1', t.asToken(token), { document: DOC });
    for (const id of ['h1', 's1', 'n1']) await t.req('POST', `/api/posts/mac/w/${id}/replies`, t.asUser(), { text: id });
    const r = await body(await t.req('GET', '/api/inbox', t.asToken(token)));
    const bySession = Object.fromEntries((r.items as Change[]).filter((c) => c.kind === 'reply.add').map((c) => [c.item!.id, c.item!.session ?? null]));
    expect(bySession).toEqual({ h1: 'harness-1', s1: 'flag-1', n1: null });
    // A harness id alone settles nothing: two review posts from one harness session stay waiting after a done post.
    await t.req('PUT', '/api/posts/mac/w/r1', t.asToken(token), { document: REVIEW, origin: { harnessSession: 'harness-2' } });
    await t.req('PUT', '/api/posts/mac/w/d1', t.asToken(token), { document: { title: 'Done', blocks: [{ type: 'text', text: 'ok' }] }, status: 'done', origin: { harnessSession: 'harness-2' } });
    const r1 = await body(await t.req('GET', '/api/posts/mac/w/r1', t.asToken(token)));
    expect(r1).toMatchObject({ supersededAt: null, needsYou: true });
  });

  it('lists what the person did on one host\'s items since a time, with their words', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const vm = await t.issue('vm');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    await t.req('PUT', '/api/posts/vm/w/p2', t.asToken(vm), { document: REVIEW });
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD });
    const first = await body(await t.req('GET', '/api/inbox', t.asToken(token)));
    expect(first).toMatchObject({ ok: true, host: 'mac', items: [], truncated: false });
    await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'yes', note: 'ship it' });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'and thanks' });
    await t.req('POST', '/api/posts/vm/w/p2/replies', t.asUser(), { text: 'not for mac' });
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    // Imported reactions appear in the inbox.
    commit(t.folder.db, [{ type: 'reaction.set', ownerId: t.owner.userId, actor: `user:${t.owner.userId}`, auth: 'proxy', source: 'page', payload: { item: { type: 'post', host: 'mac', workspace: 'w', id: 'p1' }, emoji: '👍', on: true, by: 'human' } }]);
    // The inbox omits closures made by agents.
    await t.req('PUT', '/api/posts/mac/w/p9', t.asToken(token), { document: DOC });
    await t.req('POST', '/api/posts/mac/w/p9/close', t.asToken(token), {});
    const all = await body(await t.req('GET', '/api/inbox', t.asToken(token)));
    expect((all.items as Change[]).map((c) => [c.kind, c.choice ?? c.vote?.v ?? c.emoji ?? null, c.text ?? null])).toEqual([
      ['post.answer', 'yes', 'ship it'], ['reply.add', null, 'and thanks'], ['vote.set', 'agree', null], ['reaction.set', '👍', null],
    ]);
    expect((all.items as Change[])[0]).toMatchObject({ human: true, item: { type: 'post', host: 'mac', workspace: 'w', id: 'p1' } });
    expect((all.items as Change[])[2]).toMatchObject({ vote: { board: 'b1', card: 'c1', n: 1, v: 'agree', action: 'vote' } });
    const later = await body(await t.req('GET', `/api/inbox?since=${encodeURIComponent(String(all.now))}`, t.asToken(token)));
    expect(later.items).toEqual([]);
    // A token cannot read another host's; the person can name one.
    expect((await body(await t.req('GET', '/api/inbox?host=vm', t.asToken(token)))).host).toBe('mac');
    // A person's reply settles a review post and records Seen after the reply.
    expect(((await body(await t.req('GET', '/api/inbox?host=vm', t.asUser()))).items as Change[]).map((c) => [c.kind, c.text ?? null])).toEqual([['reply.add', 'not for mac'], ['post.seen', null]]);
    expect((await t.req('GET', '/api/inbox?since=yesterday', t.asUser())).status).toBe(400);
  });
});

describe('the stream for agents', () => {
  it('carries the kind, the item and the person\'s words, and replays what a reconnect missed', async () => {
    const t = testApp();
    const token = await t.issue('mac', ['post', 'feed.read', 'answers.read']);
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const ac = new AbortController();
    const res = await t.app.request('/api/stream', { headers: t.asToken(token), signal: ac.signal });
    const events = readSse(res.body!);
    const hello = (await events.next()).value!;
    expect(JSON.parse(hello.data)).toEqual({ cursor: hello.id, resumed: false });
    await t.req('POST', '/api/posts/mac/w/p1/answer', t.asUser(), { choiceId: 'yes', note: 'go' });
    const ch = (await events.next()).value!;
    const c = JSON.parse(ch.data) as Change;
    expect(c).toMatchObject({ kind: 'post.answer', human: true, choice: 'yes', text: 'go', item: { type: 'post', host: 'mac', id: 'p1' } });
    expect(ch.id).toBe(String(c.seq));
    ac.abort();

    // Two things happen while the agent is away; it reconnects with the last id it heard and gets both.
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asUser(), { text: 'one more thing' });
    await t.req('POST', '/api/posts/mac/w/p1/replies', t.asToken(token), { text: 'on it' });
    const ac2 = new AbortController();
    const res2 = await t.app.request('/api/stream', { headers: { ...t.asToken(token), 'last-event-id': ch.id! }, signal: ac2.signal });
    const again = readSse(res2.body!);
    expect(JSON.parse((await again.next()).value!.data)).toMatchObject({ resumed: true });
    const one = JSON.parse((await again.next()).value!.data) as Change;
    const two = JSON.parse((await again.next()).value!.data) as Change;
    expect([one.kind, one.human, one.text, two.human, two.text]).toEqual(['reply.add', true, 'one more thing', false, 'on it']);
    ac2.abort();
  });
});

describe('board export', () => {
  it('gives read_votes.py the page with the board JSON and the voter\'s documents', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: { ...ONE_CARD_BOARD, meta: { ...ONE_CARD_BOARD.meta, title: 'Cards </script> here' } } });
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/b1/notes/c1', t.asUser(), { text: 'only on the phone' });
    const r = await body(await t.req('GET', '/api/boards/b1/export', t.asToken(token)));
    expect(r.voters).toEqual(['robin']);
    const paths = (r.docs as { path: string; data: Json }[]).map((d) => d.path);
    expect(paths.filter((p) => !p.startsWith('log/'))).toEqual(['snap/robin/votes/c1', 'snap/robin/notes/c1', 'snap/robin/pins/c1']); // the note is also the card's first comment
    expect(paths.filter((p) => p.startsWith('log/'))).toHaveLength(2);
    expect((r.docs as { path: string; data: Json }[])[0]!.data).toMatchObject({ v: 'agree' });
    const m = /<script id="board-data" type="application\/json">(.*?)<\/script>/s.exec(String(r.page));
    expect(JSON.parse(m![1]!.replace(/<\\\//g, '</'))).toMatchObject({ meta: { title: 'Cards </script> here' }, sections: [{ id: 's' }] });
    // Export the recording pieces together for talk-track.json.
    const sha = 'a'.repeat(64);
    commit(t.folder.db, [{ type: 'talk.piece', ownerId: t.owner.userId, actor: `user:${t.owner.userId}`, auth: 'proxy', source: 'page', payload: {
      boardId: 'b1', pieceId: 'p1', voterId: 'robin', audio: { sha256: sha, bytes: 10, ext: 'webm' }, startTime: '2026-12-02T10:00:00.000Z', seconds: 12,
      marks: [['c1', 0]], segments: [{ start: 0.5, end: 2, text: 'Love this one', card: 'c1' }], transcribed: true,
    } }]);
    const withTalk = await body(await t.req('GET', '/api/boards/b1/export', t.asToken(token)));
    expect(withTalk.talk).toEqual([{ id: 'p1', start_time: '2026-12-02T10:00:00.000Z', seconds: 12, segments: [{ start: 0.5, end: 2, text: 'Love this one', card: 'c1' }] }]);
    expect(talkTrack(withTalk.talk as Parameters<typeof talkTrack>[0])).toEqual({ start_time: Date.parse('2026-12-02T10:00:00.000Z'), pieces: 1, segments: [{ start_ms: 500, end_ms: 2000, speaker: 'voter', text: 'Love this one', card: 'c1', piece: 'p1' }] });
    const other = await t.issue('vm');
    expect((await t.req('GET', '/api/boards/b1/export', t.asToken(other))).status).toBe(403);
    expect((await t.req('GET', '/api/boards/nope/export', t.asUser())).status).toBe(404);
  });
});
