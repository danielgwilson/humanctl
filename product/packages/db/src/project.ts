// Apply `events` rows in sequence order to the projection tables in schema.sql. Only the projector
// writes these tables. Replaying the same events gives the same rows without a clock, randomness or files.

import type { DatabaseSync } from 'node:sqlite';

import { decideHidden } from './hidden-rule.ts';
import { applyBoardEvent, BOARD_EVENT_TYPES } from './project-boards.ts';
import { json, parseJson, Statements, str, type J, type Row } from './sql.ts';
import { ASK_STATUSES, CLOSE_STATUSES, POST_WAITS_SQL, waitsOnHim } from './waits.ts';

export interface EventRecord { seq: number; id: string; type: string; version: number; owner_id: string; actor: string; auth: string; source: string; origin: string | null; created_at: string; payload: string }
export interface ItemRef { type: string; host: string; workspace: string; id: string }
export interface ProjectResult { applied: number; byType: Record<string, number>; unknown: Record<string, number> }

const POST_STATUSES = ['fyi', 'review', 'blocked', 'done'];
const MACHINE_COLORS = ['blue', 'indigo', 'purple', 'pink', 'orange', 'teal', 'brown'];
/** A close status the closed set holds; anything else (an older store wrote free text) is a plain close. */
const closeStatus = (v: unknown): string => (typeof v === 'string' && (CLOSE_STATUSES as readonly string[]).includes(v) ? v : 'closed');

const SNOOZE_MAX_MS = 366 * 24 * 3600 * 1000;

export const itemKey = (i: ItemRef): string => `${i.type}:${i.host}/${i.workspace}/${i.id}`;

/** Every table the projector writes. Emptying them and projecting from seq 1 rebuilds them. */
export const PROJECTION_TABLES = [
  'posts', 'asks', 'answers', 'artifacts', 'replies', 'reactions', 'marks', 'hidden', 'machines', 'voters',
  'boards', 'board_cards', 'board_files', 'board_voters', 'votes', 'board_notes', 'pins', 'board_log', 'predictions', 'board_text', 'agent_tokens', 'item_states', 'board_covers', 'board_groups', 'board_marks', 'projection_state',
] as const;

export function project(db: DatabaseSync, name = 'main'): ProjectResult {
  const q = new Statements(db);
  const out: ProjectResult = { applied: 0, byType: {}, unknown: {} };
  const last = Number(q.get('SELECT last_seq FROM projection_state WHERE name = ?', name)?.last_seq ?? 0);
  const events = q.all('SELECT seq, id, type, version, owner_id, actor, auth, source, origin, created_at, payload FROM events WHERE seq > ? ORDER BY seq', last) as unknown as EventRecord[];
  for (const ev of events) {
    const known = applyEvent(q, ev);
    out.applied += 1;
    out.byType[ev.type] = (out.byType[ev.type] ?? 0) + 1;
    if (!known) out.unknown[ev.type] = (out.unknown[ev.type] ?? 0) + 1;
  }
  const end = events.at(-1);
  if (end) q.run('INSERT OR REPLACE INTO projection_state (name, last_seq) VALUES (?, ?)', name, end.seq);
  return out;
}

/** Empties every projection and projects again from seq 1. Events are not touched. */
export function reproject(db: DatabaseSync): ProjectResult {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const t of PROJECTION_TABLES) db.exec(`DELETE FROM ${t}`);
    const r = project(db);
    db.exec('COMMIT');
    return r;
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw e;
  }
}

/** Tokens identify agents. Page sessions identify users. Treat unknown sources (NULL) as user choices. */
const setBy = (ev: { auth: string }): 'agent' | 'person' | null => (ev.auth === 'token' ? 'agent' : ev.auth === 'proxy' || ev.auth === 'better-auth' ? 'person' : null);

