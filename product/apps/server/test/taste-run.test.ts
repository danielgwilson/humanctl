// POST /api/taste-run uses device history to alternate between boards, one section at a time. Each test runs its own
// server in process with a temporary data folder.

import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const board = (title: string, sections: Record<string, string[]>, sittings: Record<string, number> = {}) => ({
  meta: { title }, sections: Object.entries(sections).map(([id, cards]) => ({ id, title: `${title} ${id}`, families: [{ id: 'f', judge: 'agree', items: cards.map((c) => ({ id: c, title: c, ...(sittings[c] ? { sitting: sittings[c] } : {}) })) }] })),
});

describe('the run across boards', () => {
  it('deals the board closest to done first, a section at a time, and turns to the next board', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    await t.req('PUT', '/api/boards/a', t.asToken(mac), { spec: board('A', { s1: ['a1', 'a2'], s2: ['a3', 'a4', 'a5'] }) });
    await t.req('PUT', '/api/boards/b', t.asToken(mac), { spec: board('B', { s1: ['b1', 'b2', 'b3'], s2: ['b4'] }, { b4: 2 }) });
    await t.req('PUT', '/api/boards/c', t.asToken(mac), { spec: board('C', { s1: ['c1'] }) });
    await t.req('PUT', '/api/boards/a/votes/a1', t.asUser(), { v: 'agree' });
    const ask = async (b: Json = {}): Promise<Json> => body(await t.req('POST', '/api/taste-run', t.asUser(), b));
    const plan = (await ask()).run as { next: Json; stints: Json[]; cards: number; boards: number; skipped: number };
    // a is started (4 left); c and b are new, c the newest. Round 2's b4 is not dealt.
    expect(plan.stints.map((s) => `${s.boardId}:${(s.section as Json).id}:${(s.cards as string[]).join(',')}`)).toEqual(['a:s1:a2', 'c:s1:c1', 'b:s1:b1,b2,b3', 'a:s2:a3,a4,a5']);
    expect(plan.next).toMatchObject({ boardId: 'a', title: 'A', todo: 1, sectionLeft: 1, boardLeft: 4, url: '/taste/a?run=a2', section: { title: 'A s1' } });
    expect([plan.cards, plan.boards, plan.skipped]).toEqual([8, 3, 0]);
    // A turn taken, a card skipped: the next board deals, and the skipped card waits.
    const after = await ask({ played: ['a'], skip: { a: ['a2'] }, after: 'a', limit: 1 });
    expect((after.run as Json).next).toMatchObject({ boardId: 'c' });
    expect(after.after).toEqual({ boardId: 'a', title: 'A', waiting: 4 });
    expect((after.run as Json).skipped).toBe(1);
    // The stint in hand comes first.
    expect(((await ask({ played: ['a', 'c'], resume: { boardId: 'b', cards: ['b1', 'b2', 'b3'] } })).run as Json).next).toMatchObject({ boardId: 'b' });
    // A hidden board is out of the run.
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'board', 'c', NULL, 1, ?)").run(t.owner.userId, new Date().toISOString());
    expect(((await ask()).run as { stints: Json[] }).stints.map((s) => s.boardId)).not.toContain('c');
    // With ?hidden=1 the plan includes the hidden board and flags the stint. A token can request this only for its
    // own host, just as in the board list.
    const shown = (await body(await t.req('POST', '/api/taste-run?hidden=1', t.asUser(), {}))).run as { stints: Json[] };
    expect(shown.stints.filter((s) => s.boardId === 'c').map((s) => s.hidden)).toEqual([true]);
    expect(shown.stints.filter((s) => s.boardId !== 'c').every((s) => s.hidden === undefined)).toBe(true);
    const viaToken = (await body(await t.req('POST', '/api/taste-run?hidden=1', t.asToken(mac), {}))).run as { stints: Json[] };
    expect(viaToken.stints.filter((s) => s.boardId === 'c').map((s) => s.hidden)).toEqual([true]);
    expect(((await body(await t.req('POST', '/api/taste-run', t.asToken(mac), {}))).run as { stints: Json[] }).stints.map((s) => s.boardId)).not.toContain('c');
    const pc = await t.issue('pc');
    expect(((await body(await t.req('POST', '/api/taste-run?hidden=1', t.asToken(pc), {}))).run as { stints: Json[] }).stints).toEqual([]);
    // Trim oversized device history so a device with 600 skipped cards, a 300-card stint and 250 saved boards still
    // gets a plan.
    const many = (p: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${p}${i}`);
    const big = await t.req('POST', '/api/taste-run', t.asUser(), { played: many('x', 250), skip: { a: many('z', 600), ...Object.fromEntries(many('q', 250).map((k) => [k, ['q']])) }, resume: { boardId: 'b', cards: many('y', 300) }, limit: 40 });
    expect(big.status).toBe(200);
    expect(((await body(big)).run as { stints: Json[] }).stints.length).toBeGreaterThan(0);
    // Allow a limit up to 500. Reject malformed requests and return 426 on the legacy CLI path.
    expect((await t.req('POST', '/api/taste-run', t.asUser(), { limit: 501 })).status).toBe(400);
    expect((await t.req('POST', '/api/taste-run', t.asUser(), { limit: 'all' })).status).toBe(400);
    expect((await t.req('POST', '/api/taste/run', t.asUser(), {})).status).toBe(426);
  });

  it('opens /taste/run on the first stint or falls back to Taste while preserving a board named run', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const open = async (): Promise<[number, string | null]> => { const r = await t.req('GET', '/taste/run', t.asUser()); return [r.status, r.headers.get('location')]; };
    expect(await open()).toEqual([302, '/taste']);
    await t.req('PUT', '/api/boards/a', t.asToken(mac), { spec: board('A', { s1: ['a1', 'a2'] }) });
    expect(await open()).toEqual([302, '/taste/a?run=a1,a2']);
    expect((await t.req('GET', '/taste/run/', t.asUser())).headers.get('location')).toBe('/taste/a?run=a1,a2');
    // A hidden board is never the target.
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'board', 'a', NULL, 1, ?)").run(t.owner.userId, new Date().toISOString());
    expect(await open()).toEqual([302, '/taste']);
    // A board named run is served at its own address.
    await t.req('PUT', '/api/boards/run', t.asToken(mac), { spec: board('Run', { s1: ['r1'] }) });
    expect((await open())[0]).toBe(200);
  });
});
