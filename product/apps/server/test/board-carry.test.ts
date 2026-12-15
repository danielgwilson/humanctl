// When a build includes meta.carry, seed each voter's answers at upload time. Keep timestamps, mark answers as
// carried and omit log entries. Skip existing answers and those with prior events on the card.

import { commit, type NewEvent } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

const T0 = '2026-11-20T09:00:00.000Z';
const build = (carry: Json) => ({
  meta: { title: 'Brand', voterMode: 'group', voters: [{ slug: 'robin', name: 'Robin' }, { slug: 'kelley', name: 'Kelley' }], carry },
  sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }, { id: 'c3', n: 3, title: 'Three' }] }] }],
});
const CARRY = {
  robin: { votes: { c1: { v: 'agree', t: T0, n: 9, sitting: 1, prev: '', src: 'carried' }, c2: { v: 'disagree', t: T0 } }, notes: { c1: { text: 'the plain one', t: T0 } } },
  kelley: { votes: { c1: { v: 'partly', t: T0 } }, notes: {} },
};

describe('a board put with carried answers', () => {
  it('writes them at once, for every voter, with their own time, carried, and no log line', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(CARRY) })).status).toBe(200);
    // The Taste list immediately counts the owner's answers as voter robin.
    const list = (await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[];
    expect(list.find((b) => b.boardId === 'brand')?.voted).toBe(2);
    // The export has the person's votes and note with their own time, marked carried, and no log line.
    const exp = await body(await t.req('GET', '/api/boards/brand/export', t.asToken(mac)));
    const docs = exp.docs as Array<{ path: string; data: Json }>;
    expect(docs.map((d) => d.path).sort()).toEqual(['snap/robin/notes/c1', 'snap/robin/pins/c1', 'snap/robin/votes/c1', 'snap/robin/votes/c2']); // the carried note is also a comment
    expect(docs.find((d) => d.path === 'snap/robin/votes/c1')?.data).toMatchObject({ v: 'agree', t: T0, n: 1, sitting: 1, src: 'carried', prev: '' });
    expect(docs.find((d) => d.path === 'snap/robin/notes/c1')?.data).toMatchObject({ text: 'the plain one', t: T0, src: 'carried' });
    // The same upload also records the second voter's answers.
    const kelley = t.folder.db.prepare("SELECT card_id, v, t, src FROM votes WHERE board_id = 'brand' AND voter_id = 'kelley'").all();
    expect(kelley).toEqual([{ card_id: 'c1', v: 'partly', t: T0, src: 'carried' }]);
    expect(t.folder.db.prepare("SELECT COUNT(*) AS n FROM board_log WHERE board_id = 'brand'").get()).toEqual({ n: 0 });
  });

  it('never replaces an answer given since, on a second put of the same build', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(CARRY) });
    // The voter changes c1 and clears its note before another upload of the same build.
    expect((await t.req('PUT', '/api/boards/brand/votes/c1', t.asUser(), { v: 'disagree' })).status).toBe(200);
    expect((await t.req('PUT', '/api/boards/brand/notes/c1', t.asUser(), { text: 'changed my mind' })).status).toBe(200);
    const before = t.folder.db.prepare("SELECT voter_id, card_id, v, t FROM votes WHERE board_id = 'brand' ORDER BY voter_id, card_id").all();
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(CARRY) })).status).toBe(200);
    expect(t.folder.db.prepare("SELECT voter_id, card_id, v, t FROM votes WHERE board_id = 'brand' ORDER BY voter_id, card_id").all()).toEqual(before);
    expect(t.folder.db.prepare("SELECT text FROM board_notes WHERE board_id = 'brand' AND voter_id = 'robin' AND card_id = 'c1'").get()).toEqual({ text: 'changed my mind' });
  });

  it('leaves out cards the board does not have, empty answers and empty notes', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const carry = { robin: { votes: { gone: { v: 'agree', t: T0 }, c3: { v: '', t: T0 } }, notes: { c2: { text: '  ', t: T0 }, gone: { text: 'x', t: T0 } } } };
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(carry) })).status).toBe(200);
    expect(t.folder.db.prepare("SELECT COUNT(*) AS n FROM votes WHERE board_id = 'brand'").get()).toEqual({ n: 0 });
    expect(t.folder.db.prepare("SELECT COUNT(*) AS n FROM board_notes WHERE board_id = 'brand'").get()).toEqual({ n: 0 });
  });

  it('keeps deleted answers from returning on a later upload after either import or manual deletion', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    // The board already exists. The import recorded a vote on c2 followed by a deletion.
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build({}) })).status).toBe(200);
    const sys = (payload: Json): NewEvent => ({ type: 'vote.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'import:test', origin: null, payload });
    commit(t.folder.db, [sys({ boardId: 'brand', voterId: 'robin', cardId: 'c2', op: 'set', data: { v: 'agree', t: T0 } })]);
    commit(t.folder.db, [sys({ boardId: 'brand', voterId: 'robin', cardId: 'c2', op: 'delete', data: {} })]);
    expect(t.folder.db.prepare("SELECT COUNT(*) AS n FROM votes WHERE board_id = 'brand' AND card_id = 'c2'").get()).toEqual({ n: 0 });
    // The build that carries c1 and c2 goes up: c1 is written, c2 stays deleted.
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(CARRY) })).status).toBe(200);
    const votes = () => t.folder.db.prepare("SELECT card_id, v FROM votes WHERE board_id = 'brand' AND voter_id = 'robin' ORDER BY card_id").all();
    expect(votes()).toEqual([{ card_id: 'c1', v: 'agree' }]);
    // A voter can delete a carried answer and later uploads leave it deleted.
    commit(t.folder.db, [sys({ boardId: 'brand', voterId: 'robin', cardId: 'c1', op: 'delete', data: {} })]);
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(CARRY) })).status).toBe(200);
    expect(votes()).toEqual([]);
    // Kelley's deleted vote on c2 blocks only the carried vote. The carried note on c2 still applies.
    commit(t.folder.db, [sys({ boardId: 'brand', voterId: 'kelley', cardId: 'c2', op: 'set', data: { v: 'agree', t: T0 } })]);
    commit(t.folder.db, [sys({ boardId: 'brand', voterId: 'kelley', cardId: 'c2', op: 'delete', data: {} })]);
    const withNote = { ...CARRY, kelley: { votes: { c2: { v: 'partly', t: T0 } }, notes: { c2: { text: 'brighter', t: T0 } } } };
    expect((await t.req('PUT', '/api/boards/brand', t.asToken(mac), { spec: build(withNote) })).status).toBe(200);
    expect(t.folder.db.prepare("SELECT card_id FROM votes WHERE board_id = 'brand' AND voter_id = 'kelley' AND card_id = 'c2'").all()).toEqual([]);
    expect(t.folder.db.prepare("SELECT text FROM board_notes WHERE board_id = 'brand' AND voter_id = 'kelley' AND card_id = 'c2'").get()).toEqual({ text: 'brighter' });
  });
});
