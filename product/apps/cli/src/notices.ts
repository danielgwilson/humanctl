// feed follow --notices: the person's changes grouped by item and debounced into one short line per item.
// Pure: the caller passes the clock (ms) to every call, so tests need no sleeping.
//
// An item with pending activity is due when it has been quiet for `quietMs`, or, while activity keeps coming, when
// `everyMs` has passed since its last notice (since its first activity, before any notice). Counts of replies,
// notes and answers are of what happened since the item's last notice; "cards voted" is the board's current total.

import { BoardId, type Change } from '@humanctl/api';

import { threadKey } from './thread-key.ts';

export interface NoticeOptions { quietMs: number; everyMs: number; includeVotes?: boolean }

export interface Notice {
  /** The stored kind. A post with choices displays as an ask but still reads as a post. */
  kind: string;
  ask?: true;
  id: string;
  host: string | null;
  workspace: string | null;
  counts: { replies: number; reactions: number; answers: number; votes: number; notes: number; cardsVoted: number };
  /** ISO time of the last vote in this notice, when it has votes. */
  lastVoteAt: string | null;
  /** ISO time of the last activity in this notice. */
  lastAt: string;
}

interface Slot {
  kind: string; ask?: true; id: string; host: string | null; workspace: string | null;
  firstAt: number; lastAt: number; lastNoticeAt: number | null;
  lastTs: string; lastVoteTs: string | null;
  replies: number; reactions: number; answers: number; votes: number; notes: number;
  cards: Map<string, boolean>;
  pending: boolean;
  /** How many changes this slot has counted; commit() compares it with the value at due() time. */
  adds: number;
}

const COUNTED = new Set(['reply.add', 'reaction.set', 'post.answer', 'ask.answer', 'vote.set', 'board_note.set', 'pin.set']);

export function keyOf(c: Change): string | null {
  if (c.vote && (c.kind === 'vote.set' || c.kind === 'board_note.set' || c.kind === 'pin.set')) return `board:${c.vote.board}`;
  // The same post id on two hosts or workspaces is two items.
  if (c.item) return `${c.item.host}/${c.item.workspace}/${c.item.type}:${c.item.id}`;
  return null;
}

export class Notices {
  private slots = new Map<string, Slot>();
  private handed = new WeakMap<Notice, { slot: Slot; adds: number }>();
  private readonly opts: NoticeOptions;
  constructor(opts: NoticeOptions) { this.opts = opts; }

  /** Count one change the person made. Changes with no item or board, and Seen, save and the like, count for nothing. */
  add(c: Change, now: number): void {
    const key = keyOf(c);
    if (!key || !COUNTED.has(c.kind)) return;
    const board = key.startsWith('board:');
    let s = this.slots.get(key);
    if (!s) {
      s = {
        kind: board ? 'board' : c.item!.type, id: board ? c.vote!.board : c.item!.id,
        host: c.item?.host ?? null, workspace: c.item?.workspace ?? null,
        firstAt: now, lastAt: now, lastNoticeAt: null, lastTs: c.ts, lastVoteTs: null,
        replies: 0, reactions: 0, answers: 0, votes: 0, notes: 0, cards: new Map(), pending: false, adds: 0,
      };
      this.slots.set(key, s);
    }
    if (!board) s.ask = c.item!.ask;
    // A burst starts after a quiet gap; activity that keeps coming after a notice stays in the same burst.
    if (now - s.lastAt >= this.opts.quietMs) s.firstAt = now;
    s.pending = true;
    s.adds += 1;
    s.lastAt = now;
    s.lastTs = c.ts;
    if (c.kind === 'reply.add') s.replies += 1;
    else if (c.kind === 'reaction.set') { if (c.on !== false) s.reactions += 1; }
    else if (c.kind === 'post.answer' || c.kind === 'ask.answer') s.answers += 1;
    else if (c.kind === 'board_note.set' || c.kind === 'pin.set') s.notes += 1;
    else if (c.kind === 'vote.set' && c.vote) {
      const a = c.vote.action;
      // An undo can restore an earlier vote.
      s.cards.set(c.vote.card, a === 'undo' ? !!c.vote.v : a !== 'clear');
      if (a === undefined || a === 'vote') { s.votes += 1; s.lastVoteTs = c.ts; }
    }
  }

