// Groups have one level of pointers to the first board. Merging copies cards into a new round with every voter's
// votes, notes and pins. The original board keeps its answers.

import type { DatabaseSync } from 'node:sqlite';

import { reproject } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

const board = (title: string, ids: string[], extra: Json = {}) => ({
  meta: { title, voterMode: 'solo', answers: 4, ...extra },
  sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: ids.map((id, i) => ({ id, n: i + 1, title: `${title} ${id}`, file: `img/${id}.jpg` })) }] }],
});
const pin = { n: 1, x: 0.25, y: 0.5, text: 'Too dark', t: '2026-12-02T10:00:00.000Z' };

async function setup() {
  const t = testApp();
  const token = await t.issue('mac');
  const tok = t.asToken(token);
  const put = async (id: string, spec: Json) => expect((await t.req('PUT', `/api/boards/${id}`, tok, { spec })).status).toBe(200);
  const list = async (): Promise<Json[]> => (await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[];
  return { ...t, token, tok, put, list };
}

/** Everything the voter answered on a board, as stored: vote, note and pins per card. */
const answers = (t: { folder: { db: DatabaseSync } }, boardId: string) => ({
  votes: t.folder.db.prepare('SELECT voter_id, card_id, v, t FROM votes WHERE board_id = ? ORDER BY voter_id, card_id').all(boardId),
  notes: t.folder.db.prepare('SELECT voter_id, card_id, text FROM board_notes WHERE board_id = ? ORDER BY voter_id, card_id').all(boardId),
  pins: t.folder.db.prepare('SELECT voter_id, card_id, pins FROM pins WHERE board_id = ? ORDER BY voter_id, card_id').all(boardId),
});

describe('group', () => {
  it('points a board at the first board; the list says so, and a list with no groups is as it was', async () => {
    const t = await setup();
    await t.put('ep1', board('Episode 1', ['a1']));
    await t.put('ep1-r2', board('Episode 1', ['b1']));
    expect((await t.list()).map((b) => b.group ?? null)).toEqual([null, null]);
    const r = await t.req('PUT', '/api/boards/ep1-r2/group', t.tok, { first: 'ep1' });
    expect(await body(r)).toEqual({ ok: true, boardId: 'ep1-r2', group: 'ep1' });
    const by = Object.fromEntries((await t.list()).map((b) => [b.boardId, b.group]));
    expect(by).toEqual({ ep1: null, 'ep1-r2': 'ep1' });
    expect(await body(await t.req('PUT', '/api/boards/ep1-r2/group', t.tok, { first: null }))).toMatchObject({ group: null });
  });

  it('keeps a group one level, refuses a cycle, and refuses a board of another host or none', async () => {
    const t = await setup();
    for (const id of ['a', 'b', 'c']) await t.put(id, board(id, ['x']));
    await t.req('PUT', '/api/boards/b/group', t.tok, { first: 'a' });
    // c joins b: it lands on a, b's first.
    expect(await body(await t.req('PUT', '/api/boards/c/group', t.tok, { first: 'b' }))).toMatchObject({ group: 'a' });
    // a joins c: that would loop through a's own group.
    expect((await t.req('PUT', '/api/boards/a/group', t.tok, { first: 'c' })).status).toBe(400);
    // The first board moves under another: its members follow.
    await t.put('z', board('z', ['x']));
    await t.req('PUT', '/api/boards/a/group', t.tok, { first: 'z' });
    expect(Object.fromEntries((await t.list()).map((b) => [b.boardId, b.group]))).toEqual({ a: 'z', b: 'z', c: 'z', z: null });
    expect((await t.req('PUT', '/api/boards/a/group', t.tok, { first: 'nope' })).status).toBe(404);
    const other = await t.issue('other');
    expect((await t.req('PUT', '/api/boards/a/group', t.asToken(other), { first: 'z' })).status).toBe(403);
    expect((await t.req('PUT', '/api/boards/a/group', t.asUser(), { first: 'z' })).status).toBe(403);
  });

  it('survives a rebuild from the log', async () => {
    const t = await setup();
    await t.put('a', board('a', ['x']));
    await t.put('b', board('b', ['x']));
    await t.req('PUT', '/api/boards/b/group', t.tok, { first: 'a' });
    const before = t.folder.db.prepare('SELECT * FROM board_groups').all();
    reproject(t.folder.db);
    expect(t.folder.db.prepare('SELECT * FROM board_groups').all()).toEqual(before);
    expect(before).toHaveLength(1);
  });
});

describe('merge', () => {
  async function merged() {
    const t = await setup();
    await t.put('main', board('Studio', ['a1', 'a2']));
    await t.put('dup', board('Studio', ['a1', 'b2', 'b3']));
    const u = t.asUser();
    // Answers on both boards, including on the id both have.
    for (const [b, c, v] of [['main', 'a1', 'love'], ['main', 'a2', 'dislike'], ['dup', 'a1', 'like'], ['dup', 'b2', 'love'], ['dup', 'b3', 'dislike']] as const) {
      expect((await t.req('PUT', `/api/boards/${b}/votes/${c}`, u, { v })).status).toBe(200);
    }
    // Add the pin before the note. A note also adds a comment, and a stale pin list would lose it.
    await t.req('PUT', '/api/boards/dup/pins/b2', u, { pins: [pin], op: 'add', pin: 1 });
    await t.req('PUT', '/api/boards/dup/notes/b2', u, { text: 'Best of the set' });
    await t.req('PUT', '/api/boards/dup/notes/a1', u, { text: 'Same id, other board' });
    await t.req('PUT', '/api/boards/main/notes/a2', u, { text: 'Mine' });
    return t;
  }

  it('adds the cards as a new round with every vote, note and pin, and changes nothing on either board', async () => {
    const t = await merged();
    const mainBefore = answers(t, 'main');
    const dupBefore = answers(t, 'dup');
    const r = await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'dup' });
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await body(r)).toMatchObject({ boardId: 'main', from: 'dup', sitting: 2, cards: 3, votes: 3, notes: 0, pins: 2, renamed: { a1: 'dup:a1' } });
    // Nothing on the merged board moved or went.
    expect(answers(t, 'dup')).toEqual(dupBefore);
    // The target keeps every answer it had, and gains the merged board's on the new cards.
    const after = answers(t, 'main');
    for (const k of ['votes', 'notes', 'pins'] as const) for (const row of mainBefore[k]) expect(after[k]).toContainEqual(row);
    expect(after.votes).toEqual(expect.arrayContaining([
      expect.objectContaining({ card_id: 'dup:a1', v: 'like' }), expect.objectContaining({ card_id: 'b2', v: 'love' }), expect.objectContaining({ card_id: 'b3', v: 'dislike' }),
    ]));
    expect(after.votes).toHaveLength(mainBefore.votes.length + 3);
    // The pins carry notes as comments. The merge does not copy board_notes.
    const texts = (card: string): string[] => after.pins.filter((r) => r.card_id === card).flatMap((r) => (JSON.parse(String(r.pins)) as Array<{ text: string }>).map((p) => p.text));
    expect(texts('b2')).toEqual(['Too dark', 'Best of the set']);
    expect(texts('dup:a1')).toEqual(['Same id, other board']);
    // As the person reads the board: five cards, the new three in round 2, answers on them.
    const view = await body(await t.req('GET', '/api/boards/main', t.asUser()));
    const cards = view.cardList as Json[];
    expect(cards.map((c) => [c.id, c.sitting, c.vote])).toEqual([['a1', 1, 'love'], ['a2', 1, 'dislike'], ['dup:a1', 2, 'like'], ['b2', 2, 'love'], ['b3', 2, 'dislike']]);
    expect(cards.find((c) => c.id === 'b2')).toMatchObject({ note: 'Best of the set', pins: [pin, { n: 2, text: 'Best of the set' }] });
    expect(view).toMatchObject({ cards: 5, sittings: 2 });
  });

  it('hides the merged board and groups it under the target; a rebuild from the log agrees', async () => {
    const t = await merged();
    await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'dup' });
    expect((await t.list()).map((b) => b.boardId)).toEqual(['main']);
    const all = await body(await t.req('GET', '/api/boards?hidden=1', t.asUser()));
    expect((all.boards as Json[]).find((b) => b.boardId === 'dup')).toMatchObject({ group: 'main', hidden: true });
    const before = [answers(t, 'main'), answers(t, 'dup')];
    reproject(t.folder.db);
    expect([answers(t, 'main'), answers(t, 'dup')]).toEqual(before);
    expect(t.folder.db.prepare('SELECT board_id, first_board_id FROM board_groups').all()).toEqual([{ board_id: 'dup', first_board_id: 'main' }]);
  });

  it('refuses itself, a board of another host, a missing board, and a person; a repeat is refused with 409', async () => {
    const t = await merged();
    expect((await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'main' })).status).toBe(400);
    expect((await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'nope' })).status).toBe(404);
    expect((await t.req('POST', '/api/boards/main/merge', t.asToken(await t.issue('other')), { from: 'dup' })).status).toBe(403);
    expect((await t.req('POST', '/api/boards/main/merge', t.asUser(), { from: 'dup' })).status).toBe(403);
    const first = await body(await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'dup' }));
    expect(first.sitting).toBe(2);
    // A repeat, or a board already in the group, is refused and adds nothing.
    const cards = async () => ((await body(await t.req('GET', '/api/boards/main', t.asUser()))).cardList as Json[]).length;
    const n = await cards();
    const again = await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'dup' });
    expect(again.status).toBe(409);
    expect(await cards()).toBe(n);
    // Taking it out of the group lets the person merge it on purpose.
    expect((await t.req('PUT', '/api/boards/dup/group', t.tok, { first: null })).status).toBe(200);
    expect((await t.req('POST', '/api/boards/main/merge', t.tok, { from: 'dup' })).status).toBe(200);
  });
});
