// `humanctl boards queue` reads GET /api/taste-queue for alternating turns across boards with unanswered cards and a
// plan for Up next.

import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const spec = (title: string, n: number) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: 'The section', families: [{ id: 'f', judge: 'agree', items: Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, n: i + 1, title: `Card ${i + 1}` })) }] }] });

describe('GET /api/taste-queue', () => {
  it("alternates waiting boards, includes hidden boards only with ?hidden=1 and plans Up next", async () => {
    const t = testApp();
    const mac = await t.issue('mac', ['board.put', 'answers.read']);
    const vm = await t.issue('vm', ['board.put', 'answers.read']);
    // Put oldest first, so updatedAt orders the fresh boards: fresh-new is the newest.
    for (const [id, n] of [['near', 2], ['far', 3], ['done', 1], ['fresh-old', 2], ['fresh-new', 2]] as const) {
      expect((await t.req('PUT', `/api/boards/${id}`, t.asToken(mac), { spec: spec(id, n) })).status).toBe(200);
    }
    await t.req('PUT', '/api/boards/elsewhere', t.asToken(vm), { spec: spec('elsewhere', 1) });
    const vote = (b: string, c: string) => t.req('PUT', `/api/boards/${b}/votes/${c}`, t.asUser(), { v: 'agree' });
    await vote('near', 'c1'); await vote('far', 'c1'); await vote('done', 'c1');
    const q = async (h: Record<string, string>, query = '') => body(await t.req('GET', `/api/taste-queue${query}`, h));

    // Started boards closest to done take turns with the newest fresh ones; a finished board is out.
    const all = await q(t.asUser());
    // elsewhere (vm's board) was put last, so it is the newest fresh board and takes the second turn.
    expect((all.queue as Json[]).map((r) => [r.id, r.waiting, r.voted])).toEqual([
      ['near', 1, 1], ['elsewhere', 1, 0], ['far', 2, 1], ['fresh-new', 2, 0], ['fresh-old', 2, 0],
    ]);
    // Board URLs retain a trailing slash. The repo determines the color of each stint.
    expect((all.queue as Json[])[0]).toEqual({ id: 'near', title: 'near', url: '/taste/near/', waiting: 1, cards: 2, voted: 1, round: 1, rounds: 1, repo: null });
    const run = all.run as { next: Json; stints: Json[]; cards: number; boards: number };
    expect(run.stints.map((s) => s.boardId)).toEqual(['near', 'elsewhere', 'far', 'fresh-new', 'fresh-old']);
    expect(run.next).toMatchObject({ boardId: 'near', cards: ['c2'], todo: 1, section: { title: 'The section' }, url: '/taste/near?run=c2' });
    expect([run.cards, run.boards]).toEqual([8, 5]);
    expect(all).not.toHaveProperty('scope');
    expect(((await q(t.asUser(), '?limit=2')).run as { stints: unknown[] }).stints).toHaveLength(2);

    // Hidden: out, and in with ?hidden=1, as in the board list.
    await t.req('POST', '/api/hidden', t.asUser(), { scope: 'board', boardId: 'far', hidden: true });
    expect(((await q(t.asUser())).queue as Json[]).map((r) => r.id)).not.toContain('far');
    const shown = await q(t.asUser(), '?hidden=1');
    // Flag hidden boards in both the queue and Up next.
    expect((shown.queue as Json[]).find((r) => r.id === 'far')).toMatchObject({ hidden: true });
    expect((shown.run as { stints: Json[] }).stints.find((s) => s.boardId === 'far')).toMatchObject({ hidden: true });
    expect((shown.queue as Json[]).find((r) => r.id === 'near')).not.toHaveProperty('hidden');

    // A token: its own host's boards, under scope; its host's hidden board with ?hidden=1.
    const mine = await q(t.asToken(mac));
    expect([(mine.queue as Json[]).map((r) => r.id), mine.scope]).toEqual([['near', 'fresh-new', 'fresh-old'], { host: 'mac' }]);
    const own = await q(t.asToken(mac), '?hidden=1');
    expect((own.queue as Json[]).map((r) => r.id)).toEqual(['near', 'fresh-new', 'far', 'fresh-old']);
    // A token with ?hidden=1 also sees its host's hidden board flagged in the run plan.
    expect((own.run as { stints: Json[] }).stints.find((s) => s.boardId === 'far')).toMatchObject({ hidden: true });
    expect(((await q(t.asToken(vm))).queue as Json[]).map((r) => r.id)).toEqual(['elsewhere']);
  });
});