function setHidden(q: Statements, o: string, scope: string, key: string, hidden: boolean, at: string, by: 'agent' | 'person' | null, match?: unknown): void {
  // The rule is decideHidden (hidden-rule.ts), the same call the server route makes.
  const row = q.get('SELECT hidden, set_by FROM hidden WHERE owner_id = ? AND scope = ? AND key = ?', o, scope, key);
  const d = decideHidden(row ? { hidden: row.hidden === 1, setBy: row.set_by === 'agent' || row.set_by === 'person' ? row.set_by : null } : null, by, hidden);
  if (d.effect === 'none') return;
  if (d.effect === 'delete') {
    q.run(`DELETE FROM hidden WHERE owner_id = ? AND scope = ? AND key = ?`, o, scope, key);
    return;
  }
  // Preserve `set_by` when an agent updates a user mark or a mark of unknown origin.
  q.run(`INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_id, scope, key) DO UPDATE SET match = excluded.match, hidden = excluded.hidden, set_at = excluded.set_at,
           set_by = CASE WHEN excluded.set_by = 'agent' AND (hidden.set_by IS NULL OR hidden.set_by = 'person') THEN hidden.set_by ELSE excluded.set_by END`,
  o, scope, key, match === undefined ? null : json(match), hidden, at, by);
}

