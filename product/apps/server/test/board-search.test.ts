// Search card text and the voter's notes and identify the board for each result.

import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const spec = (title: string, items: Json[]) => ({ meta: { title }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items }] }] });

describe('GET /api/boards-search', () => {
  it('finds card words and notes, names the board, and keeps another host out', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const other = await t.issue('other');
    await t.req('PUT', '/api/boards/a', t.asToken(mac), { spec: spec('Landing page', [{ id: 'c1', n: 1, title: 'Hero headline wording' }, { id: 'c2', n: 2, title: 'Footer links' }]) });
    await t.req('PUT', '/api/boards/b', t.asToken(other), { spec: spec('Pricing', [{ id: 'h1', n: 1, title: 'Hero price' }]) });
    await t.req('PUT', '/api/boards/a/notes/c2', t.asUser(), { text: 'too heroic for a footer' });
    const find = async (q: string, as = t.asUser()): Promise<Json[]> => ((await body(await t.req('GET', `/api/boards-search?q=${encodeURIComponent(q)}`, as))).hits as Json[]);
    const hits = await find('hero');
    expect(hits.map((h) => `${h.boardId}/${h.cardId}`).sort()).toEqual(['a/c1', 'a/c2', 'b/h1']);
    expect(hits.find((h) => h.cardId === 'c2')).toMatchObject({ kind: 'note', cardTitle: 'Footer links' });
    expect(hits.find((h) => h.boardId === 'a')).toMatchObject({ boardTitle: 'Landing page', kind: 'card', cardTitle: 'Hero headline wording' });
    // A typed prefix finds the word; a quote does not break the query.
    expect((await find('foot')).length).toBeGreaterThan(0);
    expect(await find('"hero')).toHaveLength(3);
    // A token reads only its own host's boards.
    expect((await find('hero', t.asToken(mac))).map((h) => h.boardId)).toEqual(['a', 'a']);
    expect((await t.req('GET', '/api/boards-search?q=', t.asUser())).status).toBe(400);
  });
});
