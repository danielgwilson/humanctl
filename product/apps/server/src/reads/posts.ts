// Posts and answers, read from the projections and shaped as the API's views.

import type { AnswerView, PostView, ReplyView, StoredBlock } from '@humanctl/api';
import { parseJson, Statements, waitsOnHim, type Row } from '@humanctl/db';

import { questionVersion } from './question.ts';
import { ASK_SUPERSEDED, askView } from './asks.ts';
import { hideState, rowHidden } from './hidden.ts';
import { archivedKeys, itemStates } from './item-states.ts';
import type { DatabaseSync } from 'node:sqlite';

const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function answerView(r: Row): AnswerView {
  return {
    answerId: String(r.answer_id), voterId: String(r.voter_id), choiceId: s(r.choice_id), note: s(r.note),
    via: r.via === 'page' ? 'page' : 'agent', at: String(r.answered_at), outcome: r.outcome === 'held' ? 'held' : r.outcome === 'conflict' ? 'conflict' : 'cleared',
  };
}

export function heldAnswer(db: DatabaseSync, ownerId: string, key: string): AnswerView | null {
  const r = new Statements(db).get(`SELECT * FROM answers WHERE owner_id = ? AND ask_key = ? AND outcome = 'held' ORDER BY seq LIMIT 1`, ownerId, key);
  return r ? answerView(r) : null;
}

export function replyView(r: Row): ReplyView {
  // A voice reply's clip as the page draws it; the blob it is kept in stays on the server (routes/voice.ts).
  const v = parseJson<Record<string, unknown> | null>(r.voice, null);
  const voice = v && typeof v.id === 'string' ? { id: v.id, seconds: typeof v.seconds === 'number' ? v.seconds : 0, peaks: typeof v.peaks === 'string' ? v.peaks : '' } : null;
  return { replyId: String(r.reply_id), from: r.from_kind === 'human' ? 'human' : 'agent', name: s(r.name), text: String(r.text), voice, at: String(r.at) };
}

/** Show the newest 500 replies in chronological order. */
export function repliesOf(db: DatabaseSync, ownerId: string, key: string): ReplyView[] {
  const rows = new Statements(db).all('SELECT * FROM replies WHERE owner_id = ? AND item_key = ? ORDER BY seq DESC LIMIT 500', ownerId, key);
  return rows.reverse().map(replyView);
}

/**
 * An item's reactions in the order first set, counted; mine is a reaction by a voter linked to a person (the
 * owner's voter, as the import and the page write it; an agent's reaction carries its name).
 */
export function reactionsOf(db: DatabaseSync, ownerId: string, key: string): PostView['reactions'] {
  const rows = new Statements(db).all(
    `SELECT r.emoji AS emoji, COUNT(*) AS n, MAX(CASE WHEN v.user_id IS NOT NULL THEN 1 ELSE 0 END) AS mine, MIN(r.set_at) AS first
     FROM reactions r LEFT JOIN voters v ON v.owner_id = r.owner_id AND v.voter_id = r.by
     WHERE r.owner_id = ? AND r.item_key = ? GROUP BY r.emoji ORDER BY first, r.emoji`, ownerId, key);
  return rows.map((x) => ({ emoji: String(x.emoji), count: Number(x.n), mine: Number(x.mine) === 1 }));
}

/** Where an item came from, for its who line and its Details row. */
export const originView = (origin: Record<string, unknown>): PostView['origin'] => ({
  harness: s(origin.harness), project: s(origin.project) ?? s(origin.repo), session: s(origin.session), repo: s(origin.repo), cwd: s(origin.cwd),
});

export function machineOf(db: DatabaseSync, r: Row): PostView['machine'] {
  const m = new Statements(db).get('SELECT name, color FROM machines WHERE owner_id = ? AND host = ?', r.owner_id, r.host);
  return m ? { name: s(m.name), color: s(m.color) } : null;
}

/** The artifacts a post's blocks name: an imported media block's ids, and the uploads its image, images and page blocks name. */
const blockArtifacts = (blocks: StoredBlock[]): string[] => [...new Set(blocks.flatMap((b) => {
  if (b.type === 'media') return b.artifacts;
  if (b.type === 'image' || b.type === 'page') return [b.path];
  if (b.type === 'images') return b.paths;
  return [];
}))];

