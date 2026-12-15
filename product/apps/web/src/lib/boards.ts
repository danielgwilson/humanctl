// The Taste list's rows: a board summary from the server, as the registry's board list draws it. The board itself
// (its judges, faces and votes) is packages/board.

import { hueOf } from '@humanctl/ui/ios/avatar-tile';
import type { BoardListRow } from '@humanctl/ui/blocks/board-list';
import type { BoardTile } from '@humanctl/ui/blocks/board-tiles';
import { boardFileUrl } from '@humanctl/board/faces';

import type { BoardTilesShow } from './appearance';
import type { BoardSummary } from './api';
import { plural, when } from './time';

/** Summarize card changes after a board update, for example "5 new cards" or "3 cards changed". */
export function changeWords(b: Pick<BoardSummary, 'fresh' | 'change'>): string {
  const c = b.fresh === 'updated' ? b.change : null;
  if (!c) return '';
  if (c.added) return plural(c.added, 'new card');
  if (c.changed) return `${plural(c.changed, 'card')} changed`;
  return c.removed ? `${plural(c.removed, 'card')} removed` : 'Sections changed';
}

/** Lead with the current round, indicate when another round follows, and show progress for the open round. */
export function boardRow(b: BoardSummary, now: Date = new Date()): BoardListRow {
  const left = Math.max(0, b.waiting);
  const open = Math.max(0, b.cards - b.later);
  const w = b.lastVoteAt ? when(b.lastVoteAt, now) : '';
  const rounds = b.sittings > 1 && (left > 0 || b.later > 0);
  const round = rounds ? `Round ${b.sitting}${left ? ` of ${b.sittings}` : ' done'}` : '';
  const state = rounds ? (left ? `${left} to go` : `${b.later} more`)
    : !b.voted ? 'Not started' : left ? `${left} to go` : b.voted < b.cards ? `${b.voted} voted` : 'Done';
  const last = w ? `last vote ${w === 'Now' || w === 'Yesterday' ? w.toLowerCase() : w}` : '';
  const done = open && b.voted ? open - left : 0;
  return {
    id: b.boardId,
    title: b.title,
    ...(changeWords(b) ? { change: changeWords(b) } : {}),
    facts: [b.archived ? 'Archived' : '', round || plural(b.cards, 'card'), state, last].filter(Boolean).join(' · '),
    progress: { done, total: open, label: `${open - left} of ${open} voted` },
    // Color the tile by repository even when --project gives the board a different project name.
    hue: hueOf(b.repo ?? ''),
  };
}

/** Show the board creation date under its tile, including the year for older boards. */
export const tileDay = (iso: string, now: Date = new Date()): string => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
};

/**
 * A Taste tile uses the cover or up to four pictures in the configured order. With no pictures it uses
 * the board's own tile. Include the vote count and creation date. Request hidden images with ?hidden=1.
 */
export function boardTile(b: BoardSummary, show: BoardTilesShow, now: Date = new Date()): BoardTile {
  const url = (file: string): string => `${boardFileUrl(b.boardId, file)}${b.hidden ? '?hidden=1' : ''}`;
  const pictures = (show === 'first' ? b.preview?.first : b.preview?.loves) ?? [];
  const day = tileDay(b.createdAt, now);
  return {
    id: b.boardId,
    title: b.title,
    line: [`${b.voted.toLocaleString('en-US')} of ${b.cards.toLocaleString('en-US')} voted`, day].filter(Boolean),
    hue: hueOf(b.repo ?? ''),
    ...(b.cover ? { cover: url(b.cover.file) } : {}),
    pictures: pictures.map(url),
  };
}

/**
 * Boards with the same BoardSummary.group share a row. Use the first board's title, falling back to
 * the oldest visible board, add up open rounds and list boards oldest first. A single visible board
 * keeps its own row even if filtering hid the rest. Label a part with the group title by its number
 * instead, for example "Part 2".
 */
export function groupedRows(boards: readonly BoardSummary[], now: Date = new Date()): BoardListRow[] {
  const keyOf = (b: BoardSummary): string => b.group ?? b.boardId;
  const members = new Map<string, BoardSummary[]>();
  for (const b of boards) members.set(keyOf(b), [...(members.get(keyOf(b)) ?? []), b]);
  const out: BoardListRow[] = [];
  const seen = new Set<string>();
  for (const b of boards) {
    const key = keyOf(b);
    if (seen.has(key)) continue;
    seen.add(key);
    const all = members.get(key)!;
    if (all.length === 1) { out.push(boardRow(b, now)); continue; }
    const parts = [...all].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
    const lead = parts.find((x) => x.boardId === key) ?? parts[0]!;
    const rows = parts.map((x, i) => { const r = boardRow(x, now); return x.title === lead.title ? { ...r, title: `Part ${i + 1}` } : r; });
    const total = rows.reduce((n, r) => n + (r.progress?.total ?? 0), 0);
    const done = rows.reduce((n, r) => n + (r.progress?.done ?? 0), 0);
    const togo = parts.reduce((n, x) => n + Math.max(0, x.waiting) + Math.max(0, x.later), 0);
    const last = parts.reduce((m, x) => (x.lastVoteAt && x.lastVoteAt > m ? x.lastVoteAt : m), '');
    const w = last ? when(last, now) : '';
    const change = parts.map((x) => changeWords(x)).find(Boolean);
    out.push({
      id: key,
      title: lead.title,
      ...(change ? { change } : {}),
      facts: [plural(parts.length, 'part'), togo ? `${togo} to go` : 'Done', w ? `last vote ${w === 'Now' || w === 'Yesterday' ? w.toLowerCase() : w}` : ''].filter(Boolean).join(' · '),
      progress: { done, total, label: `${done} of ${total} voted` },
      hue: hueOf(lead.repo ?? ''),
      parts: rows,
    });
  }
  return out;
}
