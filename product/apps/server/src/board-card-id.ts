// The feed card's post id and workspace for a board.

import { Statements, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

/** The id a new board card gets. */
export const boardCardId = (boardId: string): string => `board-${boardId}`;

// Cards made before the rename have the post id deck-<board> (and workspace decks) in posts. Those rows stay and are found by this id.
const OLD_CARD_ID_PREFIX = 'deck-';

/** The board's existing feed card (its post id and row), the current id first, else the old one; null when it has none. */
export function findBoardCard(db: DatabaseSync, ownerId: unknown, host: string, boardId: string, columns: string): { id: string; row: Row } | null {
  const q = new Statements(db);
  for (const id of [boardCardId(boardId), `${OLD_CARD_ID_PREFIX}${boardId}`]) {
    const row = q.get(`SELECT ${columns} FROM posts WHERE owner_id = ? AND host = ? AND post_id = ? AND kind = 'post' ORDER BY created_at LIMIT 1`, ownerId, host, id);
    if (row) return { id, row };
  }
  return null;
}
