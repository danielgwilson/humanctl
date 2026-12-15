// GET /api/taste-export: the person's raw votes, notes and pins across boards, each with its card, its board's context,
// its date and whose it is; filtered by project, agent and date; read only. The server runs in process on a temp
// data folder: nothing reads ~/.humanctl or contacts a live server.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
type Reaction = { kind: string; boardId: string; cardId: string; voterId: string; at: string; value: unknown; source?: string | null; board: Json; card: Json | null };
type Out = { ok: boolean; filters: Json; boards: number; reactions: Reaction[] };

const SPEC = (title: string, agent: string) => ({ meta: { title, agent, voterMode: 'solo' }, sections: [{ id: 'look', title: 'Look', families: [{ id: 'f', judge: 'agree', items: [
  { id: 'a', n: 1, title: 'Tight grid', prompt: 'Does the tight grid read well?', description: 'Four columns, no gaps.', why: 'It fits a phone.' },
  { id: 'b', n: 2, title: 'Loose grid' },
] }] }] });

async function seeded() {
  const t = testApp();
  const mac = await t.issue('mac');
  const vm = await t.issue('vm');
  await t.req('PUT', '/api/boards/grids', t.asToken(mac), { spec: SPEC('Grids', 'Claude'), origin: { project: 'kiln', repo: 'kiln-app' } });
  await t.req('PUT', '/api/boards/names', t.asToken(vm), { spec: SPEC('Names', 'Codex'), origin: { repo: 'humanctl' } });
  await t.req('PUT', '/api/boards/grids/votes/a', t.asUser(), { v: 'agree' });
  await t.req('PUT', '/api/boards/grids/votes/b', t.asUser(), { v: 'disagree' });
  await t.req('PUT', '/api/boards/grids/notes/b', t.asUser(), { text: 'Too airy on a phone' });
  await t.req('PUT', '/api/boards/names/votes/a', t.asUser(), { v: 'partly' });
  return { t, mac, vm };
}

const get = async (t: Awaited<ReturnType<typeof seeded>>['t'], q: string, who?: Record<string, string>): Promise<{ status: number; body: Out & Json }> => {
  const r = await t.req('GET', `/api/taste-export${q}`, who ?? t.asUser());
  return { status: r.status, body: (await r.json()) as Out & Json };
};

