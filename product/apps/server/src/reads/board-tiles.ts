// The Taste grid shows a cover or up to four pictures per board. Previews use the owner's Love and Like answers, so
// only the person receives them through the board list. Include image cards and legacy cards with a file and no
// kind, matching pictureOf in routes/boards.ts. A board without pictures uses its icon.

import type { BoardCover, BoardPreview } from '@humanctl/api';
import { Statements } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

/** One image card, in board order. */
export interface TileCard { id: string; file: string }

export interface Tile { cover: BoardCover | null; preview: BoardPreview }

/**
 * Both preview settings show up to four images. `loves` takes Love then Like in board order and fills free slots
 * with the earliest remaining pictures. `first` takes the first four images.
 */
export function pickPreview(cards: readonly TileCard[], answer: ReadonlyMap<string, string>): BoardPreview {
  const picked: TileCard[] = [];
  for (const v of ['love', 'like']) for (const c of cards) if (picked.length < 4 && answer.get(c.id) === v) picked.push(c);
  for (const c of cards) if (picked.length < 4 && !picked.includes(c)) picked.push(c);
  return { loves: picked.map((c) => c.file), first: cards.slice(0, 4).map((c) => c.file) };
}

/** Use the owner's cover while it has a picture, then try meta.cover from the board, then no cover. */
export function pickCover(cards: readonly TileCard[], mine: string | null, meta: string | null): BoardCover | null {
  const fileOf = (id: string | null): string | null => (id ? cards.find((c) => c.id === id)?.file ?? null : null);
  const m = fileOf(mine);
  if (m) return { cardId: mine!, file: m, by: 'person' };
  const a = fileOf(meta);
  if (a) return { cardId: meta!, file: a, by: 'agent' };
  return null;
}

/** Build tiles from the owner's votes for one or all boards in a fixed number of queries. */
export function boardTiles(db: DatabaseSync, ownerId: string, voterId: string | null, boardId?: string): Map<string, Tile> {
  const q = new Statements(db);
  const one = boardId ?? null;
  const cards = new Map<string, TileCard[]>();
  for (const r of q.all(`SELECT board_id, card_id, image FROM board_cards WHERE owner_id = ? AND (? IS NULL OR board_id = ?) AND (kind IS NULL OR kind = 'image') AND image IS NOT NULL AND image != ''
    ORDER BY board_id, position, card_id`, ownerId, one, one)) {
    const list = cards.get(String(r.board_id)) ?? [];
    list.push({ id: String(r.card_id), file: String(r.image) });
    cards.set(String(r.board_id), list);
  }
  const answers = new Map<string, Map<string, string>>();
  if (voterId) {
    for (const r of q.all(`SELECT board_id, card_id, v FROM votes WHERE owner_id = ? AND voter_id = ? AND (? IS NULL OR board_id = ?) AND v IN ('love', 'like')`, ownerId, voterId, one, one)) {
      const m = answers.get(String(r.board_id)) ?? new Map<string, string>();
      m.set(String(r.card_id), String(r.v));
      answers.set(String(r.board_id), m);
    }
  }
  const mine = new Map(q.all('SELECT board_id, card_id FROM board_covers WHERE owner_id = ? AND (? IS NULL OR board_id = ?)', ownerId, one, one).map((r) => [String(r.board_id), String(r.card_id)]));
  const out = new Map<string, Tile>();
  for (const r of q.all(`SELECT board_id, CASE WHEN json_valid(spec) THEN json_extract(spec, '$.meta.cover') END AS cover FROM boards WHERE owner_id = ? AND (? IS NULL OR board_id = ?)`, ownerId, one, one)) {
    const id = String(r.board_id);
    const list = cards.get(id) ?? [];
    out.set(id, { cover: pickCover(list, mine.get(id) ?? null, typeof r.cover === 'string' ? r.cover : null), preview: pickPreview(list, answers.get(id) ?? new Map()) });
  }
  return out;
}

/** The boards with their tiles: for the person's read only. */
export function withTiles<T extends { boardId: string }>(db: DatabaseSync, ownerId: string, voterId: string | null, boards: T[]): (T & Partial<Tile>)[] {
  const tiles = boardTiles(db, ownerId, voterId);
  return boards.map((b) => ({ ...b, ...tiles.get(b.boardId) }));
}
