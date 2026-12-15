// Send the page a filter of the owner's hidden posts and asks on every load (@humanctl/api/hidden-filter). The page
// applies it to its cached feed before the fresh feed arrives. Use the same visibility checks as the feed for item
// marks, board marks and source rules.

import type { DatabaseSync } from 'node:sqlite';

import { Statements } from '@humanctl/db';

import { boardRowHidden, hideState, rowHidden } from './hidden.ts';

export function hiddenItemKeys(db: DatabaseSync, ownerId: string): string[] {
  const h = hideState(db, ownerId);
  if (!h.items.size && !h.boards.size && !h.rules.length) return [];
  const q = new Statements(db);
  const rows = [
    ...q.all('SELECT item_key, origin, host, blocks FROM posts WHERE owner_id = ?', ownerId),
    ...q.all('SELECT item_key, origin, host FROM asks WHERE owner_id = ?', ownerId),
  ];
  // A hidden board is in the filter as `board:<id>`, so the page's copy of the board list and of the last-open board
  // never draws one that was hidden since (apps/web/src/lib/boards-copy.ts).
  const boards = q.all('SELECT * FROM boards WHERE owner_id = ?', ownerId).filter((r) => boardRowHidden(h, r)).map((r) => `board:${String(r.board_id)}`);
  return [...rows.filter((r) => rowHidden(h, r)).map((r) => String(r.item_key)), ...boards];
}
