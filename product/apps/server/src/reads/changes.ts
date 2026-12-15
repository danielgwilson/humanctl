// Map events to changes for the live stream, inbox and CLI feed follow (packages/api changes.ts). Reading the log
// gives a reconnect or a restart the same changes as the live stream.

import type { Change } from '@humanctl/api';
import { parseJson, Statements, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import { findBoardCard } from '../board-card-id.ts';
import type { Actor } from '../context.ts';
import { boardRowHidden, hideState, rowHidden, type HideState } from './hidden.ts';

type J = Record<string, unknown>;
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
const ITEM_TYPES = new Set(['post', 'note', 'ask', 'artifact']);

/**
 * The inbox reports a person's replies, reactions, answers, closures, acknowledgments, marks, board votes and notes.
 * Exclude closures made by agents.
 */
export const HUMAN_TYPES = ['reply.add', 'reaction.set', 'post.answer', 'ask.answer', 'ask.close', 'post.seen', 'mark.set', 'vote.set', 'board_note.set', 'board.log'] as const;

/** Describe a pin using x and y coordinates from 0 to 1 relative to the upper left. */
export function pinWhere(x: unknown, y: unknown): string {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return '';
  const row = y < 1 / 3 ? 'upper' : y < 2 / 3 ? 'middle' : 'lower';
  const col = x < 1 / 3 ? 'left' : x < 2 / 3 ? 'center' : 'right';
  return row === 'middle' && col === 'center' ? 'center' : `${row} ${col}`;
}

/** The agent session an item's origin names: the harness's own id, else --session / HUMANCTL_SESSION. */
function sessionOf(origin: unknown): string | undefined {
  const o = parseJson<J>(origin, {});
  return str(o.harnessSession, 128) ?? str(o.session, 128);
}

/**
 * Associate votes, notes and pins with the board's feed post so each folder's inbox shows votes on its own boards.
 * Look up board-<board> or the legacy deck-<board> on the board's host. Leave the item unset for a board without a
 * feed post.
 */
function boardItem(db: DatabaseSync, ownerId: unknown, boardId: string): Change['item'] | undefined {
  const q = new Statements(db);
  const host = q.get('SELECT host FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, boardId)?.host;
  if (typeof host !== 'string') return undefined;
  const found = findBoardCard(db, ownerId, host, boardId, 'workspace, origin');
  if (!found) return undefined;
  const card = found.row;
  const session = sessionOf(card.origin);
  return { type: 'post', host, workspace: String(card.workspace), id: found.id, ...(session ? { session } : {}) };
}

/** One event row as a change; null for an event an agent has no use for (tokens, voters, board logs). */
export function changeOf(db: DatabaseSync, ev: Row, q = new Statements(db)): Change | null {
  const p = parseJson<J>(ev.payload, {});
  const type = String(ev.type);
  const human = String(ev.actor).startsWith('user:');
  const c: Change = { seq: Number(ev.seq), ts: String(ev.created_at), kind: type, human, id: String(ev.id) };
  const it = p.item as J | undefined;
  if (it && ITEM_TYPES.has(String(it.type))) c.item = { type: it.type as 'post' | 'note' | 'ask' | 'artifact', host: String(it.host), workspace: String(it.workspace), id: String(it.id) };
  switch (type) {
    case 'reply.add': {
      const t = str(p.text, 4000);
      if (t) c.text = t;
      // A voice reply includes its transcript and a link to /api/voice/<id>.
      const v = p.voice && typeof p.voice === 'object' ? p.voice as J : null;
      if (human && v && typeof v.id === 'string' && typeof v.seconds === 'number') c.voice = { id: v.id, seconds: v.seconds };
      break;
    }
    case 'post.answer': case 'ask.answer': {
      // A reopen clears an answer that held at the time. A conflict never held, even if its text matched.
      const outcome = q.get('SELECT outcome FROM answers WHERE owner_id = ? AND answer_id = ?', ev.owner_id, ev.id)?.outcome;
      if (outcome !== 'held' && outcome !== 'cleared') return null;
      const ch = str(p.choiceId, 64); const n = str(p.note, 2000);
      if (ch) c.choice = ch;
      if (n) c.text = n;
      break;
    }
    case 'post.seen': if (p.on === false) c.on = false; break;
    case 'reaction.set': { const e = str(p.emoji, 16); if (e) c.emoji = e; c.on = p.on !== false; break; }
    case 'post.close': case 'ask.close': {
      c.status = String(p.status ?? 'closed');
      const ch = str(p.proceededWith, 64); const n = str(p.note, 2000);
      if (ch) c.choice = ch;
      if (n) c.text = n;
      break;
    }
    case 'mark.set': {
      c.mark = String(p.mark);
      c.on = p.on !== false;
      const u = str(p.until, 40);
      if (u && c.on) c.until = u;
      break;
    }
    case 'vote.set': case 'board_note.set': {
      const d = (p.data ?? {}) as J;
      const card = String(p.cardId);
      const n = new Statements(db).get('SELECT n FROM board_cards WHERE owner_id = ? AND board_id = ? AND card_id = ?', ev.owner_id, p.boardId, card)?.n;
      // Report both a cleared vote and an undo that restores a previous answer as an undo action.
      const action = type === 'vote.set' ? (p.op === 'delete' ? 'clear' : d.v && d.undo !== true ? 'vote' : 'undo') : 'note';
      c.vote = { board: String(p.boardId), card, ...(typeof n === 'number' ? { n } : {}), ...(type === 'vote.set' ? { v: String(d.v ?? '') } : {}), ...(typeof d.prev === 'string' && d.prev ? { prev: d.prev } : {}), action };
      if (type === 'board_note.set') { const t = str(d.text, 4000); if (t) c.text = t; }
      const item = boardItem(db, ev.owner_id, String(p.boardId));
      if (item) c.item = item;
      break;
    }
    case 'board.log': {
      // Describe added, edited or removed pins as card notes with the pin number and location. Ignore moves and log
      // entries that duplicate vote.set or board_note.set.
      const d = (p.data ?? {}) as J;
      if (d.action !== 'pin' || d.op === 'move') return null;
      const pin = typeof d.pin === 'number' ? d.pin : undefined;
      const where = pinWhere(d.x, d.y);
      c.kind = 'pin.set';
      c.text = `pin ${pin ?? '?'}${where ? ` (${where})` : ''}${d.op === 'remove' ? ' removed' : `: ${str(d.text, 2000) ?? ''}`}`;
      c.vote = { board: String(p.boardId), card: String(d.item), ...(typeof d.n === 'number' ? { n: d.n } : {}), ...(typeof d.v === 'string' && d.v ? { v: d.v } : {}), action: 'pin', ...(pin !== undefined ? { pin } : {}) };
      // Use the board's feed post so agents can match changes by the same item key.
      const item = boardItem(db, ev.owner_id, String(p.boardId));
      if (item) c.item = item;
      break;
    }
    case 'post.put': case 'note.put': case 'ask.put': case 'artifact.put': case 'board.put': case 'hide.set': break;
    default: return null;
  }
  if (!c.item && !c.vote && type !== 'board.put') return null;
  // Report a post with a choices block as an ask to preserve the CLI's item type.
  if (c.item?.type === 'post') {
    const row = new Statements(db).get('SELECT blocks, origin FROM posts WHERE owner_id = ? AND item_key = ?', ev.owner_id, `post:${c.item.host}/${c.item.workspace}/${c.item.id}`);
    const blocks = parseJson<unknown[]>(row?.blocks, []);
    if (Array.isArray(blocks) && blocks.some((b) => (b as J | null)?.type === 'choices')) c.item.ask = true;
    const session = sessionOf(row?.origin);
    if (session) c.item.session = session;
  }
  return c;
}

/** The host a change is about: its item's, or the board's. */
function hostOf(db: DatabaseSync, ownerId: string, c: Change, boardId: string | undefined): string | null {
  if (c.item) return c.item.host;
  if (!boardId) return null;
  const b = new Statements(db).get('SELECT host FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, boardId);
  return typeof b?.host === 'string' ? b.host : null;
}

/**
 * A person receives changes to visible items. A token receives changes only for items and boards on its own host,
 * including hidden ones (reads/board-access.ts).
 */
export function visibleTo(db: DatabaseSync, a: Actor, c: Change, boardId: string | undefined, hidden: () => HideState): boolean {
  if (a.kind === 'token') return hostOf(db, a.ownerId, c, boardId) === a.host && (boardId !== undefined || Boolean(c.item));
  const q = new Statements(db);
  if (boardId) {
    const b = q.get('SELECT * FROM boards WHERE owner_id = ? AND board_id = ?', a.ownerId, boardId);
    return !b || !boardRowHidden(hidden(), b);
  }
  if (!c.item) return a.kind === 'user';
  const table = c.item.type === 'ask' ? 'asks' : c.item.type === 'artifact' ? null : 'posts';
  const row = table ? q.get(`SELECT * FROM ${table} WHERE owner_id = ? AND item_key = ?`, a.ownerId, `${c.item.type}:${c.item.host}/${c.item.workspace}/${c.item.id}`) : undefined;
  return !row || !rowHidden(hidden(), row);
}

/** The board an event names, if any. */
export const boardOf = (ev: Row): string | undefined => {
  const b = parseJson<J>(ev.payload, {}).boardId;
  return typeof b === 'string' ? b : undefined;
};

/** Changes after `afterSeq` the actor may hear, oldest first, at most `max` (one more tells the caller it was cut). */
export function changesAfter(db: DatabaseSync, a: Actor, afterSeq: number, max: number, opts: { types?: readonly string[]; sinceTs?: string; host?: string; uptoSeq?: number } = {}): Change[] {
  const q = new Statements(db);
  const types = opts.types ?? null;
  const rows = q.all(`SELECT seq, id, type, owner_id, actor, created_at, payload FROM events WHERE owner_id = ? AND seq > ? AND seq <= ? AND (? IS NULL OR created_at > ?)${types ? ` AND type IN (${types.map(() => '?').join(', ')})` : ''} ORDER BY seq`,
    a.ownerId, afterSeq, opts.uptoSeq ?? Number.MAX_SAFE_INTEGER, opts.sinceTs ?? null, opts.sinceTs ?? null, ...(types ?? []));
  let h: HideState | null = null;
  const hidden = (): HideState => (h ??= hideState(db, a.ownerId));
  const out: Change[] = [];
  for (const ev of rows) {
    const c = changeOf(db, ev, q);
    if (!c) continue;
    if (opts.types && !c.human) continue;
    const board = boardOf(ev);
    if (opts.host && hostOf(db, a.ownerId, c, board) !== opts.host) continue;
    if (!visibleTo(db, a, c, board, hidden)) continue;
    out.push(c);
    if (out.length > max) break;
  }
  return out;
}

/** The newest seq of an owner's events. */
export const topSeq = (db: DatabaseSync, ownerId: string): number => Number(new Statements(db).get('SELECT MAX(seq) AS s FROM events WHERE owner_id = ?', ownerId)?.s ?? 0);