  /**
   * The notices due at `now`. Nothing resets here: call commit() on the ones that were printed, so a writer that
   * throws leaves them due. `all` releases every pending item, quiet or not.
   */
  due(now: number, all = false): Notice[] {
    const out: Notice[] = [];
    for (const s of this.slots.values()) {
      if (!s.pending) continue;
      const quiet = now - s.lastAt >= this.opts.quietMs;
      const steady = now - Math.max(s.lastNoticeAt ?? 0, s.firstAt) >= this.opts.everyMs;
      if (!all && !quiet && !steady) continue;
      const n: Notice = {
        kind: s.kind, ask: s.ask, id: s.id, host: s.host, workspace: s.workspace,
        counts: { replies: s.replies, reactions: s.reactions, answers: s.answers, votes: s.votes, notes: s.notes, cardsVoted: [...s.cards.values()].filter(Boolean).length },
        lastVoteAt: s.lastVoteTs, lastAt: s.lastTs,
      };
      this.handed.set(n, { slot: s, adds: s.adds });
      out.push(n);
    }
    return out;
  }

  /** The first change can be a note. Only an explicit vote filter or a missing summary suppresses progress. */
  setBoardProgress(n: Notice, board: { cards: number; voted: number } | undefined): number | null {
    if (!board || this.opts.includeVotes === false) return null;
    n.counts.cardsVoted = board.voted;
    return board.cards;
  }

  /** Mark notices from due() as printed: subtract what they carried, so changes counted since stay pending. */
  commit(printed: Notice[], now: number): void {
    for (const n of printed) {
      const h = this.handed.get(n);
      if (!h) continue;
      this.handed.delete(n);
      const s = h.slot;
      s.lastNoticeAt = now;
      s.replies -= n.counts.replies; s.reactions -= n.counts.reactions; s.answers -= n.counts.answers;
      s.votes -= n.counts.votes; s.notes -= n.counts.notes;
      if (!s.votes) s.lastVoteTs = null;
      if (s.adds === h.adds) s.pending = false;
    }
  }
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function agoText(fromIso: string, nowMs: number): string {
  const min = Math.max(0, Math.round((nowMs - Date.parse(fromIso)) / 60_000));
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
}

export interface NoticeLine { text: string; read: string }

/** The existing CLI and channel labels, after the stored kind has selected the thread. */
export function noticeView({ ask, ...n }: Notice): Notice {
  return ask ? { ...n, kind: 'ask' } : n;
}

function readCommand(n: Notice): string {
  if (n.kind === 'board' && BoardId.safeParse(n.id).success) return `humanctl boards score ${n.id} --cards`;
  const key = threadKey(n);
  if (!key || !(n.counts.replies || n.counts.answers)) return 'humanctl inbox';
  return `humanctl posts replies ${key}${n.counts.answers ? ' --answer' : ''}`;
}

/** The line and the command that reads the details. `title` and `total` (a board's card count) come from the server. */
export function describe(n: Notice, nowMs: number, title: string | null, total: number | null): NoticeLine {
  const c = n.counts;
  const parts: string[] = [];
  if (n.kind === 'board') {
    if (total !== null) parts.push(`${c.cardsVoted} of ${total} cards voted`);
    else if (c.votes) parts.push(`${plural(c.votes, 'vote')} observed`);
    if (c.notes) parts.push(plural(c.notes, 'note'));
    if (n.lastVoteAt) parts.push(`last vote ${agoText(n.lastVoteAt, nowMs)}`);
  } else {
    if (c.replies) parts.push(plural(c.replies, 'reply', 'replies'));
    if (c.answers) parts.push(plural(c.answers, 'answer'));
    if (c.reactions) parts.push(plural(c.reactions, 'reaction'));
  }
  const read = readCommand(n);
  return { text: `${noticeView(n).kind} ${JSON.stringify(title ?? n.id)}: ${parts.join(', ') || 'activity'}. Read: ${read}`, read };
}
