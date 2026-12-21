// Board rounds, votes and changes. Each test runs its own server in process with a temporary data folder.

import { readSse } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

// Round 1 has c1 and c2; round 2 has c3; the build opens on round 1.
const TWO_ROUNDS = { meta: { title: 'Two rounds', sitting: 1 }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'One', sitting: 1 }, { id: 'c2', n: 2, title: 'Two', sitting: 1 }, { id: 'c3', n: 3, title: 'Three', sitting: 2 },
] }] }] };

describe('rounds', () => {
  it('counts the open round, offers the next one, and opens it for the person only', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/r', t.asToken(token), { spec: TWO_ROUNDS });
    const summary = async () => ((await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[])[0];
    expect(await summary()).toMatchObject({ cards: 3, voted: 0, sitting: 1, sittings: 2, waiting: 2, later: 1 });
    await t.req('PUT', '/api/boards/r/votes/c1', t.asUser(), { v: 'agree' });
    await t.req('PUT', '/api/boards/r/votes/c2', t.asUser(), { v: 'partly' });
    expect(await summary()).toMatchObject({ voted: 2, sitting: 1, waiting: 0, later: 1 });
    expect(await body(await t.req('GET', '/api/boards/r', t.asUser()))).toMatchObject({ next: { sitting: 2, cards: 1 } });

    expect((await t.req('POST', '/api/boards/r/sitting', t.asToken(token), { sitting: 2 })).status).toBe(403);
    expect((await t.req('POST', '/api/boards/r/sitting', t.asUser(), { sitting: 3 })).status).toBe(400);
    expect((await t.req('POST', '/api/boards/nope/sitting', t.asUser(), { sitting: 2 })).status).toBe(404);
    const opened = await body(await t.req('POST', '/api/boards/r/sitting', t.asUser(), { sitting: 2 }));
    expect(opened).toMatchObject({ sitting: 2, sittings: 2, waiting: 1, later: 0, next: null });
    expect(await summary()).toMatchObject({ sitting: 2, waiting: 1, voted: 2 });

    // Uploading again preserves the round the voter opened and all votes.
    await t.req('PUT', '/api/boards/r', t.asToken(token), { spec: TWO_ROUNDS });
    expect(await summary()).toMatchObject({ sitting: 2, voted: 2 });
    const votes = t.folder.db.prepare('SELECT card_id, v FROM votes ORDER BY card_id').all();
    expect(votes).toEqual([{ card_id: 'c1', v: 'agree' }, { card_id: 'c2', v: 'partly' }]);
  });

  it('counts only votes on cards the build still has', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/r', t.asToken(token), { spec: TWO_ROUNDS });
    await t.req('PUT', '/api/boards/r/votes/c3', t.asUser(), { v: 'agree' });
    const without = { ...TWO_ROUNDS, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: TWO_ROUNDS.sections[0]!.families[0]!.items.slice(0, 2) }] }] };
    await t.req('PUT', '/api/boards/r', t.asToken(token), { spec: without });
    expect(((await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[])[0]).toMatchObject({ cards: 2, voted: 0, sittings: 1 });
    // The vote on the card the build dropped is still stored.
    expect(t.folder.db.prepare('SELECT card_id, v FROM votes').all()).toEqual([{ card_id: 'c3', v: 'agree' }]);
  });
});

const PICTURES = { meta: { title: 'Pictures' }, sections: [{ id: 's', families: [{ id: 'f', items: [
  { id: 'p1', n: 1, kind: 'image', file: 'img/a.png', title: 'A' }, { id: 's1', n: 2, kind: 'statement', statement: 'Words' },
] }] }] };