/** What each named artifact of the item's host and workspace is: a post's (blockArtifacts), or an ask's. */
export function mediaOf(db: DatabaseSync, r: Row, ids: string[] = blockArtifacts(parseJson<StoredBlock[]>(r.blocks, []))): PostView['media'] {
  if (!ids.length) return [];
  const q = new Statements(db);
  const n = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  return ids.map((id) => {
    const a = q.get('SELECT render_type, title, w, h FROM artifacts WHERE owner_id = ? AND host = ? AND workspace = ? AND artifact_id = ?', r.owner_id, r.host, r.workspace, id);
    return { id, type: s(a?.render_type), title: s(a?.title), w: n(a?.w), h: n(a?.h) };
  });
}

/** How an agent closed a post's question (post.close), or null. */
export function postClose(r: Row): PostView['closed'] {
  const c = parseJson<Record<string, unknown>>(r.meta, {}).close as Record<string, unknown> | undefined;
  return c ? { status: String(c.status ?? 'closed'), proceededWith: s(c.proceededWith), note: s(c.note), at: String(c.at) } : null;
}

/** Posts with choices or a question block ask the person for an answer. */
export const asksQuestion = (row: Row): boolean => parseJson<Array<{ type?: unknown } | null>>(row.blocks, []).some((b) => b?.type === 'choices' || b?.type === 'question');

/** An imported ask or a post with a question accepts an answer. */
export const takesAnswer = (kind: 'post' | 'note' | 'ask', row: Row): boolean => kind === 'ask' || (kind === 'post' && asksQuestion(row));

/**
 * Typed and voice replies both mark notes and posts without a question as seen. An imported ask or a post with a
 * choices or question block still needs an explicit answer.
 */
export function replySettles(kind: 'post' | 'note' | 'ask', row: Row): boolean {
  if (kind === 'ask') return false;
  if (kind === 'note') return true;
  return !asksQuestion(row);
}

/** A post or note that waits on the person: review or blocked, not Seen, not settled by a later post, not closed (@humanctl/db waitsOnHim). */
export const postWaits = (r: Row): boolean => waitsOnHim(r);

export function postView(db: DatabaseSync, r: Row): PostView {
  const status = s(r.status);
  const origin = parseJson<Record<string, unknown>>(r.origin, {});
  return {
    key: String(r.item_key), kind: r.kind === 'note' ? 'note' : 'post', host: String(r.host), workspace: String(r.workspace), id: String(r.post_id),
    title: s(r.title), summary: s(r.summary) || null, body: s(r.body) || null, agent: s(r.agent), blocks: parseJson<StoredBlock[]>(r.blocks, []), status,
    needsYou: postWaits(r),
    ...(asksQuestion(r) ? { questionVersion: questionVersion(r) } : {}),
    seenAt: s(r.acked_at), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    answer: heldAnswer(db, String(r.owner_id), String(r.item_key)),
    origin: originView(origin),
    ...marksOf(db, r),
    replies: repliesOf(db, String(r.owner_id), String(r.item_key)),
    reactions: reactionsOf(db, String(r.owner_id), String(r.item_key)),
    supersededAt: s(r.superseded_at),
    details: null,
    media: mediaOf(db, r),
    machine: machineOf(db, r),
    closed: postClose(r),
  };
}

export const marksOf = (db: DatabaseSync, r: Row): { pinnedAt: string | null; savedAt: string | null; snoozedUntil: string | null } => {
  const m = new Statements(db).get('SELECT pinned_at, saved_at, snoozed_until FROM marks WHERE owner_id = ? AND item_key = ?', r.owner_id, r.item_key);
  return { pinnedAt: s(m?.pinned_at), savedAt: s(m?.saved_at), snoozedUntil: s(m?.snoozed_until) };
};

export type ItemKind = 'post' | 'note' | 'ask';
export const itemKey = (kind: ItemKind, host: string, workspace: string, id: string): string => `${kind}:${host}/${workspace}/${id}`;

/** A post, a note or an imported ask, by its kind and address. */
export function getItemRow(db: DatabaseSync, ownerId: string, kind: ItemKind, host: string, workspace: string, id: string): Row | undefined {
  return new Statements(db).get(`SELECT * FROM ${kind === 'ask' ? 'asks' : 'posts'} WHERE owner_id = ? AND item_key = ?`, ownerId, itemKey(kind, host, workspace, id));
}

