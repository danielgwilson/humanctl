// A Taste tile uses the owner's chosen cover or the board's meta.cover, then up to four pictures from Love and Like
// votes or the first cards. Agent tokens receive neither covers nor previews. Only a person can choose a cover. Each
// board.cover.set event survives both a log rebuild and a backup restore.

import path from 'node:path';

import { backupDataFolder, openDataFolder, reproject, restoreDataFolder } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { pickCover, pickPreview, type TileCard } from '../src/reads/board-tiles.ts';
import { tempDir, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

const cards = (n: number): TileCard[] => Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, file: `img/${i + 1}.jpg` }));

describe('the four pictures and the cover, picked', () => {
  it('takes Loves first, then Likes, each in board order, and fills up from the first pictures', () => {
    const p = pickPreview(cards(8), new Map([['i7', 'like'], ['i5', 'love'], ['i2', 'like'], ['i6', 'love']]));
    expect(p.loves).toEqual(['img/5.jpg', 'img/6.jpg', 'img/2.jpg', 'img/7.jpg']);
    expect(p.first).toEqual(['img/1.jpg', 'img/2.jpg', 'img/3.jpg', 'img/4.jpg']);
    // One Love: it leads, and the first pictures fill the rest without repeating it.
    expect(pickPreview(cards(8), new Map([['i3', 'love']])).loves).toEqual(['img/3.jpg', 'img/1.jpg', 'img/2.jpg', 'img/4.jpg']);
    // Answers other than Love and Like count for nothing.
    expect(pickPreview(cards(8), new Map([['i8', 'mixed'], ['i7', 'dislike']])).loves).toEqual(['img/1.jpg', 'img/2.jpg', 'img/3.jpg', 'img/4.jpg']);
  });

  it('gives what a board has when it has fewer than four pictures, and none for none', () => {
    expect(pickPreview(cards(2), new Map([['i2', 'love']]))).toEqual({ loves: ['img/2.jpg', 'img/1.jpg'], first: ['img/1.jpg', 'img/2.jpg'] });
    expect(pickPreview([], new Map())).toEqual({ loves: [], first: [] });
  });

  it("prefers the owner's cover to meta.cover and skips missing cards and cards without pictures", () => {
    expect(pickCover(cards(4), 'i3', 'i1')).toEqual({ cardId: 'i3', file: 'img/3.jpg', by: 'person' });
    expect(pickCover(cards(4), null, 'i1')).toEqual({ cardId: 'i1', file: 'img/1.jpg', by: 'agent' });
    expect(pickCover(cards(4), 'gone', 'i2')).toEqual({ cardId: 'i2', file: 'img/2.jpg', by: 'agent' });
    expect(pickCover(cards(4), null, 's1')).toBeNull();
    expect(pickCover(cards(4), null, null)).toBeNull();
  });
});

// Six image cards, then a statement, a pair and a video: only the six are pictures.
const spec = (meta: Json = {}) => ({
  meta: { title: 'Icons', voterMode: 'solo', answers: 4, ...meta },
  sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
    ...cards(6).map((c, i) => ({ id: c.id, n: i + 1, title: `Icon ${i + 1}`, file: c.file })),
    { id: 's1', n: 7, title: 'Rounder corners' },
    { id: 'p1', n: 8, kind: 'pair', a: { file: 'img/a.jpg' }, b: { file: 'img/b.jpg' } },
    { id: 'v1', n: 9, kind: 'video', file: 'clip.mp4' },
  ] }] }],
});

async function setup(meta: Json = {}) {
  const t = testApp();
  const token = await t.issue('mac');
  const r = await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: spec(meta) });
  expect(r.status, await r.text()).toBe(200);
  const cover = (card: string, on: boolean, h: Record<string, string> = t.asUser(), q = '') => t.req('POST', `/api/boards/b/cards/${card}/cover${q}`, h, { on });
  const listed = async (h: Record<string, string> = t.asUser()): Promise<Json> => ((await body(await t.req('GET', '/api/boards', h))).boards as Json[])[0]!;
  return { ...t, token, cover, listed };
}