describe('taste export', () => {
  it('returns each vote and note with its card content, board context, date and voter, newest first', async () => {
    const { t } = await seeded();
    const { status, body } = await get(t, '');
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body).toMatchObject({ ok: true, boards: 2, filters: { project: null, agent: null, since: null } });
    // Notes are comments and appear in the card's pins.
    expect(body.reactions.map((x) => [x.kind, x.boardId, x.cardId, x.kind === 'pin' ? (x.value as Array<{ text: string }>).map((p) => p.text) : x.value]).sort()).toEqual([
      ['pin', 'grids', 'b', ['Too airy on a phone']], ['vote', 'grids', 'a', 'agree'], ['vote', 'grids', 'b', 'disagree'], ['vote', 'names', 'a', 'partly'],
    ]);
    const times = body.reactions.map((x) => x.at);
    expect(times).toEqual([...times].sort().reverse());
    const a = body.reactions.find((x) => x.boardId === 'grids' && x.cardId === 'a')!;
    expect(a.voterId).toBe('robin');
    expect(a.board).toMatchObject({ id: 'grids', title: 'Grids', agent: 'Claude', project: 'kiln', repo: 'kiln-app', host: 'mac' });
    expect(a.card).toMatchObject({ id: 'a', n: 1, title: 'Tight grid', prompt: 'Does the tight grid read well?', description: 'Four columns, no gaps.', why: 'It fits a phone.', judge: 'agree', section: { id: 'look', title: 'Look' } });
    expect(a.card!.answers).toEqual(['agree', 'partly', 'disagree']);
    // A board with no project of its own shows its repo as the project.
    expect(body.reactions.find((x) => x.boardId === 'names')!.board).toMatchObject({ project: 'humanctl', repo: 'humanctl', agent: 'Codex' });
  });

  it('carries pins, and leaves out undone votes and cleared notes', async () => {
    const { t } = await seeded();
    await t.req('PUT', '/api/boards/grids/votes/b', t.asUser(), { v: '' });
    await t.req('PUT', '/api/boards/grids/notes/b', t.asUser(), { text: '' });
    commit(t.folder.db, [{ type: 'pin.set', ownerId: t.owner.userId, actor: `user:${t.owner.userId}`, auth: 'proxy', source: 'page', payload: { boardId: 'grids', cardId: 'a', voterId: 'robin', op: 'set', data: { pins: [{ n: 1, x: 0.25, y: 0.5, text: 'gap here', t: '2026-12-05T10:00:00.000Z' }], t: '2026-12-05T10:00:00.000Z' } } }]);
    const { body } = await get(t, '?project=kiln');
    const pin = body.reactions.find((x) => x.kind === 'pin')!;
    expect(pin.value).toEqual([{ n: 1, x: 0.25, y: 0.5, text: 'gap here', t: '2026-12-05T10:00:00.000Z' }]);
    expect(pin.at).toBe('2026-12-05T10:00:00.000Z');
    expect(body.reactions.filter((x) => x.kind !== 'pin').map((x) => [x.kind, x.cardId])).toEqual([['vote', 'a']]);
  });

  it('carries a top-level comment (a pin with no x and y) beside the pinned ones', async () => {
    const { t } = await seeded();
    const list = [{ n: 1, x: 0.25, y: 0.5, text: 'gap here', t: '2026-12-05T10:00:00.000Z' }, { n: 2, text: 'overall: close', t: '2026-12-05T10:01:00.000Z' }];
    commit(t.folder.db, [{ type: 'pin.set', ownerId: t.owner.userId, actor: `user:${t.owner.userId}`, auth: 'proxy', source: 'page', payload: { boardId: 'grids', cardId: 'a', voterId: 'robin', op: 'set', data: { pins: list, t: '2026-12-05T10:01:00.000Z' } } }]);
    const { body } = await get(t, '?project=kiln');
    expect(body.reactions.find((x) => x.kind === 'pin' && x.cardId === 'a')!.value).toEqual(list);
  });

  it('filters on project, agent and since', async () => {
    const { t } = await seeded();
    expect((await get(t, '?project=KILN')).body.reactions.map((x) => x.boardId)).toEqual(expect.arrayContaining(['grids']));
    expect((await get(t, '?project=kiln')).body.reactions.every((x) => x.boardId === 'grids')).toBe(true);
    expect((await get(t, '?project=humanctl')).body.reactions.map((x) => x.boardId)).toEqual(['names']);
    expect((await get(t, '?agent=codex')).body.reactions.map((x) => x.boardId)).toEqual(['names']);
    expect((await get(t, '?agent=Claude&project=humanctl')).body).toMatchObject({ boards: 0, reactions: [] });
    const future = await get(t, '?since=2999-01-01');
    expect(future.body).toMatchObject({ boards: 0, reactions: [], filters: { since: '2999-01-01T00:00:00.000Z' } });
    expect((await get(t, '?since=2000-01-01')).body.reactions).toHaveLength(4);
    expect((await get(t, '?since=yesterday')).status).toBe(400);
  });

  it('reaches what the profile reaches: a token its host\'s boards, hidden boards only with ?hidden=1', async () => {
    const { t, mac } = await seeded();
    expect((await get(t, '', t.asToken(mac))).body.reactions.every((x) => x.boardId === 'grids')).toBe(true);
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'board', key: 'names', hidden: true } }]);
    expect((await get(t, '')).body.reactions.map((x) => x.boardId)).not.toContain('names');
    expect((await get(t, '?hidden=1')).body.reactions.map((x) => x.boardId)).toContain('names');
    expect((await t.req('GET', '/api/taste-export', {})).status).toBe(401);
  });

  it('writes nothing', async () => {
    const { t } = await seeded();
    const seq = () => (t.folder.db.prepare('SELECT MAX(seq) AS s FROM events').get() as { s: number }).s;
    const before = seq();
    await get(t, '');
    expect(seq()).toBe(before);
  });
});