describe('pins (board.template.html pinSave :1926-1937)', () => {
  it('keeps a top-level comment (a pin with no x and y) in the same list, and edits and removes it', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/p', t.asToken(token), { spec: PICTURES });
    const pinned = { n: 1, x: 0.25, y: 0.5, text: 'Too dark', t: '2026-12-02T10:00:00.000Z' };
    const top = { n: 2, text: 'Close overall', t: '2026-12-02T10:01:00.000Z' };
    const put = (b: Json) => t.req('PUT', '/api/boards/p/pins/p1', t.asUser(), b);
    await put({ pins: [pinned], op: 'add', pin: 1 });
    const added = await put({ pins: [pinned, top], op: 'add', pin: 2 });
    expect(added.status).toBe(200);
    expect(await body(added)).toMatchObject({ pins: [pinned, top] });
    expect((await put({ pins: [pinned, { ...top, text: 'Close overall, keep the edge' }], op: 'edit', pin: 2 })).status).toBe(200);
    // x without y is refused.
    expect((await put({ pins: [pinned, { n: 3, x: 0.5, text: 'half', t: top.t }], op: 'add', pin: 3 })).status).toBe(400);
    // The board export hands the pins document over as stored, the comment with no x and y included.
    const exp = await body(await t.req('GET', '/api/boards/p/export', t.asUser()));
    const pinDoc = (exp.docs as Array<{ path: string; data: { pins: unknown[] } }>).find((d) => d.path.endsWith('/pins/p1'));
    expect(pinDoc?.data.pins).toEqual([pinned, { ...top, text: 'Close overall, keep the edge' }]);
    expect((await put({ pins: [pinned], op: 'remove', pin: 2 })).status).toBe(200);
    const removed = t.folder.db.prepare(`SELECT json_extract(data, '$.x') AS x, json_extract(data, '$.text') AS text FROM board_log WHERE action = 'pin' AND json_extract(data, '$.op') = 'remove'`).get();
    expect(removed).toEqual({ x: null, text: 'Close overall, keep the edge' });
    const view = await body(await t.req('GET', '/api/boards/p', t.asUser()));
    expect((view.cardList as Json[])[0]?.pins).toEqual([pinned]);
  });
  it('checks the comment being changed, including a reused number, and stores only the result', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/p', t.asToken(token), { spec: PICTURES });
    const put = (b: Json) => t.req('PUT', '/api/boards/p/pins/p1', t.asUser(), b);
    const first = { n: 1, x: 0.2, y: 0.3, text: 'First', t: '2026-12-02T10:01:00.000Z' };
    const next = { ...first, text: 'Second' };
    const moved = { ...next, x: 0.5 };
    expect((await put({ pins: [first], op: 'add', pin: 1 })).status).toBe(200);
    expect((await put({ pins: [next], op: 'edit', pin: 1, previous: first })).status).toBe(200);
    const events = () => t.folder.db.prepare('SELECT count(*) AS n FROM events').get()?.n;
    const at = events();
    for (const previous of [first, moved, { ...next, n: 2 }, { ...next, t: 'other' }, { ...next, y: 0.1 }]) {
      expect((await put({ pins: [first], op: 'edit', pin: 1, previous })).status).toBe(409);
      expect((await put({ pins: [moved], op: 'move', pin: 1, previous })).status).toBe(409);
      expect((await put({ pins: [], op: 'remove', pin: 1, previous })).status).toBe(409);
    }
    expect(events()).toBe(at);
    expect((await put({ pins: [moved], op: 'move', pin: 1, previous: next })).status).toBe(200);
    expect((await put({ pins: [], op: 'remove', pin: 1, previous: moved })).status).toBe(200);
    expect((await put({ pins: [first], op: 'add', pin: 1, previous: moved })).status).toBe(409);
    expect((await put({ pins: [first], op: 'add', pin: 1 })).status).toBe(200);
    expect((await put({ pins: [], op: 'remove', pin: 1, previous: moved })).status).toBe(409);
    const writes = t.folder.db.prepare('SELECT data FROM pins').all();
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0]?.data))).toMatchObject({ pins: [first] });
    expect(writes[0]?.data).not.toContain('previous');
  });

  it('accepts comments without pictures and adds legacy notes to the same thread', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/p', t.asToken(token), { spec: PICTURES });
    const cmt = { n: 1, text: 'Say it shorter', t: '2026-12-02T10:00:00.000Z' };
    const put = (b: Json) => t.req('PUT', '/api/boards/p/pins/s1', t.asUser(), b);
    expect(await body(await put({ pins: [cmt], op: 'add', pin: 1 }))).toMatchObject({ cardId: 's1', file: null, pins: [{ n: 1, text: 'Say it shorter' }] });
    // A spot needs a picture.
    expect((await put({ pins: [cmt, { n: 2, x: 0.5, y: 0.5, text: 'here', t: cmt.t }], op: 'add', pin: 2 })).status).toBe(400);
    // The old route still works for one release: its words land as the next comment, a second set edits that one.
    await t.req('PUT', '/api/boards/p/notes/s1', t.asUser(), { text: 'First thought' });
    await t.req('PUT', '/api/boards/p/notes/s1', t.asUser(), { text: 'Second thought' });
    const card = async (): Promise<Json> => ((await body(await t.req('GET', '/api/boards/p', t.asUser()))).cardList as Json[]).find((c) => c.id === 's1')!;
    expect(((await card()).pins as Json[]).map((p) => [p.n, p.text])).toEqual([[1, 'Say it shorter'], [2, 'Second thought']]);
    // `note` stays one release as the top-level comments joined; a comment written after the note keeps the note's.
    await put({ pins: [...((await card()).pins as Json[]) as never[], { n: 3, text: 'Third', t: cmt.t }], op: 'add', pin: 3 });
    expect(((await card()).pins as Json[]).map((p) => p.text)).toEqual(['Say it shorter', 'Second thought', 'Third']);
    expect((await card()).note).toBe('Say it shorter\n\nSecond thought\n\nThird');
    // Clearing the note takes its comment away and no other.
    await t.req('PUT', '/api/boards/p/notes/s1', t.asUser(), { text: '' });
    expect(((await card()).pins as Json[]).map((p) => p.text)).toEqual(['Say it shorter', 'Third']);
  });
  it('stores the whole list per card, logs each change, and survives a vote and a re-put', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/p', t.asToken(token), { spec: PICTURES });
    const pin = (n: number, x: number, text: string) => ({ n, x, y: 0.5, text, t: '2026-12-02T10:00:00.000Z' });
    const put = (b: Json) => t.req('PUT', '/api/boards/p/pins/p1', t.asUser(), b);

    expect(await body(await put({ pins: [pin(1, 0.25, 'Too dark')], op: 'add', pin: 1, w: 800, h: 600 }))).toMatchObject({ cardId: 'p1', voterId: 'robin', file: 'img/a.png', pins: [{ n: 1, x: 0.25, text: 'Too dark' }] });
    await put({ pins: [pin(1, 0.25, 'Too dark'), pin(2, 0.75, 'Keep this')], op: 'add', pin: 2 });
    await put({ pins: [pin(1, 0.3, 'Too dark'), pin(2, 0.75, 'Keep this')], op: 'move', pin: 1 });

    // Refusals: a token, a statement card, a pin listed twice, an op that does not match the list.
    expect((await t.req('PUT', '/api/boards/p/pins/p1', t.asToken(token), { pins: [], op: 'remove', pin: 1 })).status).toBe(403);
    expect((await t.req('PUT', '/api/boards/p/pins/s1', t.asUser(), { pins: [pin(1, 0.5, 'x')], op: 'add', pin: 1 })).status).toBe(400);
    expect((await put({ pins: [pin(1, 0.5, 'a'), pin(1, 0.6, 'b')], op: 'edit', pin: 1 })).status).toBe(400);
    expect((await put({ pins: [pin(1, 0.5, 'a')], op: 'remove', pin: 1 })).status).toBe(400);
    expect((await put({ pins: [pin(1, 0.5, '')], op: 'edit', pin: 1 })).status).toBe(400);

    // A vote and its undo leave the pins alone; so does putting the board again.
    await t.req('PUT', '/api/boards/p/votes/p1', t.asUser(), { v: 'love' });
    await t.req('PUT', '/api/boards/p/votes/p1', t.asUser(), { v: '' });
    await t.req('PUT', '/api/boards/p', t.asToken(token), { spec: PICTURES });
    const view = await body(await t.req('GET', '/api/boards/p', t.asUser()));
    expect((view.cardList as Json[]).map((c) => c.pins)).toEqual([[pin(1, 0.3, 'Too dark'), pin(2, 0.75, 'Keep this')], []]);

    // A stale page must not drop or replace unrelated pins. Adding a duplicate of pin 1 and editing a list missing
    // pin 2 both return 409 and leave the stored list intact.
    expect((await put({ pins: [pin(1, 0.25, 'stale')], op: 'add', pin: 1 })).status).toBe(409);
    expect((await put({ pins: [pin(1, 0.3, 'Too dark!')], op: 'edit', pin: 1 })).status).toBe(409);
    expect((await put({ pins: [pin(1, 0.3, 'Too dark'), pin(2, 0.75, 'Keep this'), pin(3, 0.1, 'New')], op: 'add', pin: 2 })).status).toBe(409);
    expect((await put({ pins: [pin(1, 0.9, 'Moved and edited'), pin(2, 0.75, 'Keep this')], op: 'move', pin: 1 })).status).toBe(409);
    expect((await put({ pins: [pin(1, 0.3, 'Too dark')], op: 'remove', pin: 3 })).status).toBe(409);
    expect(JSON.parse((t.folder.db.prepare('SELECT pins FROM pins').get() as { pins: string }).pins)).toEqual([pin(1, 0.3, 'Too dark'), pin(2, 0.75, 'Keep this')]);

    await put({ pins: [pin(2, 0.75, 'Keep this')], op: 'remove', pin: 1 });
    const removed = t.folder.db.prepare(`SELECT json_extract(data, '$.x') AS x, json_extract(data, '$.text') AS text FROM board_log WHERE action = 'pin' AND json_extract(data, '$.op') = 'remove'`).get();
    expect(removed).toEqual({ x: 0.3, text: 'Too dark' });
    const log = t.folder.db.prepare(`SELECT action, card_id, json_extract(data, '$.op') AS op, json_extract(data, '$.pin') AS pin FROM board_log WHERE action = 'pin' ORDER BY doc_v`).all();
    expect(log).toEqual([
      { action: 'pin', card_id: 'p1', op: 'add', pin: 1 }, { action: 'pin', card_id: 'p1', op: 'add', pin: 2 },
      { action: 'pin', card_id: 'p1', op: 'move', pin: 1 }, { action: 'pin', card_id: 'p1', op: 'remove', pin: 1 },
    ]);
    const stored = t.folder.db.prepare('SELECT pins, file FROM pins').get() as { pins: string; file: string };
    expect({ pins: JSON.parse(stored.pins), file: stored.file }).toEqual({ pins: [pin(2, 0.75, 'Keep this')], file: 'img/a.png' });
  });
});

