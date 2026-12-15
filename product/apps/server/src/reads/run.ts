// POST /api/taste-run plans a run across visible boards with unanswered cards in their open round. When the caller
// requests hidden boards, mark each of their stints as hidden.

import { planRun, runSections, type RunBoard, type RunMemory, type RunPlan } from '@humanctl/api';
import { parseJson, Statements, type J } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import { listBoards } from './boards.ts';

export interface RunAnswer { run: RunPlan; after: { boardId: string; title: string; waiting: number } | null }

type Summary = ReturnType<typeof listBoards>[number];

/** The boards the planner deals from: each listed board with cards to answer in its open round. */
function runBoards(db: DatabaseSync, ownerId: string, voterId: string | null, shown: Summary[]): RunBoard[] {
  const q = new Statements(db);
  const boards: RunBoard[] = [];
  for (const d of shown) {
    if (!(d.waiting > 0)) continue;
    const spec = parseJson<J>(q.get('SELECT spec FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, d.boardId)?.spec, {});
    const sitting = new Map(q.all('SELECT card_id, sitting FROM board_cards WHERE owner_id = ? AND board_id = ?', ownerId, d.boardId).map((r) => [String(r.card_id), Number(r.sitting) || 1] as const));
    const answered = new Set(voterId ? q.all("SELECT card_id FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND v <> ''", ownerId, d.boardId, voterId).map((r) => String(r.card_id)) : []);
    const sections = runSections(spec, sitting, d.sitting, answered);
    if (sections.length) boards.push({ id: d.boardId, title: d.title, project: d.project, updatedAt: d.updatedAt, lastVoteAt: d.lastVoteAt, voted: d.voted, sections, ...('hidden' in d && d.hidden ? { hidden: true } : {}) });
  }
  return boards;
}

export function readRun(db: DatabaseSync, ownerId: string, host: string | null, voterId: string | null, mem: RunMemory, limit: number, after: string | null, showHidden = false): RunAnswer {
  const shown = listBoards(db, ownerId, host, voterId, showHidden).filter((b) => !b.archived); // exclude archived boards from every run
  const run = planRun(runBoards(db, ownerId, voterId, shown), mem, limit);
  // `after` identifies the board just played so the response can report its remaining unanswered cards.
  const a = after ? shown.find((d) => d.boardId === after) : undefined;
  return { run, after: a ? { boardId: a.boardId, title: a.title, waiting: a.waiting } : null };
}

/**
 * A queue entry reports what remains to answer in the open round. The repo determines the color. With ?hidden=1,
 * hidden boards carry the hidden flag.
 */
export interface QueueRow { id: string; title: string; url: string; waiting: number; cards: number; voted: number; round: number; rounds: number; repo: string | null; hidden?: true }

/**
 * Alternate between started boards closest to completion and untouched boards ordered newest first.
 */
export function queueRows(list: Summary[]): QueueRow[] {
  const open = list.filter((d) => d.waiting > 0);
  const started = open.filter((d) => d.voted > 0).sort((a, b) => a.waiting - b.waiting || (b.lastVoteAt ?? '').localeCompare(a.lastVoteAt ?? '') || a.boardId.localeCompare(b.boardId));
  const fresh = open.filter((d) => !d.voted).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.boardId.localeCompare(b.boardId));
  const turns: Summary[] = [];
  for (let i = 0; i < Math.max(started.length, fresh.length); i++) { if (started[i]) turns.push(started[i]!); if (fresh[i]) turns.push(fresh[i]!); }
  // Keep the trailing slash in board URLs for compatibility.
  return turns.map((d) => ({
    id: d.boardId, title: d.title, url: `/taste/${encodeURIComponent(d.boardId)}/`, waiting: d.waiting, cards: d.cards, voted: d.voted, round: d.sitting, rounds: d.sittings,
    repo: d.repo ?? null, ...('hidden' in d && d.hidden ? { hidden: true as const } : {}),
  }));
}

/**
 * GET /api/taste-queue returns the queue and the next `limit` stints. Both use the same visible boards and include
 * hidden boards when showHidden is set.
 */
export function readQueue(db: DatabaseSync, ownerId: string, host: string | null, voterId: string | null, limit: number, showHidden: boolean): { queue: QueueRow[]; run: RunPlan } {
  const shown = listBoards(db, ownerId, host, voterId, showHidden).filter((b) => !b.archived); // exclude archived boards from the queue and run
  return { queue: queueRows(shown), run: planRun(runBoards(db, ownerId, voterId, shown), {}, limit) };
}
