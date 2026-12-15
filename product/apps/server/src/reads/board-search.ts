// The board_text index covers each card's text and each voter's notes. Results name the board and include only the
// viewer's own notes.

import type { DatabaseSync } from 'node:sqlite';

import { Statements } from '@humanctl/db';

import { boardRowHidden, hideState } from './hidden.ts';

export interface BoardHitRow {
  boardId: string; boardTitle: string; kind: 'card' | 'note'; cardId: string; cardTitle: string | null; text: string; hidden?: boolean;
}

/** Each word as a quoted prefix, so a typed "roadm" finds "roadmap" and a query character cannot break the match. */
export const ftsQuery = (q: string): string | null => {
  const words = q.toLowerCase().split(/\s+/).map((w) => w.replace(/"/g, '')).filter(Boolean);
  return words.length ? words.map((w) => `"${w}"*`).join(' ') : null;
};

export function searchBoards(db: DatabaseSync, ownerId: string, host: string | null, voterId: string | null, q: string, showHidden: boolean, limit = 40): BoardHitRow[] {
  const match = ftsQuery(q);
  if (!match) return [];
  const h = hideState(db, ownerId);
  const st = new Statements(db);
  // Over-read, then drop hidden boards and cap: the hidden rule is on the board's origin, not a column.
  const rows = st.all(
    `SELECT t.kind AS kind, t.board_id AS board_id, t.card_id AS card_id, snippet(board_text, 0, '', '', '…', 14) AS text, bm25(board_text) AS rank
     FROM board_text t WHERE board_text MATCH ? AND t.owner_id = ? AND (t.kind = 'card' OR t.voter_id = ?)
     ORDER BY rank LIMIT ?`, match, ownerId, voterId ?? '', limit * 4);
  const out: BoardHitRow[] = [];
  const boards = new Map<string, ReturnType<typeof st.get>>();
  for (const r of rows) {
    const id = String(r.board_id);
    if (!boards.has(id)) boards.set(id, st.get('SELECT * FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, id));
    const b = boards.get(id);
    if (!b || (host !== null && b.host !== host)) continue;
    const hidden = boardRowHidden(h, b);
    if (hidden && !showHidden) continue;
    const card = st.get('SELECT title FROM board_cards WHERE owner_id = ? AND board_id = ? AND card_id = ?', ownerId, id, r.card_id);
    out.push({
      boardId: id, boardTitle: String(b.title), kind: r.kind === 'note' ? 'note' : 'card', cardId: String(r.card_id),
      cardTitle: typeof card?.title === 'string' && card.title ? card.title : null, text: String(r.text), ...(hidden ? { hidden: true } : {}),
    });
    if (out.length >= limit) break;
  }
  return out;
}
