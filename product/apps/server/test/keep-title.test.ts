// A board upload can rename a feed card between the read and write steps of `posts update`. With keepTitle, preserve
// the stored title so a stale update cannot reverse that rename.

import { describe, expect, it } from 'vitest';

import { DOC, ONE_CARD_BOARD, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('keepTitle on a post put', () => {
  it('keeps the title a board put gave its card over an update that read the old one; a chosen title still lands', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/boards/bx', t.asToken(token), { spec: ONE_CARD_BOARD })).status).toBe(200);
    const card = '/api/posts/mac/boards/board-bx';
    const read = await body(await t.req('GET', card, t.asUser()));
    expect(read.title).toBe('One card');
    // The board is renamed after that read.
    expect((await t.req('PUT', '/api/boards/bx', t.asToken(token), { spec: { ...ONE_CARD_BOARD, meta: { ...ONE_CARD_BOARD.meta, title: 'Renamed' } } })).status).toBe(200);
    expect((await body(await t.req('GET', card, t.asUser()))).title).toBe('Renamed');
    // The stale update: the document it read, plus a summary, with keepTitle.
    const doc = { title: read.title, blocks: [{ type: 'text', text: 'One call to make', role: 'summary' }, ...(read.blocks as Json[])] };
    expect((await t.req('PUT', `${card}`, t.asToken(token), { document: doc, keepTitle: true })).status).toBe(200);
    expect(await body(await t.req('GET', card, t.asUser()))).toMatchObject({ title: 'Renamed', blocks: [{ type: 'text', text: 'One call to make' }, { type: 'board', boardId: 'bx' }] });
    // A title the caller chose (no keepTitle) lands.
    await t.req('PUT', card, t.asToken(token), { document: { ...doc, title: 'Chosen' } });
    expect((await body(await t.req('GET', card, t.asUser()))).title).toBe('Chosen');
    // A post not stored yet takes the document's title.
    await t.req('PUT', '/api/posts/mac/w/fresh', t.asToken(token), { document: DOC, keepTitle: true });
    expect((await body(await t.req('GET', '/api/posts/mac/w/fresh', t.asUser()))).title).toBe(DOC.title);
  });
});