describe('new and updated boards and their origins', () => {
  it("sends origin.repo on the summary, apart from a project that --project named, for the tile's color", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const spec = { meta: { title: 'B' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    await t.req('PUT', '/api/boards/b', t.asToken(token), { spec, origin: { repo: 'kiln', project: 'website', agent: 'Claude Code', harness: 'claude-code' } });
    await t.req('PUT', '/api/boards/c', t.asToken(token), { spec });
    const boards = (await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[];
    expect(boards.find((b) => b.boardId === 'b')).toMatchObject({ project: 'website', repo: 'kiln' });
    expect(boards.find((b) => b.boardId === 'c')).toMatchObject({ project: null, repo: null });
  });

  it('marks a board updated after its cards change until the person opens it again', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const one = { meta: { title: 'B' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    const two = { meta: { title: 'B' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }] }] }] };
    await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: one, origin: { repo: 'kiln', agent: 'Claude Code', harness: 'claude-code' } });
    const summary = async () => ((await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[])[0]!;
    expect(await summary()).toMatchObject({ fresh: 'new', change: null, project: 'kiln', repo: 'kiln', agent: 'Claude Code', host: 'mac' });
    await t.req('PUT', '/api/boards/b/votes/c1', t.asUser(), { v: 'agree' });
    expect(await summary()).toMatchObject({ fresh: null });
    // An engine or style change with identical cards leaves the visible content unchanged.
    await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: one });
    expect(await summary()).toMatchObject({ fresh: null, change: null });
    await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: two });
    expect(await summary()).toMatchObject({ fresh: 'updated', change: { added: 1, changed: 0, removed: 0, sections: 0 }, project: 'kiln' });
    expect((await t.req('POST', '/api/boards/b/opened', t.asToken(token), {})).status).toBe(403);
    const opened = await body(await t.req('POST', '/api/boards/b/opened', t.asUser(), {}));
    expect(opened).toMatchObject({ ok: true });
    expect(await summary()).toMatchObject({ fresh: null, openedAt: opened.openedAt });
    // Opened again within the hour with nothing new to see writes nothing.
    const before = (t.folder.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type = 'board.opened'`).get() as { n: number }).n;
    await t.req('POST', '/api/boards/b/opened', t.asUser(), {});
    expect((t.folder.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE type = 'board.opened'`).get() as { n: number }).n).toBe(before);
    // All uploads preserve the vote.
    expect(t.folder.db.prepare('SELECT card_id, v FROM votes').all()).toEqual([{ card_id: 'c1', v: 'agree' }]);
  });
});

