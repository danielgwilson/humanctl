// Check GET /api/boards/{id}/score against the Taste profile, including the matrix and card list. Apply the same
// host and visibility checks as the board read. Each voter sees only the predictions intended for them.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const SPEC = {
  meta: { title: 'Two claims', voterMode: 'solo' },
  sections: [{ id: 's', title: 'Claims', families: [{ id: 'f', judge: 'agree', items: [
    { id: 'c1', n: 1, title: 'Ship it', call: { v: 'agree', why: 'The owner asked' } },
    { id: 'c2', n: 2, title: 'Wait a day', calls: { guest: { v: 'disagree' } } },
    { id: 'c3', n: 3, title: 'Not answered', call: { v: 'partly' } },
  ] }] }],
};

describe('board score', () => {
  it('scores the viewer\'s answers against predictions for that voter and returns the matrix and cards', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: SPEC })).status).toBe(200);
    await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'partly' });
    await t.req('PUT', '/api/boards/b1/votes/c2', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/b1/notes/c2', t.asUser(), { text: 'not yet' });
    const r = await t.req('GET', '/api/boards/b1/score', t.asUser());
    expect(r.status).toBe(200);
    const { score } = (await r.json()) as { score: Json };
    // Another voter's prediction on c2 stays out of the score and the response.
    expect(score).toMatchObject({ id: 'b1', title: 'Two claims', cards: 3, sealed: 2, you: { voted: 2, notes: 1, noted: 1 }, predictions: { called: 1, same: 0, near: 1, far: 0 } });
    expect(score.matrix).toEqual([[0, 1, 0], [0, 0, 0], [0, 0, 0]]);
    expect(score.sections).toEqual([{ id: 's', title: 'Claims', cards: 3, voted: 2, notes: 1, called: 1, same: 0, near: 1, far: 0 }]);
    expect(score.list).toBeUndefined();
    expect(JSON.stringify(score)).not.toContain('disagree');
    const withCards = ((await (await t.req('GET', '/api/boards/b1/score?cards=1', t.asUser())).json()) as { score: { list: Json[] } }).score.list;
    expect(withCards.map((c) => [c.id, c.vote ?? null, c.prediction ?? null, c.step, c.note])).toEqual([
      ['c1', 'partly', 'agree', 1, false], ['c2', 'agree', null, null, true], ['c3', null, null, null, false],
    ]);
    // The same numbers as the taste profile's row for this board.
    const { profile } = (await (await t.req('GET', '/api/taste-profile', t.asUser())).json()) as { profile: { boards: Json[] } };
    expect(profile.boards[0]).toMatchObject({ boardId: 'b1', voted: 2, called: 1, same: 0, near: 1, far: 0 });
  });

  it('follows GET /api/boards/{id}: its own host\'s token, hidden or not, a hidden board, a missing one', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: SPEC });
    expect((await t.req('GET', '/api/boards/b1/score', t.asToken(token))).status).toBe(200);
    expect((await t.req('GET', '/api/boards/b1/score', t.asToken(await t.issue('vm')))).status).toBe(403);
    expect((await t.req('GET', '/api/boards/none/score', t.asUser())).status).toBe(404);
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'board', key: 'b1', hidden: true } }]);
    // A person needs ?hidden=1. Only a token issued for the board's host can read it directly.
    const vm = await t.issue('vm');
    for (const [who, path, status] of [[t.asUser(), '/api/boards/b1/score', 403], [t.asUser(), '/api/boards/b1/score?hidden=1', 200], [t.asToken(token), '/api/boards/b1', 200], [t.asToken(token), '/api/boards/b1/score', 200], [t.asToken(vm), '/api/boards/b1/score', 403]] as const) {
      expect((await t.req('GET', path, who)).status, path).toBe(status);
    }
  });
});