/** Applies one event. Returns false for a type this projector does not know (it is kept in the log). */
function applyEvent(q: Statements, ev: EventRecord): boolean {
  const p = JSON.parse(ev.payload) as J;
  if (BOARD_EVENT_TYPES.has(ev.type)) { applyBoardEvent(q, ev, p); return true; }
  const o = ev.owner_id;
  const origin = parseJson<J>(ev.origin, {});
  const at = ev.created_at;
  const item = p.item as ItemRef | undefined;
  const key = item ? itemKey(item) : '';
  switch (ev.type) {
    case 'post.put': postPut(q, ev, p, item!, key, origin); return true;
    case 'note.put': notePut(q, ev, p, item!, key, origin); return true;
    case 'post.seen': { // A false `on` value marks the post unread.
      const row = q.get('SELECT kind, status, acked_at, superseded_at, meta FROM posts WHERE owner_id = ? AND item_key = ?', o, key);
      if (!row) return true;
      if (p.on === false) {
        // Marking an answered post unread leaves it settled because the answer still stands (waits.ts).
        const answered = q.get(`SELECT 1 AS x FROM answers WHERE owner_id = ? AND ask_key = ? AND outcome = 'held'`, o, key);
        if (row.acked_at && !row.superseded_at && !answered) q.run('UPDATE posts SET acked_at = NULL, last_seq = ? WHERE owner_id = ? AND item_key = ?', ev.seq, o, key);
        return true;
      }
      const queued = waitsOnHim(row);
      if (row.kind === 'note' ? !row.acked_at : queued) q.run('UPDATE posts SET acked_at = ?, last_seq = ? WHERE owner_id = ? AND item_key = ?', at, ev.seq, o, key);
      return true;
    }
    case 'post.answer': { // Keep the first answer and record later answers as conflicts.
      const post = q.get('SELECT acked_at FROM posts WHERE owner_id = ? AND item_key = ?', o, key);
      if (!post) return true;
      const held = q.get(`SELECT answer_id FROM answers WHERE owner_id = ? AND ask_key = ? AND outcome = 'held'`, o, key);
      const outcome = held ? 'conflict' : 'held';
      q.run(`INSERT INTO answers (owner_id, answer_id, ask_key, voter_id, actor, via, choice_id, note, answered_at, outcome, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, ev.id, key, p.voterId, ev.actor, ev.actor.startsWith('user:') ? 'page' : 'agent', p.choiceId, p.note, at, outcome, ev.seq);
      if (outcome === 'held') q.run('UPDATE posts SET acked_at = COALESCE(acked_at, ?), last_seq = ? WHERE owner_id = ? AND item_key = ?', at, ev.seq, o, key);
      return true;
    }
    case 'post.close': { // An agent can withdraw its question. Keep the first close.
      const row = q.get('SELECT meta FROM posts WHERE owner_id = ? AND item_key = ?', o, key);
      if (!row) return true;
      const meta = parseJson<J>(row.meta, {});
      if (meta.close) return true;
      meta.close = { status: p.status, proceededWith: p.proceededWith ?? null, note: p.note ?? null, at };
      q.run('UPDATE posts SET meta = ?, last_seq = ? WHERE owner_id = ? AND item_key = ?', json(meta), ev.seq, o, key);
      return true;
    }
    case 'ask.put': askPut(q, ev, p, item!, key, origin); return true;
    case 'ask.answer': { // Keep the first answer and record later answers as conflicts.
      const ask = q.get('SELECT answer_id, closed_at FROM asks WHERE owner_id = ? AND item_key = ?', o, key);
      if (!ask) return true;
      // An answer to a closed ask is kept as a conflict: the close holds, status and closed_at stay (waits.ts).
      const outcome = ask.answer_id || ask.closed_at ? 'conflict' : 'held';
      q.run(`INSERT INTO answers (owner_id, answer_id, ask_key, voter_id, actor, via, choice_id, note, answered_at, outcome, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, ev.id, key, p.voterId, ev.actor, ev.actor.startsWith('user:') ? 'page' : 'agent', p.choiceId, p.note, at, outcome, ev.seq);
      if (outcome === 'held') q.run(`UPDATE asks SET answer_id = ?, status = 'answered', updated_at = ?, last_seq = ? WHERE owner_id = ? AND item_key = ?`, ev.id, at, ev.seq, o, key);
      return true;
    }
    case 'ask.close': { // Keep the first close and its status while retaining any held answer.
      const ask = q.get('SELECT closed_at FROM asks WHERE owner_id = ? AND item_key = ?', o, key);
      if (!ask || ask.closed_at) return true;
      const status = closeStatus(p.status);
      q.run(`UPDATE asks SET close_status = ?, close_proceeded_with = ?, close_note = ?, closed_at = ?, status = ?, updated_at = ?, last_seq = ? WHERE owner_id = ? AND item_key = ?`,
        status, p.proceededWith, p.note, at, status, at, ev.seq, o, key);
      return true;
    }
    case 'artifact.put': {
      const r = (p.render ?? {}) as J; const body = p.body as J | undefined;
      q.run(`INSERT OR REPLACE INTO artifacts (owner_id, item_key, host, workspace, artifact_id, title, kind, summary, render_type, entry, w, h, body_bytes, body_sha256, origin, updated_at, last_seq)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      o, key, item!.host, item!.workspace, item!.id, p.title, p.kind, p.summary, r.type, r.entry, r.w, r.h, body?.bytes, body?.sha256, json(origin),
      typeof p.updatedAt === 'string' ? p.updatedAt : at, ev.seq);
      return true;
    }
    case 'reply.add':
      q.run(`INSERT INTO replies (owner_id, reply_id, item_key, from_kind, author_user_id, name, text, voice, at, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, ev.id, key, p.from, p.authorUserId, p.name, p.text ?? '', p.voice ? json(p.voice) : null, at, ev.seq);
      return true;
    case 'reaction.set':
      if (p.on === false) q.run('DELETE FROM reactions WHERE owner_id = ? AND item_key = ? AND emoji = ? AND by = ?', o, key, p.emoji, p.by);
      else q.run('INSERT OR IGNORE INTO reactions (owner_id, item_key, emoji, by, set_at) VALUES (?, ?, ?, ?, ?)', o, key, p.emoji, p.by, at);
      return true;
    case 'mark.set': markSet(q, p, o, key, at); return true;
    case 'archive.set': case 'not_interested.set': case 'read.set': itemState(q, String(ev.type), p, o, key, at); return true;
    case 'hide.set':
      if (p.scope === 'source' && p.hidden === false) q.run(`DELETE FROM hidden WHERE owner_id = ? AND scope = 'source' AND key = ?`, o, p.key);
      else setHidden(q, o, String(p.scope), String(p.key), p.hidden !== false, at, setBy(ev), p.scope === 'source' ? p.match : undefined);
      return true;
    case 'machine.set': {
      const prev = q.get('SELECT name, color FROM machines WHERE owner_id = ? AND host = ?', o, p.host);
      let mName = str(prev?.name) ?? null; let color = str(prev?.color) ?? null;
      // The name as given (an imported one is never cut); an empty one clears. Length limits belong to the API's writes.
      if (typeof p.name === 'string') mName = p.name.trim() ? p.name : null;
      if (typeof p.color === 'string') { const v = p.color.trim().toLowerCase(); if (MACHINE_COLORS.includes(v)) color = v; else if (!v) color = null; }
      if (mName || color) q.run('INSERT OR REPLACE INTO machines (owner_id, host, name, color, updated_at) VALUES (?, ?, ?, ?, ?)', o, p.host, mName, color, at);
      else q.run('DELETE FROM machines WHERE owner_id = ? AND host = ?', o, p.host);
      return true;
    }
    case 'voter.link':
      q.run(`INSERT INTO voters (owner_id, voter_id, name, user_id, created_at) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (owner_id, voter_id) DO UPDATE SET user_id = excluded.user_id, name = COALESCE(excluded.name, voters.name)`, o, p.voterId, p.name, p.userId, at);
      return true;
    case 'token.issue':
      q.run(`INSERT OR REPLACE INTO agent_tokens (owner_id, token_id, token_sha256, prefix, host, label, scopes, created_by_user_id, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        o, p.tokenId, p.sha256, p.prefix, p.host, p.label, json(p.scopes ?? []), p.createdByUserId, typeof p.createdAt === 'string' ? p.createdAt : at);
      return true;
    case 'token.scopes':
      q.run('UPDATE agent_tokens SET scopes = ? WHERE owner_id = ? AND token_id = ?', json(p.scopes ?? []), o, p.tokenId);
      return true;
    case 'token.revoke':
      q.run('UPDATE agent_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE owner_id = ? AND token_id = ?', at, o, p.tokenId);
      return true;
    case 'talk.piece': // no table: the piece lives in its event, which board export reads (apps/server/src/routes/talk.ts)
      return true;
    default:
      return false;
  }
}

// ---- posts and legacy notes --------------------------------------------------

function postPut(q: Statements, ev: EventRecord, p: J, item: ItemRef, key: string, origin: J): void {
  const o = ev.owner_id; const at = ev.created_at;
  const prev: Row | undefined = q.get('SELECT * FROM posts WHERE owner_id = ? AND item_key = ?', o, key);
  const has = (k: string): boolean => p[k] !== undefined && p[k] !== null;
  const prevStatus = str(prev?.status);
  const status = POST_STATUSES.includes(p.status as string) ? String(p.status) : prevStatus;
  // Reopening a post clears the held answer, close, Seen and settlement, as does moving into review.
  const reopen = p.reopen === true;
  const asksAgain = reopen || (status !== prevStatus && (status === 'review' || status === 'blocked'));
  const title = (has('title') ? str(p.title) : str(prev?.title)) || str(prev?.title) || item.id;
  const session = str(origin.session);
  // A close holds across a re-put of the same post, until the post asks again (post.close).
  const close = asksAgain ? undefined : parseJson<J>(prev?.meta, {}).close;
  // Changed content on an unresolved review or blocked post makes it unread again. Identical retries
  // preserve Seen, as do updates to posts already answered, closed or superseded.
  const nextSummary = has('summary') ? p.summary : prev?.summary;
  const nextBody = has('body') ? p.body : prev?.body;
  const nextBlocks = Array.isArray(p.blocks) ? json(p.blocks) : (prev?.blocks ?? '[]');
  const changed = Boolean(prev) && (title !== str(prev?.title) || (nextSummary ?? null) !== (prev?.summary ?? null)
    || (nextBody ?? null) !== (prev?.body ?? null) || nextBlocks !== (prev?.blocks ?? '[]'));
  const heldAnswer = prev && !asksAgain && q.get(`SELECT 1 AS x FROM answers WHERE owner_id = ? AND ask_key = ? AND outcome = 'held'`, o, key);
  const wakes = !asksAgain && changed && Boolean(prev?.acked_at) && !prev?.superseded_at && !close && !heldAnswer && (status === 'review' || status === 'blocked');
  q.run(`INSERT OR REPLACE INTO posts (owner_id, item_key, kind, host, workspace, post_id, title, summary, body, agent, blocks, status, session,
           acked_at, superseded_at, superseded_by, meta, origin, created_at, updated_at, last_seq)
         VALUES (?, ?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  o, key, item.host, item.workspace, item.id, title,
  nextSummary, nextBody,
  has('agent') ? p.agent : (prev?.agent || origin.agent),
  nextBlocks, status, session,
  asksAgain || wakes ? null : prev?.acked_at, asksAgain ? null : prev?.superseded_at, asksAgain ? null : prev?.superseded_by,
  json(close ? { close } : {}), json(origin), prev?.created_at || (typeof p.createdAt === 'string' ? p.createdAt : at), at, ev.seq);
  if (typeof p.hidden === 'boolean') setHidden(q, o, 'item', key, p.hidden, at, setBy(ev));
  // Keep the original event and mark its answer cleared. The post remains unanswered until a new answer arrives.
  if (reopen) q.run(`UPDATE answers SET outcome = 'cleared' WHERE owner_id = ? AND ask_key = ? AND outcome = 'held'`, o, key);
  if (session && status === 'done' && prevStatus !== 'done') {
    q.run(`UPDATE posts SET superseded_at = ?, superseded_by = ?, last_seq = ? WHERE owner_id = ? AND kind = 'post' AND item_key <> ? AND host = ?
             AND session = ? AND created_at <= ? AND ${POST_WAITS_SQL}`,
    at, item.id, ev.seq, o, key, item.host, session, at);
  }
}

function notePut(q: Statements, ev: EventRecord, p: J, item: ItemRef, key: string, origin: J): void { // Legacy notes are import-only.
  const o = ev.owner_id; const at = ev.created_at;
  const prev = q.get('SELECT acked_at, superseded_at, superseded_by FROM posts WHERE owner_id = ? AND item_key = ?', o, key);
  const ts = typeof p.ts === 'string' ? p.ts : at;
  const session = str(p.session) || str(origin.session);
  const ids = Array.isArray(p.artifactIds) ? (p.artifactIds as string[]) : [];
  const meta: J = {};
  if (p.repo !== undefined) meta.repo = p.repo;
  if (p.cwd !== undefined) meta.cwd = p.cwd;
  q.run(`INSERT OR REPLACE INTO posts (owner_id, item_key, kind, host, workspace, post_id, title, summary, body, agent, blocks, status, session,
           acked_at, superseded_at, superseded_by, meta, origin, created_at, updated_at, last_seq)
         VALUES (?, ?, 'note', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  o, key, item.host, item.workspace, item.id, p.message ?? '', p.agent,
  json(ids.length ? [{ type: 'media', artifacts: ids, layout: 'row' }] : []), p.level, session,
  prev?.acked_at, prev?.superseded_at, prev?.superseded_by, json(meta), json(origin), ts, at, ev.seq);
  if (typeof p.hidden === 'boolean') setHidden(q, o, 'item', key, p.hidden, at, setBy(ev));
  if (p.level === 'done' && session) {
    q.run(`UPDATE posts SET superseded_at = ?, superseded_by = ?, last_seq = ? WHERE owner_id = ? AND kind = 'note' AND item_key <> ? AND host = ?
             AND session = ? AND created_at <= ? AND ${POST_WAITS_SQL}`,
    ts, item.id, ev.seq, o, key, item.host, session, ts);
  }
}

// ---- asks --------------------------------------------------------------------

function askPut(q: Statements, ev: EventRecord, p: J, item: ItemRef, key: string, origin: J): void {
  const o = ev.owner_id; const at = ev.created_at;
  const prev = q.get('SELECT * FROM asks WHERE owner_id = ? AND item_key = ?', o, key);
  const held = prev?.answer_id ? q.get('SELECT * FROM answers WHERE owner_id = ? AND answer_id = ?', o, prev.answer_id) : undefined;
  const options = Array.isArray(p.options) ? (p.options as J[]) : [];
  const recommended = options.find((x) => x.recommended === true);
  const explicit = p.answer && typeof p.answer === 'object' ? (p.answer as J) : undefined;
  const updatedAt = typeof p.updatedAt === 'string' ? p.updatedAt : at;
  // A put's status says open or blocked. A close status with no close object (an older store) closes it at updatedAt.
  const putStatus = typeof p.status === 'string' ? p.status : (explicit ? 'answered' : 'open');
  const reopening = !explicit && (putStatus === 'open' || putStatus === 'blocked');
  let answerId: unknown = prev?.answer_id ?? null;
  const nullish = (v: unknown): unknown => v ?? null;
  if (explicit) {
    const same = held && held.answered_at === explicit.answeredAt && held.choice_id === nullish(explicit.choiceId) && held.note === nullish(explicit.note) && held.via === 'agent';
    if (!same) {
      if (held) q.run(`UPDATE answers SET outcome = 'cleared' WHERE owner_id = ? AND answer_id = ?`, o, held.answer_id);
      q.run(`INSERT INTO answers (owner_id, answer_id, ask_key, voter_id, actor, via, choice_id, note, answered_at, outcome, seq) VALUES (?, ?, ?, ?, ?, 'agent', ?, ?, ?, 'held', ?)`,
        o, ev.id, key, explicit.voterId, ev.actor, explicit.choiceId, explicit.note, explicit.answeredAt, ev.seq);
      answerId = ev.id;
    }
  } else if (held && reopening && updatedAt > String(held.answered_at)) {
    q.run(`UPDATE answers SET outcome = 'cleared' WHERE owner_id = ? AND answer_id = ?`, o, held.answer_id);
    answerId = null;
  }
  const given = p.close && typeof p.close === 'object' ? (p.close as J) : undefined;
  const close = given ? { ...given, status: closeStatus(given.status) }
    : (CLOSE_STATUSES as readonly string[]).includes(putStatus) ? { status: putStatus, proceededWith: null, note: null, closedAt: updatedAt }
      // A status outside the set (an older store wrote free text) did not wait before; it closes at updatedAt.
      : !(ASK_STATUSES as readonly string[]).includes(putStatus) ? { status: 'closed', proceededWith: null, note: null, closedAt: updatedAt } : undefined;
  const keepClose = !close && prev?.closed_at && !(reopening && updatedAt > String(prev.closed_at));
  const c = close ? [close.status, close.proceededWith, close.note, close.closedAt ?? updatedAt]
    : keepClose ? [prev!.close_status, prev!.close_proceeded_with, prev!.close_note, prev!.closed_at] : [null, null, null, null];
  // One lifecycle (waits.ts): closed wins, else answered (an answer held, or the put says so: an older store's answer with no time), else blocked or open.
  const status = c[3] ? String(c[0]) : answerId || putStatus === 'answered' ? 'answered' : putStatus === 'blocked' ? 'blocked' : 'open';
  q.run(`INSERT OR REPLACE INTO asks (owner_id, item_key, host, workspace, ask_id, title, prompt, summary, status, escalation, reason, unblocks, why_now, if_ignored,
           options, recommended_id, recommended_explicit, artifact_ids, answer_id, close_status, close_proceeded_with, close_note, closed_at,
           origin, created_at, updated_at, received_at, last_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  o, key, item.host, item.workspace, item.id, p.title || item.id, p.prompt, p.summary, status, typeof p.escalation === 'string' ? p.escalation : 'ask',
  p.reason, p.unblocks, p.whyNow, p.ifIgnored, json(options), recommended?.id, p.recommendedBy === 'agent', json(p.artifactIds ?? []),
  answerId, ...c, json(origin), typeof p.createdAt === 'string' ? p.createdAt : (prev?.created_at || at), updatedAt, at, ev.seq);
  if (typeof p.hidden === 'boolean') setHidden(q, o, 'item', key, p.hidden, at, setBy(ev));
}

// ---- marks -------------------------------------------------------------------

/**
 * Track Archive, Not interested and Read for one feed item. An explicit archive keeps the original
 * timestamp and takes precedence over an automatic archive. Removing it clears Not interested too.
 * Turning on Not interested archives the item if needed. Turning it off reverses only that automatic archive.
 * Read keeps the first timestamp while the item stays read. Marking it unread sets `read = 0` even for
 * items older than `read_since`. Row constraints reject combinations these transitions cannot produce.
 */
function itemState(q: Statements, type: string, p: J, o: string, key: string, at: string): void {
  const prev = q.get('SELECT archived_at, archived_via, not_interested_at, read, read_at FROM item_states WHERE owner_id = ? AND item_key = ?', o, key);
  const s = {
    archived_at: (prev?.archived_at ?? null) as string | null, archived_via: (prev?.archived_via ?? null) as string | null,
    not_interested_at: (prev?.not_interested_at ?? null) as string | null, read: (prev?.read ?? null) as number | null, read_at: (prev?.read_at ?? null) as string | null,
  };
  const on = p.on === true;
  if (type === 'archive.set') {
    if (on) { if (!s.archived_at) s.archived_at = at; s.archived_via = 'archive'; } else { s.archived_at = null; s.archived_via = null; s.not_interested_at = null; }
  } else if (type === 'not_interested.set') {
    if (on) {
      if (!s.not_interested_at) s.not_interested_at = at;
      if (!s.archived_at) { s.archived_at = at; s.archived_via = 'not_interested'; }
    } else {
      s.not_interested_at = null;
      if (s.archived_via === 'not_interested') { s.archived_at = null; s.archived_via = null; }
    }
  } else if (p.read === true) {
    if (s.read !== 1) s.read_at = at;
    s.read = 1;
  } else { s.read = 0; s.read_at = null; }
  if (s.archived_at || s.not_interested_at || s.read !== null) {
    q.run('INSERT OR REPLACE INTO item_states (owner_id, item_key, archived_at, archived_via, not_interested_at, read, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      o, key, s.archived_at, s.archived_via, s.not_interested_at, s.read, s.read_at);
  } else q.run('DELETE FROM item_states WHERE owner_id = ? AND item_key = ?', o, key);
}

function markSet(q: Statements, p: J, o: string, key: string, at: string): void {
  const prev = q.get('SELECT saved_at, pinned_at, snoozed_until FROM marks WHERE owner_id = ? AND item_key = ?', o, key);
  const rec: { saved_at: unknown; pinned_at: unknown; snoozed_until: unknown } = { saved_at: prev?.saved_at ?? null, pinned_at: prev?.pinned_at ?? null, snoozed_until: prev?.snoozed_until ?? null };
  const on = p.on !== false;
  if (p.mark === 'snoozed') {
    const t0 = Date.parse(at); const until = on && typeof p.until === 'string' ? Date.parse(p.until) : NaN;
    if (on && !(Number.isFinite(until) && Number.isFinite(t0) && until > t0 && until - t0 <= SNOOZE_MAX_MS)) return;
    rec.snoozed_until = on ? new Date(until).toISOString() : null;
  } else if (p.mark === 'saved' || p.mark === 'pinned') {
    const col = p.mark === 'saved' ? 'saved_at' : 'pinned_at';
    if (on) { if (!rec[col]) rec[col] = at; } else rec[col] = null;
  } else return;
  if (rec.saved_at || rec.pinned_at || rec.snoozed_until) {
    q.run('INSERT OR REPLACE INTO marks (owner_id, item_key, saved_at, pinned_at, snoozed_until) VALUES (?, ?, ?, ?, ?)', o, key, rec.saved_at, rec.pinned_at, rec.snoozed_until);
  } else q.run('DELETE FROM marks WHERE owner_id = ? AND item_key = ?', o, key);
}