describe('a card\'s round in the projection and the view (engine :1231)', () => {
  it('uses the section\'s round to match Taste counts to the displayed board', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const spec = { meta: { title: 'Sections', sitting: 1 }, sections: [
      { id: 'one', families: [{ id: 'f', judge: 'agree', items: [{ id: 'a', n: 1, title: 'A' }] }] },
      { id: 'two', sitting: 2, families: [{ id: 'g', judge: 'agree', items: [{ id: 'b', n: 2, title: 'B' }, { id: 'c', n: 3, title: 'C' }] }] },
    ] };
    await t.req('PUT', '/api/boards/s', t.asToken(token), { spec });
    const summary = ((await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[])[0];
    expect(summary).toMatchObject({ sitting: 1, sittings: 2, waiting: 1, later: 2 });
    const view = await body(await t.req('GET', '/api/boards/s', t.asUser()));
    expect((view.cardList as Json[]).map((c) => `${c.id}:${c.sitting}`)).toEqual(['a:1', 'b:2', 'c:2']);
    expect(t.folder.db.prepare('SELECT card_id, sitting FROM board_cards ORDER BY position').all()).toEqual([{ card_id: 'a', sitting: 1 }, { card_id: 'b', sitting: 2 }, { card_id: 'c', sitting: 2 }]);
  });
});

