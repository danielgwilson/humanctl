// GET /api/taste-profile scores accessible boards from the owner's answers and comments. Cache each score until the
// board, its votes, its notes or the voter changes so polling the Taste tab recomputes only affected scores.

import { scoreBoard, tasteProfile, type ScoreInput, type Scored, type TasteProfileData } from '@humanctl/api';
import { parseJson, Statements, type J } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import { boardRowHidden, hideState } from './hidden.ts';

const cache = new WeakMap<DatabaseSync, Map<string, { sig: string; input: ScoreInput; scored: Scored }>>();

/** Use the client's answer time when valid. Otherwise use the time the server stored it. */
const when = (t: unknown, stored: unknown): string => (typeof t === 'string' && Number.isFinite(Date.parse(t)) ? new Date(t).toISOString() : String(stored));

/** One board as scoreBoard reads it: its JSON, and one voter's answers and notes (GET /api/boards/{id}/score too). */
export function scoreInputOf(db: DatabaseSync, ownerId: string, r: { board_id?: unknown; title?: unknown; agent?: unknown; origin?: unknown }, voterId: string | null): ScoreInput {
  const q = new Statements(db);
  const id = String(r.board_id);
  const spec = parseJson<J>(q.get('SELECT spec FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, id)?.spec, {});
  const votes = new Map(voterId ? q.all("SELECT card_id, v, t, updated_at FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND v <> ''", ownerId, id, voterId)
    .map((x) => [String(x.card_id), { v: String(x.v), t: when(x.t, x.updated_at) }] as const) : []);
  const notes = new Map(voterId ? q.all("SELECT card_id, pins, t, updated_at FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND pins <> '[]'", ownerId, id, voterId)
    .map((x) => [String(x.card_id), when(x.t, x.updated_at)] as const) : []);
  const origin = parseJson<J | null>(r.origin, null);
  return { id, title: String(r.title), agent: typeof r.agent === 'string' ? r.agent : null, origin, spec, voter: voterId, votes, notes };
}

export function readTasteProfile(db: DatabaseSync, ownerId: string, host: string | null, voterId: string | null, showHidden = false): TasteProfileData {
  const q = new Statements(db);
  let mine = cache.get(db);
  if (!mine) { mine = new Map(); cache.set(db, mine); }
  const h = hideState(db, ownerId);
  // Order boards, areas and hour labels by the voter's latest answer on a current card, falling back to the board's
  // last update. Other voters' answers must not reorder the profile.
  const lastVote = new Map<string, string>();
  for (const x of voterId ? q.all("SELECT v.board_id, v.t, v.updated_at FROM votes v JOIN board_cards c ON c.owner_id = v.owner_id AND c.board_id = v.board_id AND c.card_id = v.card_id WHERE v.owner_id = ? AND v.voter_id = ? AND v.v <> ''", ownerId, voterId) : []) {
    const at = when(x.t, x.updated_at);
    if (at > (lastVote.get(String(x.board_id)) ?? '')) lastVote.set(String(x.board_id), at);
  }
  const rows = q.all('SELECT board_id, title, agent, host, origin, last_seq, updated_at FROM boards WHERE owner_id = ? AND (? IS NULL OR host = ?) ORDER BY board_id', ownerId, host, host)
    .map((r) => ({ r, at: lastVote.get(String(r.board_id)) ?? String(r.updated_at) }))
    .sort((x, y) => y.at.localeCompare(x.at))
    .map((x) => x.r);
  const last = (table: string): Map<string, number> => new Map(voterId
    ? q.all(`SELECT board_id, MAX(doc_v) AS v, COUNT(*) AS n FROM ${table} WHERE owner_id = ? AND voter_id = ? GROUP BY board_id`, ownerId, voterId).map((r) => [String(r.board_id), Number(r.v) * 1e6 + Number(r.n)])
    : []);
  const votesAt = last('votes');
  const notesAt = last('pins'); // card comments include former notes
  const boards = rows.map((r) => {
    const id = String(r.board_id);
    const key = `${ownerId}\u0000${id}`;
    const sig = `${String(r.last_seq)}|${votesAt.get(id) ?? 0}|${notesAt.get(id) ?? 0}|${voterId ?? ''}`;
    let hit = mine.get(key);
    if (!hit || hit.sig !== sig) {
      const input = scoreInputOf(db, ownerId, r, voterId);
      hit = { sig, input, scored: scoreBoard(input) };
      mine.set(key, hit);
    }
    // Include hidden boards in totals and name them only when the caller requests hidden content.
    return { input: hit.input, scored: hit.scored, named: showHidden || !boardRowHidden(h, r) };
  });
  return tasteProfile(boards);
}