export const itemView = (db: DatabaseSync, kind: ItemKind, r: Row): PostView => (kind === 'ask' ? askView(db, r) : postView(db, r));

export const postKey = (host: string, workspace: string, id: string): string => `post:${host}/${workspace}/${id}`;

export function getPostRow(db: DatabaseSync, ownerId: string, host: string, workspace: string, id: string): Row | undefined {
  return new Statements(db).get(`SELECT * FROM posts WHERE owner_id = ? AND item_key = ?`, ownerId, postKey(host, workspace, id));
}

/**
 * The first page contains the newest `limit` items plus older pinned, saved and pending items. Later pages use
 * `before` for a plain slice. Apply visibility after selecting the page. Count all visible requests that still need
 * an answer in needsYou, excluding snoozed items.
 */
/**
 * A person's feed includes item state and omits archived items unless they still need an answer. With `archived`,
 * return only archived items. Tokens receive neither the archive filter nor personal state.
 */
export function feedPage(db: DatabaseSync, ownerId: string, opts: { limit: number; before?: string | undefined; host?: string | undefined; showHidden?: boolean; person?: boolean; archived?: boolean }): { items: PostView[]; next: string | null; needsYou: number } {
  const q = new Statements(db);
  const h = hideState(db, ownerId);
  const args = [ownerId, opts.before ?? null, opts.before ?? null, opts.host ?? null, opts.host ?? null];
  const where = 'owner_id = ? AND (? IS NULL OR created_at < ?) AND (? IS NULL OR host = ?)';
  const rows = [
    ...q.all(`SELECT 'post' AS row_kind, * FROM posts WHERE ${where}`, ...args),
    // A post that replaces an imported ask at the same host, workspace and id represents it in the feed, Needs you
    // and the Hidden list. The post inherits the owner's marks through @humanctl/db askCarry. GET ?kind=ask still
    // reads the original row.
    ...q.all(`SELECT 'ask' AS row_kind, * FROM asks WHERE ${where} AND NOT ${ASK_SUPERSEDED}`, ...args),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(a.item_key).localeCompare(String(b.item_key)));
  const now = new Date().toISOString();
  // Filter archived items before pagination to keep pages full. Count pending requests across all rows.
  const archived = opts.person ? archivedKeys(db, ownerId) : new Set<string>();
  const isArchived = (r: Row): boolean => archived.has(String(r.item_key));
  const marks = new Map(q.all('SELECT item_key, saved_at, pinned_at, snoozed_until FROM marks WHERE owner_id = ?', ownerId).map((m) => [String(m.item_key), m]));
  const waits = waitsOnHim;
  const snoozed = (r: Row): boolean => { const u = marks.get(String(r.item_key))?.snoozed_until; return typeof u === 'string' && u > now; };
  const kept = (r: Row): boolean => { const m = marks.get(String(r.item_key)); return Boolean(m && (m.saved_at || m.pinned_at)) || waits(r); };
  // Hidden items still occupy a place in the page. When a person requests ?hidden=1, include those items with the
  // hidden flag.
  const shown = (r: Row): boolean => opts.showHidden === true || !rowHidden(h, r);
  const listed = !opts.person ? rows : opts.archived ? rows.filter(isArchived) : rows.filter((r) => !isArchived(r) || waits(r));
  const page = (opts.before ? listed.slice(0, opts.limit) : listed.filter((r, i) => i < opts.limit || kept(r))).filter(shown);
  const newest = listed.slice(0, opts.limit);
  const state = opts.person ? itemStates(db, ownerId) : null;
  return {
    items: page.map((r) => {
      const v = r.row_kind === 'ask' ? askView(db, r) : postView(db, r);
      const s = state ? { ...v, ...state(String(r.item_key), String(r.created_at), waits(r)) } : v;
      return rowHidden(h, r) ? { ...s, hidden: true } : s;
    }),
    next: listed.length > opts.limit ? String(newest.at(-1)?.created_at) : null,
    needsYou: rows.filter((r) => waits(r) && !snoozed(r) && shown(r)).length,
  };
}

/** A posts, notes or asks row the owner has hidden. */
export const isHiddenRow = (db: DatabaseSync, ownerId: string, r: Row): boolean => rowHidden(hideState(db, ownerId), r);
