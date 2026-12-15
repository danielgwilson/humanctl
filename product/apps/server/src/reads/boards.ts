// Boards and votes, read from the projections and shaped as the API's views.

import { boardFresh, judgeAnswers, votableCards, type NoteView, type PinsView, type VoteView } from '@humanctl/api';
import { parseJson, Statements, voterFor, type J, type Row } from '@humanctl/db';

import { boardRowHidden, hideState } from './hidden.ts';
import type { DatabaseSync } from 'node:sqlite';

const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function getBoardRow(db: DatabaseSync, ownerId: string, boardId: string): Row | undefined {
  return new Statements(db).get('SELECT * FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, boardId);
}

/** The owner's voter slug: whose votes a board shows and an agent waits for. */
export const ownerVoter = (db: DatabaseSync, ownerId: string): string | null => voterFor(db, ownerId);

export function voteView(r: Row): VoteView {
  return { boardId: String(r.board_id), cardId: String(r.card_id), voterId: String(r.voter_id), v: String(r.v), prev: s(r.prev), n: typeof r.n === 'number' ? r.n : null, at: String(r.updated_at), seq: Number(r.doc_v) };
}

export function votesFor(db: DatabaseSync, ownerId: string, boardId: string, voterId: string | null): VoteView[] {
  if (!voterId) return [];
  const rows = new Statements(db).all(`SELECT v.* FROM votes v LEFT JOIN board_cards c ON c.owner_id = v.owner_id AND c.board_id = v.board_id AND c.card_id = v.card_id
    WHERE v.owner_id = ? AND v.board_id = ? AND v.voter_id = ? ORDER BY c.position, v.card_id`, ownerId, boardId, voterId);
  return rows.map(voteView);
}

export function noteView(r: Row): NoteView {
  return { boardId: String(r.board_id), cardId: String(r.card_id), voterId: String(r.voter_id), text: String(r.text), at: String(r.updated_at) };
}

export function notesFor(db: DatabaseSync, ownerId: string, boardId: string, voterId: string | null): NoteView[] {
  if (!voterId) return [];
  return new Statements(db).all('SELECT * FROM board_notes WHERE owner_id = ? AND board_id = ? AND voter_id = ? ORDER BY card_id', ownerId, boardId, voterId).map(noteView);
}

/**
 * Determine the current round from meta.sitting or a later round opened by the voter. Count all rounds, unanswered
 * cards in the current round and cards in later rounds.
 */
export interface Rounds { sitting: number; sittings: number; waiting: number; later: number; next: { sitting: number; cards: number } | null }

export function roundsOf(r: Row, cards: Array<{ id: string; sitting: number }>, voted: Set<string>): Rounds {
  const built = Number(r.sitting) || 1;
  const sitting = Math.max(built, Number(r.open_sitting) || 0);
  const sittings = Math.max(built, ...cards.map((c) => c.sitting));
  const nextCards = cards.filter((c) => c.sitting === sitting + 1).length;
  return {
    sitting, sittings,
    waiting: cards.filter((c) => c.sitting === sitting && !voted.has(c.id)).length,
    later: cards.filter((c) => c.sitting > sitting).length,
    next: nextCards ? { sitting: sitting + 1, cards: nextCards } : null,
  };
}

type PinRow = PinsView['pins'][number];
const isPin = (p: unknown): p is PinRow => !!p && typeof p === 'object' && typeof (p as PinRow).n === 'number' && (p as PinRow).n > 0
  && (((p as PinRow).x === undefined && (p as PinRow).y === undefined) || (typeof (p as PinRow).x === 'number' && typeof (p as PinRow).y === 'number'));

export function pinsView(r: Row): PinsView {
  const pins = parseJson<unknown[]>(r.pins, []).filter(isPin).map((p) => ({ n: p.n, ...(p.x !== undefined && p.y !== undefined ? { x: p.x, y: p.y } : {}), text: typeof p.text === 'string' ? p.text : '', t: typeof p.t === 'string' ? p.t : '' }));
  return { boardId: String(r.board_id), cardId: String(r.card_id), voterId: String(r.voter_id), pins, file: s(r.file), at: String(r.updated_at) };
}

/** The voter's pins on each card of a board (board.template.html pinsOf :1829). */
export function pinsFor(db: DatabaseSync, ownerId: string, boardId: string, voterId: string | null): PinsView[] {
  if (!voterId) return [];
  return new Statements(db).all('SELECT * FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ? ORDER BY card_id', ownerId, boardId, voterId).map(pinsView);
}

/** The first board of a board's group: the board it points at, followed up while that board points on, so a group stays one level. Null for a board that stands alone and for the first board itself. */
export function groupOf(db: DatabaseSync, ownerId: string, boardId: string): string | null {
  const q = new Statements(db);
  let at = boardId;
  for (let i = 0; i < 8; i += 1) {
    const up = q.get('SELECT first_board_id FROM board_groups WHERE owner_id = ? AND board_id = ?', ownerId, at);
    if (!up) break;
    at = String(up.first_board_id);
    if (at === boardId) return null;
  }
  return at === boardId ? null : at;
}

export function boardSummary(db: DatabaseSync, r: Row, voterId: string | null) {
  const q = new Statements(db);
  const cards = q.all('SELECT card_id, sitting FROM board_cards WHERE owner_id = ? AND board_id = ? ORDER BY position', r.owner_id, r.board_id)
    .map((c) => ({ id: String(c.card_id), sitting: Number(c.sitting) || 1 }));
  // Count votes only for cards in the current build.
  const rows = voterId ? q.all(`SELECT v.card_id, v.updated_at FROM votes v JOIN board_cards c ON c.owner_id = v.owner_id AND c.board_id = v.board_id AND c.card_id = v.card_id
    WHERE v.owner_id = ? AND v.board_id = ? AND v.voter_id = ? AND v.v <> ''`, r.owner_id, r.board_id, voterId) : [];
  const voted = new Set(rows.map((x) => String(x.card_id)));
  const last = rows.reduce((m, x) => (String(x.updated_at) > m ? String(x.updated_at) : m), '');
  const origin = parseJson<J>(r.origin, {});
  const rounds = roundsOf(r, cards, voted);
  const ch = parseJson<J | null>(r.change, null);
  const change = ch && typeof ch.at === 'string'
    ? { at: ch.at, added: Number(ch.added) || 0, changed: Number(ch.changed) || 0, removed: Number(ch.removed) || 0, sections: Number(ch.sections) || 0 } : null;
  const openedAt = s(r.opened_at);
  // Without a metadata row, the board is unarchived and has no tags or project of its own.
  const mark = q.get('SELECT archived_at, tags, project FROM board_marks WHERE owner_id = ? AND board_id = ?', r.owner_id, r.board_id);
  const projectSet = s(mark?.project);
  return {
    boardId: String(r.board_id), title: String(r.title), summary: s(r.summary), host: s(r.host), agent: s(r.agent),
    cards: Number(r.cards), voted: voted.size, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    group: groupOf(db, String(r.owner_id), String(r.board_id)),
    project: projectSet ?? s(origin.project) ?? s(origin.repo), projectSet, tags: parseJson<unknown[]>(mark?.tags, []).filter((t): t is string => typeof t === 'string'), archived: s(mark?.archived_at) !== null, repo: s(origin.repo), session: s(origin.session), lastVoteAt: last || null,
    sitting: rounds.sitting, sittings: rounds.sittings, waiting: rounds.waiting, later: rounds.later,
    fresh: boardFresh({ cards: Number(r.cards), voted: voted.size, lastVoteAt: last || null, openedAt, change }), change, openedAt,
  };
}

/**
 * Return each predictor's latest pick and reason per card in the order predictors first sealed a call. Include
 * predictions from board uploads and the predictions endpoint. Voters with their own predictions see only those,
 * matching the board engine's callFor.
 */
export function predictionsFor(db: DatabaseSync, ownerId: string, boardId: string, voterId: string | null, spec: J = {}): Array<{ predictor: string; calls: Record<string, { v: string; why?: string }> }> {
  const rows = new Statements(db).all(`SELECT card_id, predictor, voter_id, pick, why FROM predictions WHERE owner_id = ? AND board_id = ? AND (voter_id = '' OR voter_id = ?) ORDER BY sealed_at, seq`, ownerId, boardId, voterId ?? '');
  const own = voterId !== null && rows.some((x) => x.voter_id === voterId);
  // The shared set is for the voters meta.callsFor names, when it names any (engine callsAllowed, board.template.html:1262).
  const meta = spec.meta && typeof spec.meta === 'object' ? spec.meta as J : {};
  const callsFor = Array.isArray(meta.callsFor) ? meta.callsFor.filter((x): x is string => typeof x === 'string') : [];
  if (!own && callsFor.length && !(voterId && callsFor.includes(voterId))) return [];
  const out = new Map<string, Record<string, { v: string; why?: string }>>();
  for (const x of rows) {
    if ((own ? x.voter_id !== voterId : x.voter_id !== '')) continue;
    const card = String(x.card_id);
    const set = out.get(String(x.predictor)) ?? {};
    set[card] = { v: String(x.pick), ...(typeof x.why === 'string' && x.why ? { why: x.why } : {}) };
    out.set(String(x.predictor), set);
  }
  return [...out].map(([predictor, calls]) => ({ predictor, calls }));
}

export function boardView(db: DatabaseSync, r: Row, voterId: string | null) {
  const spec = parseJson<J>(r.spec, {});
  const votes = new Map(votesFor(db, String(r.owner_id), String(r.board_id), voterId).map((v) => [v.cardId, v.v]));
  const pins = new Map(pinsFor(db, String(r.owner_id), String(r.board_id), voterId).map((p) => [p.cardId, p.pins]));
  // Keep `note` for older agents for one release. It contains the card's top-level comments in the order written.
  const notes = new Map([...pins].map(([card, list]) => [card, list.filter((p) => p.x === undefined).map((p) => p.text).join('\n\n')] as const));
  const times = new Map(voterId ? new Statements(db).all(`SELECT card_id, t FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND v <> '' AND t IS NOT NULL AND (src IS NULL OR src <> 'carried')`, r.owner_id, r.board_id, voterId)
    .map((x) => [String(x.card_id), String(x.t)] as const) : []);
  // The key of the write that set each vote, when it carried one (routes/boards.ts vote).
  const wids = new Map(voterId ? new Statements(db).all(`SELECT card_id, data FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ?`, r.owner_id, r.board_id, voterId)
    .flatMap((x) => { const w = parseJson<J>(String(x.data ?? ''), {}).wid; return typeof w === 'string' ? [[String(x.card_id), w] as const] : []; }) : []);
  const cardList = votableCards(spec).map((c) => ({
    id: c.id, n: c.n, judge: c.judge, answers: judgeAnswers(spec, c.judge), title: c.title, sitting: c.sitting, vote: votes.get(c.id) || null, note: notes.get(c.id) || null, pins: pins.get(c.id) ?? [], votedAt: votes.get(c.id) ? (times.get(c.id) ?? null) : null, writeId: wids.get(c.id) ?? null,
  }));
  return {
    ...boardSummary(db, r, voterId),
    next: roundsOf(r, cardList, new Set(cardList.filter((c) => c.vote).map((c) => c.id))).next,
    voterId,
    cardList,
    spec,
    predictions: predictionsFor(db, String(r.owner_id), String(r.board_id), voterId, spec),
  };
}

/** Hidden boards (their own mark, else their source's rule: reads/hidden.ts) stay off the list and its badge. */
export function listBoards(db: DatabaseSync, ownerId: string, host: string | null, voterId: string | null, showHidden = false) {
  const h = hideState(db, ownerId);
  // Include hidden boards with a hidden flag when the caller requests ?hidden=1.
  const rows = new Statements(db).all('SELECT * FROM boards WHERE owner_id = ? AND (? IS NULL OR host = ?) ORDER BY updated_at DESC, board_id', ownerId, host, host)
    .filter((r) => showHidden || !boardRowHidden(h, r));
  // Sort newest first by last vote, falling back to the last update.
  return rows.map((r) => (boardRowHidden(h, r) ? { ...boardSummary(db, r, voterId), hidden: true } : boardSummary(db, r, voterId))).sort((a, b) => (b.lastVoteAt ?? b.updatedAt).localeCompare(a.lastVoteAt ?? a.updatedAt));
}

export const isHiddenBoard = (db: DatabaseSync, ownerId: string, r: Row): boolean => boardRowHidden(hideState(db, ownerId), r);