describe('a vote cast with the prediction after each answer on (engine castVote :1780)', () => {
  it('marks the vote and its log line, and an undo carries no mark', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/r', t.asToken(token), { spec: TWO_ROUNDS });
    expect((await t.req('PUT', '/api/boards/r/votes/c1', t.asUser(), { v: 'agree', each: true })).status).toBe(200);
    expect((await t.req('PUT', '/api/boards/r/votes/c2', t.asUser(), { v: 'partly' })).status).toBe(200);
    expect((await t.req('PUT', '/api/boards/r/votes/c2', t.asUser(), { v: '', each: true })).status).toBe(200);
    expect((await t.req('PUT', '/api/boards/r/votes/c1', t.asUser(), { v: 'agree', each: false })).status).toBe(400);
    const votes = t.folder.db.prepare('SELECT card_id, data FROM votes ORDER BY card_id').all() as Array<{ card_id: string; data: string }>;
    expect(votes.map((r) => [r.card_id, JSON.parse(r.data).each ?? null])).toEqual([['c1', true], ['c2', null]]);
    const logs = t.folder.db.prepare("SELECT card_id, v, data FROM board_log WHERE action IN ('vote', 'undo') ORDER BY doc_v").all() as Array<{ card_id: string; v: string; data: string }>;
    expect(logs.map((r) => [r.card_id, r.v, JSON.parse(r.data).each ?? null])).toEqual([['c1', 'agree', true], ['c2', 'partly', null], ['c2', '', null]]);
  });
});

