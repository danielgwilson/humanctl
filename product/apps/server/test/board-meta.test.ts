// People and agents on the board's host can update its archive flag, tags and project with board.meta.set. Archived
// boards remain searchable and leave the queue and Up next. Votes, notes and pins survive both the update and a log
// rebuild.

import { reproject } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }] }] }] });

async function setup() {
  const t = testApp();
  const token = await t.issue('mac');
  const other = await t.issue('pc');
  for (const [id, title] of [['a', 'Alpha'], ['b', 'Beta']] as const) {
    expect((await t.req('PUT', `/api/boards/${id}`, t.asToken(token), { spec: board(title), origin: { repo: 'org/repo' } })).status).toBe(200);
  }
  expect((await t.req('PUT', '/api/boards/a/votes/c1', t.asUser(), { v: 'agree' })).status).toBe(200);
  const meta = (id: string, b: Json, h: Record<string, string> = t.asToken(token)) => t.req('POST', `/api/boards/${id}/meta`, h, b);
  const list = async (h: Record<string, string> = t.asUser()): Promise<Json[]> => (await body(await t.req('GET', '/api/boards', h))).boards as Json[];
  const one = async (id: string): Promise<Json> => (await list()).find((b) => b.boardId === id)!;
  return { ...t, token, other, meta, list, one };
}

describe('board meta: tags, project, archive', () => {
  it('an old board has no tags, no project of its own and is not archived; the project shows the repo', async () => {
    const t = await setup();
    expect(await t.one('a')).toMatchObject({ tags: [], projectSet: null, archived: false, project: 'org/repo' });
  });

  it('sets tags (# and case folded, repeats dropped) and a project that overrides the repo; null goes back to it', async () => {
    const t = await setup();
    const r = await t.meta('a', { tags: ['#Hero', 'hero', 'icons'], project: ' Brand ' });
    expect(r.status).toBe(200);
    expect(await body(r)).toMatchObject({ tags: ['hero', 'icons'], project: 'Brand', projectSet: 'Brand', archived: false });
    expect(await t.one('a')).toMatchObject({ tags: ['hero', 'icons'], project: 'Brand', projectSet: 'Brand' });
    // A write that leaves a field out keeps it.
    expect(await body(await t.meta('a', { project: null }))).toMatchObject({ tags: ['hero', 'icons'], project: 'org/repo', projectSet: null });
    expect(await body(await t.meta('a', { tags: [] }))).toMatchObject({ tags: [] });
    expect(await t.one('b')).toMatchObject({ tags: [], projectSet: null });
  });

  it('refuses a bad tag, an empty write and an unknown field, and writes nothing', async () => {
    const t = await setup();
    for (const b of [{ tags: ['two words'] }, { tags: ['x'.repeat(40)] }, {}, { category: 'x' }]) expect((await t.meta('a', b)).status, JSON.stringify(b)).toBe(400);
    expect(await t.one('a')).toMatchObject({ tags: [], archived: false });
  });

  it('archives and restores, and writes no vote and drops none', async () => {
    const t = await setup();
    const votes = async () => body(await t.req('GET', '/api/boards/a', t.asUser()));
    const before = (await votes()).cardList;
    expect((await t.meta('a', { archived: true })).status).toBe(200);
    expect(await t.one('a')).toMatchObject({ archived: true, voted: 1 });
    expect((await votes()).cardList).toEqual(before);
    expect(await body(await t.meta('a', { archived: false }))).toMatchObject({ archived: false });
    expect((await votes()).cardList).toEqual(before);
    const voteEvents = t.folder.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'vote.set'").get();
    expect(voteEvents).toEqual({ n: 1 });
  });

  it('leaves archived boards out of the queue and Up next but keeps them in the list for search', async () => {
    const t = await setup();
    const queue = async () => ((await body(await t.req('GET', '/api/taste-queue', t.asUser()))).queue as Json[]).map((q) => q.id);
    expect(await queue()).toEqual(expect.arrayContaining(['a', 'b']));
    await t.meta('b', { archived: true });
    expect(await queue()).toEqual(['a']);
    expect((await t.list()).map((b) => b.boardId).sort()).toEqual(['a', 'b']);
    const run = await body(await t.req('POST', '/api/taste-run', t.asUser(), { limit: 10 }));
    expect(((run.run as Json).stints as Json[]).map((s) => s.boardId)).not.toContain('b');
  });

  it("is the board's own host's for a token, and the person's for any board", async () => {
    const t = await setup();
    expect((await t.meta('a', { tags: ['x'] }, t.asToken(t.other))).status).toBe(403);
    expect((await t.meta('a', { tags: ['x'] }, t.asUser())).status).toBe(200);
    expect((await t.meta('nope', { tags: ['x'] })).status).toBe(404);
  });

  it('a retry with the same Idempotency-Key writes once', async () => {
    const t = await setup();
    const h = { ...t.asToken(t.token), 'idempotency-key': 'k1' };
    expect(await body(await t.meta('a', { tags: ['x'] }, h))).toMatchObject({ deduped: false });
    expect(await body(await t.meta('a', { tags: ['x'] }, h))).toMatchObject({ deduped: true });
  });

  it('a rebuild from the log gives the same rows, and a board put keeps them', async () => {
    const t = await setup();
    await t.meta('a', { tags: ['hero'], project: 'Brand', archived: true });
    await t.meta('a', { tags: ['hero', 'two'] });
    const rows = () => t.folder.db.prepare('SELECT owner_id, board_id, archived_at, tags, project, set_at FROM board_marks ORDER BY board_id').all();
    const before = rows();
    expect(before).toHaveLength(1);
    reproject(t.folder.db);
    expect(rows()).toEqual(before);
    expect((await t.req('PUT', '/api/boards/a', t.asToken(t.token), { spec: board('Alpha 2') })).status).toBe(200);
    expect(await t.one('a')).toMatchObject({ title: 'Alpha 2', tags: ['hero', 'two'], project: 'Brand', archived: true });
  });
});
