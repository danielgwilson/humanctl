// GET /api/taste-profile summarizes the owner's answers and sealed predictions across boards. Each test runs its own
// server in process with a temporary data folder.

import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

// Four agree cards, each with a sealed prediction; one section with a kicker.
const CALLED = (title: string) => ({ meta: { title, agent: 'Claude' }, sections: [{ id: 'claims', kicker: 'Claims', families: [{ id: 'f', judge: 'agree', items: [
  { id: 'a', n: 1, title: 'A', call: { v: 'agree' } }, { id: 'b', n: 2, title: 'B', call: { v: 'agree' } },
  { id: 'c', n: 3, title: 'C', call: { v: 'disagree' } }, { id: 'd', n: 4, title: 'D' },
] }] }] });

describe('the taste profile', () => {
  it('counts answers, notes and prediction matches, including hidden boards without naming them', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const pi = await t.issue('pi');
    await t.req('PUT', '/api/boards/one', t.asToken(mac), { spec: CALLED('One') });
    await t.req('PUT', '/api/boards/two', t.asToken(pi), { spec: CALLED('Two') });
    // On one: a match, one step off, two steps off, and a card with no prediction.
    await t.req('PUT', '/api/boards/one/votes/a', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/one/votes/b', t.asUser(), { v: 'partly' });
    await t.req('PUT', '/api/boards/one/votes/c', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/one/votes/d', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/one/notes/b', t.asUser(), { text: 'Depends' });
    await t.req('PUT', '/api/boards/two/votes/a', t.asUser(), { v: 'agree' });

    const r0 = await t.req('GET', '/api/taste-profile', t.asUser());
    const b0 = await body(r0);
    expect(r0.status, JSON.stringify(b0)).toBe(200);
    const p = b0.profile as Json;
    expect(p.you).toMatchObject({ boards: 2, boardsVoted: 2, voted: 5, notes: 1, noted: 1, middle: 1 });
    expect(p.predictions).toEqual({ sealed: 6, boards: 2, called: 4, same: 2, near: 1, far: 1 });
    expect((p.boards as Json[]).map((b) => [b.boardId, b.voted, b.same]).sort()).toEqual([['one', 4, 1], ['two', 1, 1]]);
    expect(p.kinds).toEqual([{ kind: 'claim', label: 'Claims', voted: 5, called: 4, same: 2, near: 1, far: 1 }]);
    const hours = p.hours as Array<[number, number, number, Record<string, number>]>;
    expect(hours.reduce((n, h) => n + h[1], 0)).toBe(5);
    expect(p.unnamed).toBe(0);
    expect((p.trend as Json).headline).toBe('No board has enough answered predictions for a trend yet.');

    // Hidden: counted in every total, named nowhere (the board list, the hours' board names).
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'board', 'two', NULL, 1, ?)").run(t.owner.userId, new Date().toISOString());
    const h = (await body(await t.req('GET', '/api/taste-profile', t.asUser()))).profile as Json;
    expect(h.you).toMatchObject({ voted: 5 });
    expect(h.unnamed).toBe(1);
    expect((h.boards as Json[]).map((b) => b.boardId)).toEqual(['one']);
    expect((h.hours as Array<[number, number, number, Record<string, number>]>).every((x) => !('two' in x[3]))).toBe(true);
    // With ?hidden=1 the profile names the hidden board and leaves totals unchanged.
    const shown = (await body(await t.req('GET', '/api/taste-profile?hidden=1', t.asUser()))).profile as Json;
    expect([shown.you, shown.unnamed, (shown.boards as Json[]).map((b) => b.boardId).sort()]).toEqual([h.you, 0, ['one', 'two']]);
    expect((shown.hours as Array<[number, number, number, Record<string, number>]>).some((x) => 'two' in x[3])).toBe(true);
    // A token with ?hidden=1 can see the names of hidden boards only on its own host.
    const tokenView = async (q: string) => ((await body(await t.req('GET', `/api/taste-profile${q}`, t.asToken(pi)))).profile as Json);
    expect([(await tokenView('')).unnamed, (await tokenView('?hidden=1')).unnamed]).toEqual([1, 0]);
    expect(((await tokenView('?hidden=1')).boards as Json[]).map((b) => b.boardId)).toEqual(['two']);
    const macView = ((await body(await t.req('GET', '/api/taste-profile?hidden=1', t.asToken(mac)))).profile as Json);
    expect((macView.boards as Json[]).map((b) => b.boardId)).not.toContain('two');

    // A token reads its own host's boards only, and its answers read as the owner's.
    const own = (await body(await t.req('GET', '/api/taste-profile', t.asToken(pi)))).profile as Json;
    expect(own.you).toMatchObject({ boards: 1, voted: 1 });

    // An undone answer and a cleared note stop counting.
    await t.req('PUT', '/api/boards/one/votes/d', t.asUser(), { v: '' });
    await t.req('PUT', '/api/boards/one/notes/b', t.asUser(), { text: '' });
    const after = (await body(await t.req('GET', '/api/taste-profile', t.asUser()))).profile as Json;
    expect(after.you).toMatchObject({ voted: 4, notes: 0 });
  });

  it('sorts by latest answer first and uses the last board update for unanswered boards', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    for (const id of ['one', 'two', 'three']) await t.req('PUT', `/api/boards/${id}`, t.asToken(mac), { spec: CALLED(id) });
    await t.req('PUT', '/api/boards/one/votes/a', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/two/votes/a', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/two/votes/b', t.asUser(), { v: 'agree' });
    // Answer times fixed in 2000: two answered before one; three, with no answer, sorts by its put (now).
    const at = t.folder.db.prepare('UPDATE votes SET t = ? WHERE board_id = ? AND card_id = ?');
    at.run('2000-01-02T10:00:00.000Z', 'one', 'a');
    at.run('2000-01-01T10:00:00.000Z', 'two', 'a');
    at.run('2000-01-01T11:00:00.000Z', 'two', 'b');
    const p = (await body(await t.req('GET', '/api/taste-profile', t.asUser()))).profile as Json;
    expect((p.boards as Json[]).map((b) => b.boardId)).toEqual(['three', 'one', 'two']);
    // An answer timed after every put puts its board first; undone, it stops counting and the board sorts by its put.
    at.run('2100-01-01T10:00:00.000Z', 'one', 'a');
    const late = (await body(await t.req('GET', '/api/taste-profile', t.asUser()))).profile as Json;
    expect((late.boards as Json[]).map((b) => b.boardId)).toEqual(['one', 'three', 'two']);
    // A guest vote cannot reorder the owner's profile. After moving the answer to a guest, board one sorts by its
    // update time again.
    t.folder.db.prepare("UPDATE votes SET voter_id = 'guest' WHERE board_id = 'one' AND card_id = 'a'").run();
    const guest = (await body(await t.req('GET', '/api/taste-profile', t.asUser()))).profile as Json;
    expect((guest.boards as Json[]).map((b) => b.boardId)).toEqual(['three', 'one', 'two']);
    t.folder.db.prepare("UPDATE votes SET voter_id = (SELECT voter_id FROM votes WHERE board_id = 'two' LIMIT 1) WHERE board_id = 'one' AND card_id = 'a'").run();
    await t.req('PUT', '/api/boards/one/votes/a', t.asUser(), { v: '' });
    const undone = (await body(await t.req('GET', '/api/taste-profile', t.asUser()))).profile as Json;
    expect((undone.boards as Json[]).map((b) => b.boardId)).toEqual(['three', 'one', 'two']);
  });
});