describe('the cover route and the board list', () => {
  it("is the person's only: a token gets 403, and an agent's board list and board read carry neither cover nor preview", async () => {
    const t = await setup({ cover: 'i2' });
    expect((await t.cover('i1', true, t.asToken(t.token))).status).toBe(403);
    expect((await t.cover('i1', true)).status).toBe(200);
    for (const read of [await t.listed(t.asToken(t.token)), await body(await t.req('GET', '/api/boards/b', t.asToken(t.token)))]) {
      expect(read).not.toHaveProperty('cover');
      expect(read).not.toHaveProperty('preview');
    }
  });

  it('lists up to four favorites and the first four pictures using only image cards', async () => {
    const t = await setup();
    for (const [card, v] of [['i6', 'like'], ['i4', 'love'], ['s1', 'love'], ['i1', 'dislike']] as const) {
      expect((await t.req('PUT', `/api/boards/b/votes/${card}`, t.asUser(), { v })).status).toBe(200);
    }
    expect(await t.listed()).toMatchObject({ cover: null, preview: { loves: ['img/4.jpg', 'img/6.jpg', 'img/1.jpg', 'img/2.jpg'], first: ['img/1.jpg', 'img/2.jpg', 'img/3.jpg', 'img/4.jpg'] } });
  });

  it("shows the owner's choice over meta.cover until Remove as cover restores the default", async () => {
    const t = await setup({ cover: 'i2' });
    expect((await t.listed()).cover).toEqual({ cardId: 'i2', file: 'img/2.jpg', by: 'agent' });
    expect(await body(await t.cover('i5', true))).toEqual({ ok: true, cover: { cardId: 'i5', file: 'img/5.jpg', by: 'person' } });
    expect((await t.listed()).cover).toEqual({ cardId: 'i5', file: 'img/5.jpg', by: 'person' });
    expect((await body(await t.req('GET', '/api/boards/b', t.asUser()))).cover).toEqual({ cardId: 'i5', file: 'img/5.jpg', by: 'person' });
    // Removing a card other than the selected cover has no effect.
    await t.cover('i3', false);
    expect((await t.listed()).cover).toMatchObject({ cardId: 'i5' });
    expect(await body(await t.cover('i5', false))).toEqual({ ok: true, cover: { cardId: 'i2', file: 'img/2.jpg', by: 'agent' } });
  });

  it('refuses a card with no picture, a card or board that does not exist, and a hidden board without ?hidden=1', async () => {
    const t = await setup();
    for (const card of ['s1', 'p1', 'v1']) expect((await t.cover(card, true)).status, card).toBe(400);
    expect((await t.cover('nope', true)).status).toBe(404);
    expect((await t.req('POST', '/api/boards/none/cards/i1/cover', t.asUser(), { on: true })).status).toBe(404);
    expect((await t.req('POST', '/api/hidden', t.asUser(), { scope: 'board', boardId: 'b', hidden: true })).status).toBe(200);
    expect((await t.cover('i1', true)).status).toBe(403);
    expect((await t.cover('i1', true, t.asUser(), '?hidden=1')).status).toBe(200);
  });

  it('logs each pick as board.cover.set, keeps it from agents, and a rebuild and a backup restore keep the cover', async () => {
    const t = await setup();
    await t.cover('i1', true);
    await t.cover('i3', true);
    const log = t.folder.db.prepare("SELECT actor, json_extract(payload, '$.cardId') AS card, json_extract(payload, '$.on') AS on_ FROM events WHERE type = 'board.cover.set' ORDER BY seq").all();
    expect(log.map((e) => [e.card, e.on_])).toEqual([['i1', 1], ['i3', 1]]);
    expect(log.every((e) => e.actor === `user:${t.owner.userId}`)).toBe(true);
    const inbox = (await body(await t.req('GET', '/api/inbox', t.asToken(t.token)))).items as Json[];
    expect(inbox.filter((c) => String(c.kind).includes('cover'))).toEqual([]);

    const rows = (db = t.folder.db): unknown => db.prepare('SELECT owner_id, board_id, card_id, set_at FROM board_covers').all();
    const before = rows();
    expect(before).toEqual([expect.objectContaining({ board_id: 'b', card_id: 'i3' })]);
    reproject(t.folder.db);
    expect(rows()).toEqual(before);

    const dir = tempDir('cover-bk');
    backupDataFolder(t.folder, path.join(dir, 'snap'));
    restoreDataFolder(path.join(dir, 'snap'), path.join(dir, 'restored'));
    const back = openDataFolder(path.join(dir, 'restored'));
    expect(rows(back.db)).toEqual(before);
    back.db.close();
  });
});