describe("agents receive changes for the voter's pins and undos", () => {
  it('returns the vote\'s write id so the page can recognize answers from another device', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/w', t.asToken(token), { spec: PICTURES });
    const card = async (): Promise<Json> => ((await body(await t.req('GET', '/api/boards/w', t.asUser()))).cardList as Json[]).find((c) => c.id === 'p1')!;
    const [first, second] = (await card()).answers as string[];
    expect((await card()).writeId).toBeNull();
    expect((await t.req('PUT', '/api/boards/w/votes/p1', t.asUser({ 'idempotency-key': 'page-w1' }), { v: first })).status).toBe(200);
    expect(await card()).toMatchObject({ vote: first, writeId: 'page-w1' });
    // A write with no key (another device, a token) leaves none.
    expect((await t.req('PUT', '/api/boards/w/votes/p1', t.asUser(), { v: second })).status).toBe(200);
    expect(await card()).toMatchObject({ vote: second, writeId: null });
  });

  it("logs an undo when it restores an earlier answer", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/u', t.asToken(token), { spec: PICTURES });
    const [first, second] = (((await body(await t.req('GET', '/api/boards/u', t.asUser()))).cardList as Json[]).find((c) => c.id === 'p1')!.answers as string[]);
    const vote = (b: Json) => t.req('PUT', '/api/boards/u/votes/p1', t.asUser(), b);
    expect((await vote({ v: first })).status).toBe(200);
    expect((await vote({ v: second })).status).toBe(200);
    // The rewind puts back the first answer: an undo, not a third vote.
    expect((await vote({ v: first, undo: true })).status).toBe(200);
    const inbox = (await body(await t.req('GET', '/api/inbox', t.asToken(token)))).items as Array<{ kind: string; vote?: { v?: string; action?: string; prev?: string } }>;
    expect(inbox.filter((c) => c.kind === 'vote.set').map((c) => [c.vote?.v, c.vote?.action, c.vote?.prev ?? null])).toEqual([[first, 'vote', null], [second, 'vote', first], [first, 'undo', second]]);
    const logs = t.folder.db.prepare("SELECT v, action FROM board_log WHERE board_id = 'u' AND action IN ('vote', 'undo') ORDER BY doc_v").all() as Array<{ v: string; action: string }>;
    expect(logs.map((r) => [r.v, r.action])).toEqual([[first, 'vote'], [second, 'vote'], [first, 'undo']]);
    // The vote retains the restored answer with the undo flag.
    const stored = JSON.parse((t.folder.db.prepare("SELECT data FROM votes WHERE board_id = 'u' AND card_id = 'p1'").get() as { data: string }).data) as Json;
    expect(stored).toMatchObject({ v: first, undo: true });
  });

  it('names an undo, tells a pin added, edited and removed, drops a move, on the inbox and the stream', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/p', t.asToken(token), { spec: PICTURES });
    const answer = (((await body(await t.req('GET', '/api/boards/p', t.asUser()))).cardList as Json[]).find((c) => c.id === 'p1')!.answers as string[])[0]!;
    // The stream first, to hear the first pin as it lands.
    const ac = new AbortController();
    const events = readSse((await t.app.request('/api/stream', { headers: t.asToken(token), signal: ac.signal })).body!);
    expect((await events.next()).value).toMatchObject({ event: 'hello' });
    const pin = (x: number, text: string) => ({ n: 1, x, y: 0.5, text, t: '2026-12-02T10:00:00.000Z' });
    const put = (b: Json) => t.req('PUT', '/api/boards/p/pins/p1', t.asUser(), b);
    expect((await put({ pins: [pin(0.25, 'Too dark')], op: 'add', pin: 1 })).status).toBe(200);
    const heard = JSON.parse(String((await events.next()).value!.data)) as Json;
    expect(heard).toMatchObject({ kind: 'pin.set', human: true, text: 'pin 1 (middle left): Too dark', vote: { board: 'p', card: 'p1', n: 1, action: 'pin', pin: 1 } });
    // The change refers to the board's feed post (board-<board>).
    expect(heard.item).toEqual({ type: 'post', host: 'mac', workspace: 'boards', id: 'board-p' });
    ac.abort();
    await put({ pins: [pin(0.25, 'Darker')], op: 'edit', pin: 1 });
    await put({ pins: [pin(0.8, 'Darker')], op: 'move', pin: 1 });
    await put({ pins: [], op: 'remove', pin: 1 });
    await t.req('PUT', '/api/boards/p/votes/p1', t.asUser(), { v: answer });
    await t.req('PUT', '/api/boards/p/votes/p1', t.asUser(), { v: '' });
    const inbox = (await body(await t.req('GET', '/api/inbox', t.asToken(token)))).items as Array<{ kind: string; text?: string; vote?: { action?: string; v?: string } }>;
    expect(inbox.map((c) => [c.kind, c.text ?? c.vote?.v, c.vote?.action])).toEqual([
      ['pin.set', 'pin 1 (middle left): Too dark', 'pin'],
      ['pin.set', 'pin 1 (middle left): Darker', 'pin'],
      // The move is dropped; the remove names the spot the pin had.
      ['pin.set', 'pin 1 (middle right) removed', 'pin'],
      ['vote.set', answer, 'vote'],
      ['vote.set', '', 'undo'],
    ]);
    // Vote and note changes also reference the board's feed post.
    await t.req('PUT', '/api/boards/p/notes/p1', t.asUser(), { text: 'Brighter' });
    const all = (await body(await t.req('GET', '/api/inbox', t.asToken(token)))).items as Array<{ kind: string; item?: Json }>;
    expect(all.map((c) => [c.kind, c.item])).toEqual([...Array(5).fill(null).map((_, i) => [i < 3 ? 'pin.set' : 'vote.set', { type: 'post', host: 'mac', workspace: 'boards', id: 'board-p' }]), ['board_note.set', { type: 'post', host: 'mac', workspace: 'boards', id: 'board-p' }]]);
  });
});
