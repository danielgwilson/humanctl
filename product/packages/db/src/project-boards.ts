// Project board events into board metadata, files, predictions and the five document collections
// for voters, votes, notes, pins and the activity log.

import crypto from 'node:crypto';

import { cardSitting } from '@humanctl/board/spec';

import type { EventRecord } from './project.ts';
import { json, num, obj, parseJson, str, type J, type Statements } from './sql.ts';

export const BOARD_EVENT_TYPES = new Set(['board.put', 'board.file.put', 'board.file.drop', 'board.sitting', 'board.opened', 'board.voter', 'vote.set', 'board_note.set', 'pin.set', 'board.log', 'prediction.seal', 'board.cover.set', 'board.meta.set', 'board.group.set']);

const DOC_TABLE: Record<string, 'board_voters' | 'votes' | 'board_notes' | 'pins' | 'board_log'> = {
  'board.voter': 'board_voters', 'vote.set': 'votes', 'board_note.set': 'board_notes', 'pin.set': 'pins', 'board.log': 'board_log',
};

export function applyBoardEvent(q: Statements, ev: EventRecord, p: J): void {
  const o = ev.owner_id;
  switch (ev.type) {
    case 'board.put': boardPut(q, ev, p); return;
    case 'board.file.put': // the newest bytes per path (routes/board-files.ts); the page serves them once a board put does
      q.run(`INSERT INTO board_files (owner_id, board_id, host, path, sha256, bytes, updated_at, last_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (owner_id, board_id, host, path) DO UPDATE SET sha256 = excluded.sha256, bytes = excluded.bytes, updated_at = excluded.updated_at, last_seq = excluded.last_seq`,
        o, p.boardId, p.host, p.path, p.sha256, p.bytes, ev.created_at, ev.seq);
      return;
    case 'board.file.drop': // every file this host put under the id before this event
      q.run('DELETE FROM board_files WHERE owner_id = ? AND board_id = ? AND host = ? AND last_seq < ?', o, p.boardId, p.host, ev.seq);
      return;
    case 'board.sitting': {
      const b = q.get('SELECT sitting FROM boards WHERE owner_id = ? AND board_id = ?', o, p.boardId);
      if (b) q.run('UPDATE boards SET open_sitting = ?, last_seq = ? WHERE owner_id = ? AND board_id = ?', Number(p.sitting) > Number(b.sitting) ? Number(p.sitting) : null, ev.seq, o, p.boardId);
      return;
    }
    case 'board.opened':
      q.run('UPDATE boards SET opened_at = ?, last_seq = ? WHERE owner_id = ? AND board_id = ?', p.at, ev.seq, o, p.boardId);
      return;
    case 'board.cover.set': // Remove a selected cover only if the same card is still the cover.
      if (p.on === true) q.run('INSERT OR REPLACE INTO board_covers (owner_id, board_id, card_id, set_at) VALUES (?, ?, ?, ?)', o, p.boardId, p.cardId, ev.created_at);
      else q.run('DELETE FROM board_covers WHERE owner_id = ? AND board_id = ? AND card_id = ?', o, p.boardId, p.cardId);
      return;
    case 'board.group.set': // Store the first board ID in the group. Null removes the board from the group.
      if (typeof p.first === 'string') q.run('INSERT OR REPLACE INTO board_groups (owner_id, board_id, first_board_id, set_at) VALUES (?, ?, ?, ?)', o, p.boardId, p.first, ev.created_at);
      else q.run('DELETE FROM board_groups WHERE owner_id = ? AND board_id = ?', o, p.boardId);
      return;
    case 'board.meta.set': { // Update archive status, tags and project, preserving omitted fields.
      const prev = q.get('SELECT archived_at, tags, project FROM board_marks WHERE owner_id = ? AND board_id = ?', o, p.boardId);
      const archivedAt = typeof p.archived === 'boolean' ? (p.archived ? (prev?.archived_at ?? ev.created_at) : null) : (prev?.archived_at ?? null);
      const tags = Array.isArray(p.tags) ? json(p.tags.filter((t): t is string => typeof t === 'string')) : (prev?.tags ?? '[]');
      const project = p.project === undefined ? (prev?.project ?? null) : str(p.project) ?? null;
      q.run('INSERT OR REPLACE INTO board_marks (owner_id, board_id, archived_at, tags, project, set_at) VALUES (?, ?, ?, ?, ?, ?)', o, p.boardId, archivedAt, tags, project, ev.created_at);
      return;
    }
    case 'prediction.seal': // added: a sealed prediction, kept once per board, card, predictor, voter and time
      q.run(`INSERT OR IGNORE INTO predictions (owner_id, board_id, card_id, predictor, voter_id, sealed_at, odds, pick, why, card_rev, context_ref, source, seq)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      o, p.boardId, p.cardId, p.predictor, str(p.voterId) ?? '', str(p.sealedAt) ?? ev.created_at, json(obj(p.odds) ?? {}), p.pick, str(p.why),
      p.cardRev, p.contextRef === undefined ? null : json(p.contextRef), ev.source.startsWith('import') ? 'import' : 'api', ev.seq);
      return;
    default:
      applyDoc(q, ev, p);
  }
}

function boardPut(q: Statements, ev: EventRecord, p: J): void {
  const o = ev.owner_id; const at = ev.created_at;
  const prev = q.get('SELECT * FROM boards WHERE owner_id = ? AND board_id = ?', o, p.boardId);
  // Preserve the original source. Later writes can fill missing fields such as the repository.
  const before = prev?.origin ? parseJson<J>(prev.origin, {}) : null;
  const keepOrigin = before ? json({ ...(obj(p.origin) ?? {}), ...before }) : (p.origin ? json(p.origin) : null);
  const sitting = Number(p.sitting) || 1;
  const openSitting = prev?.open_sitting && Number(prev.open_sitting) > sitting ? prev.open_sitting : null;
  q.run(`INSERT OR REPLACE INTO boards (owner_id, board_id, board_key, title, summary, agent, host, origin, cards, voters, solo, sitting, open_sitting, opened_at, change, spec, entry, files, bytes, created_at, updated_at, last_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  // Keep the previous summary when an update omits the description.
  o, p.boardId, p.boardKey, p.title, p.summary ?? prev?.summary ?? null, p.agent || prev?.agent, keepOrigin ? parseJson<J>(keepOrigin, {}).host : null, keepOrigin,
  p.cards, json(p.voters ?? []), p.solo === true, sitting, openSitting, prev?.opened_at,
  p.change !== undefined ? json(p.change) : (prev?.change ?? null), json(p.spec ?? {}), p.entry, p.files, p.bytes,
  prev?.created_at || (typeof p.createdAt === 'string' ? p.createdAt : at), at, ev.seq);
  // Publish a named file only when the latest upload matches the requested blob. An update without
  // filenames, such as a title change, cannot publish leftover uploads from an interrupted build.
  const host = keepOrigin ? parseJson<J>(keepOrigin, {}).host : null;
  const named = obj(p.named);
  if (typeof host === 'string' && named) {
    for (const [filePath, sha] of Object.entries(named)) {
      if (typeof sha === 'string') q.run('UPDATE board_files SET live_sha256 = sha256, live_bytes = bytes WHERE owner_id = ? AND board_id = ? AND host = ? AND path = ? AND sha256 = ?', o, p.boardId, host, filePath, sha);
    }
  } else if (typeof host === 'string' && p.named === undefined) {
    // A put from before named was written (every server since writes it, {} for none): it put the board as uploaded
    // so far, as those servers served it, so a rebuild from the log serves what they did.
    q.run('UPDATE board_files SET live_sha256 = sha256, live_bytes = bytes WHERE owner_id = ? AND board_id = ? AND host = ?', o, p.boardId, host);
  }
  q.run('DELETE FROM board_cards WHERE owner_id = ? AND board_id = ?', o, p.boardId);
  q.run(`DELETE FROM board_text WHERE owner_id = ? AND board_id = ? AND kind = 'card'`, o, p.boardId);
  for (const c of boardCards(p.spec)) {
    const added = q.run(`INSERT OR IGNORE INTO board_cards (owner_id, board_id, card_id, n, sitting, position, kind, judge, section_id, family_id, title, prompt, description, why, pair_a, pair_b, image, rev)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    o, p.boardId, c.id, c.n, c.sitting, c.position, c.kind, c.judge, c.section, c.family, c.text.title, c.text.prompt, c.text.description, c.text.why, c.text.pairA, c.text.pairB, c.text.image, c.rev);
    const words = [c.text.title, c.text.prompt, c.text.description, c.text.why, c.text.pairA, c.text.pairB].filter(Boolean).join('\n');
    if (added && words) q.run(`INSERT INTO board_text (text, kind, owner_id, board_id, card_id, voter_id) VALUES (?, 'card', ?, ?, ?, '')`, words, o, p.boardId, c.id);
  }
}

/** Comments live in the card’s pin list. A comment without coordinates is top-level.
 *  Index the text of all pins as the voter’s note in board_text. */
function commentText(q: Statements, o: string, boardId: unknown, cardId: unknown, voterId: unknown): void {
  q.run(`DELETE FROM board_text WHERE owner_id = ? AND board_id = ? AND card_id = ? AND voter_id = ? AND kind = 'note'`, o, boardId, cardId, voterId);
  const row = q.get('SELECT pins FROM pins WHERE owner_id = ? AND board_id = ? AND card_id = ? AND voter_id = ?', o, boardId, cardId, voterId);
  const text = parseJson<J[]>(row?.pins, []).map((p) => str(p.text) ?? '').filter(Boolean).join('\n');
  if (text) q.run(`INSERT INTO board_text (text, kind, owner_id, board_id, card_id, voter_id) VALUES (?, 'note', ?, ?, ?, ?)`, text, o, boardId, cardId, voterId);
}

/** Convert a card note to a top-level comment, retaining its author and timestamp. `data.fromNote`
 *  identifies the comment so later edits or deletions affect it and repeated conversions add nothing.
 *  Keep board_notes available to existing readers. */
export function foldNote(q: Statements, o: string, boardId: unknown, voterId: unknown, cardId: unknown, text: string | null, t: string, at: string, seq: number, priorTranscript?: string): void {
  const prev = q.get('SELECT pins, file, t, data, created_at FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?', o, boardId, voterId, cardId);
  const data = parseJson<J>(prev?.data, {});
  const list = parseJson<J[]>(prev?.pins, []);
  let mine = typeof data.fromNote === 'number' ? list.findIndex((p) => p.n === data.fromNote) : -1;
  const marked = mine >= 0 ? Number(data.fromNote) : undefined;
  // Start a separate comment if the voter corrected the transcript, including during replay.
  if (mine >= 0 && priorTranscript !== undefined && String(list[mine]!.text ?? '').trim() !== priorTranscript.trim()) mine = -1;
  const words = text?.trim() ?? '';
  let next: J[];
  let from: number | undefined = mine >= 0 ? Number(data.fromNote) : undefined;
  if (!words) {
    if (mine < 0) return;
    next = list.filter((_, i) => i !== mine);
    from = undefined;
  } else if (mine >= 0) {
    next = list.map((p, i) => (i === mine ? { ...p, text: words } : p));
  } else {
    // The same words at the same time are already a comment (the fold ran before): adopt it.
    const same = list.findIndex((p) => p.x === undefined && p.text === words && p.t === t);
    if (same >= 0) { next = list; from = Number(list[same]!.n); } else {
      from = list.reduce((m, p) => Math.max(m, Number(p.n) || 0), 0) + 1;
      next = [...list, { n: from, text: words, t }];
    }
  }
  if (json(next) === json(list) && from === marked) return; // nothing changes: no rewrite
  // A document the fold made and the note's removal emptied goes with it.
  if (!next.length && !prev?.file && Object.keys(data).every((k) => k === 'pins' || k === 't' || k === 'fromNote')) {
    q.run('DELETE FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?', o, boardId, voterId, cardId);
    commentText(q, o, boardId, cardId, voterId);
    return;
  }
  // The document keeps its own keys in their order; only the list and the note's marker change.
  const doc: J = { ...data, pins: next };
  if (from !== undefined) doc.fromNote = from; else delete doc.fromNote;
  if (doc.t === undefined) doc.t = t;
  q.run(`INSERT OR REPLACE INTO pins (owner_id, board_id, voter_id, card_id, pins, file, t, data, created_at, updated_at, doc_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    o, boardId, voterId, cardId, json(next), str(prev?.file), str(doc.t), json(doc), prev?.created_at || at, at, seq);
  commentText(q, o, boardId, cardId, voterId);
}

function ensureVoter(q: Statements, o: string, voterId: string, at: string, name?: unknown): void {
  q.run(`INSERT INTO voters (owner_id, voter_id, name, user_id, created_at) VALUES (?, ?, ?, NULL, ?)
         ON CONFLICT (owner_id, voter_id) DO UPDATE SET name = COALESCE(voters.name, excluded.name)`, o, voterId, str(name), at);
}

/** During resync, keep an older imported answer in the log without replacing a newer answer in the app.
 *  Compare event times, using source timestamps for imported events. app-writes.ts applies the same rule
 *  when checking the import. */
export function olderImportOverApp(q: Statements, ev: EventRecord, prev: { updated_at?: unknown; doc_v?: unknown }): boolean {
  if (!ev.source.startsWith('import:')) return false;
  const prevAt = Date.parse(String(prev.updated_at)); const at = Date.parse(ev.created_at);
  if (!(prevAt > at)) return false;
  const by = q.get('SELECT source FROM events WHERE seq = ?', prev.doc_v);
  return typeof by?.source === 'string' && !by.source.startsWith('import:');
}

// One board document write: set replaces, update merges top-level fields, delete removes.
function applyDoc(q: Statements, ev: EventRecord, p: J): void {
  const o = ev.owner_id; const at = ev.created_at;
  const t = DOC_TABLE[ev.type]!;
  const pk = t === 'board_log' ? ['log_id', p.logId] : t === 'board_voters' ? ['voter_id', p.voterId] : null;
  const where = pk ? `owner_id = ? AND board_id = ? AND ${String(pk[0])} = ?` : 'owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?';
  const keyArgs = pk ? [o, p.boardId, pk[1]] : [o, p.boardId, p.voterId, p.cardId];
  const prev = q.get(`SELECT data, created_at${t === 'board_log' ? '' : ', updated_at, doc_v'} FROM ${t} WHERE ${where}`, ...keyArgs);
  if (prev && t !== 'board_log' && olderImportOverApp(q, ev, prev)) return;
  if (p.op === 'delete') {
    q.run(`DELETE FROM ${t} WHERE ${where}`, ...keyArgs);
    if (t === 'board_notes') foldNote(q, o, p.boardId, p.voterId, p.cardId, null, at, at, ev.seq);
    if (t === 'pins') commentText(q, o, p.boardId, p.cardId, p.voterId);
    return;
  }
  const data = p.op === 'update' && prev ? { ...parseJson<J>(prev.data, {}), ...(p.data as J) } : (p.data as J);
  const created = prev?.created_at || at;
  // A pins write from the page does not know which comment is a note's (data.fromNote, foldNote): the mark stays while
  // that comment is still in the list, so a later note write edits it and adds no second one.
  if (t === 'pins' && prev && data.fromNote === undefined) {
    const was = parseJson<J>(prev.data, {}).fromNote;
    if (typeof was === 'number' && Array.isArray(data.pins) && data.pins.some((x) => obj(x)?.n === was)) data.fromNote = was;
  }
  const voterId = t === 'board_log' ? String(data.voter ?? '') : String(p.voterId);
  if (voterId) ensureVoter(q, o, voterId, at, t === 'board_voters' ? data.name : undefined);
  const common = [json(data), created];
  switch (t) {
    case 'board_voters':
      q.run(`INSERT OR REPLACE INTO board_voters (owner_id, board_id, voter_id, name, data, created_at, updated_at, doc_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, o, p.boardId, p.voterId, str(data.name), ...common, at, ev.seq);
      return;
    case 'votes':
      q.run(`INSERT OR REPLACE INTO votes (owner_id, board_id, voter_id, card_id, v, prev, t, n, sitting, src, data, created_at, updated_at, doc_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, p.boardId, p.voterId, p.cardId, typeof data.v === 'string' ? data.v : '', str(data.prev), str(data.t), num(data.n), num(data.sitting), str(data.src), ...common, at, ev.seq);
      return;
    case 'board_notes': {
      const prior = prev ? parseJson<J>(prev.data, {}) : undefined;
      q.run(`INSERT OR REPLACE INTO board_notes (owner_id, board_id, voter_id, card_id, text, t, src, data, created_at, updated_at, doc_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, p.boardId, p.voterId, p.cardId, typeof data.text === 'string' ? data.text : '', str(data.t), str(data.src), ...common, at, ev.seq);
      foldNote(q, o, p.boardId, p.voterId, p.cardId, typeof data.text === 'string' ? data.text : null, str(data.t) ?? at, at, ev.seq,
        data.src === 'talk-track' && typeof prior?.text === 'string' ? prior.text : undefined);
      return;
    }
    case 'pins':
      q.run(`INSERT OR REPLACE INTO pins (owner_id, board_id, voter_id, card_id, pins, file, t, data, created_at, updated_at, doc_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, p.boardId, p.voterId, p.cardId, json(Array.isArray(data.pins) ? data.pins : []), str(data.file), str(data.t), ...common, at, ev.seq);
      commentText(q, o, p.boardId, p.cardId, p.voterId);
      return;
    case 'board_log':
      q.run(`INSERT OR REPLACE INTO board_log (owner_id, board_id, log_id, voter_id, card_id, n, action, v, prev, text, t, data, created_at, doc_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o, p.boardId, p.logId, voterId, str(data.item), num(data.n), String(data.action ?? ''), str(data.v), str(data.prev), str(data.text), str(data.t), ...common, ev.seq);
      return;
  }
}

export interface CardText { title: string | null; prompt: string | null; description: string | null; why: string | null; pairA: string | null; pairB: string | null; image: string | null }
export interface BoardCard { id: string; n: number | null; sitting: number; position: number; kind: string | null; judge: string | null; section: string | null; family: string | null; text: CardText; rev: string }

/** A card's wording, as the person reads it. */
export function cardText(it: J): CardText {
  const a = obj(it.a); const b = obj(it.b);
  const pair = (x: J | undefined): string | null => (x ? [str(x.label), str(x.sub)].filter(Boolean).join(': ') || null : null);
  return {
    title: str(it.title) ?? str(it.statement) ?? null,
    prompt: str(it.prompt) ?? null,
    description: [str(it.desc), str(it.idea), str(it.description)].filter(Boolean).join('\n') || null,
    why: str(it.why) ?? null,
    pairA: pair(a), pairB: pair(b),
    image: str(it.file) ?? str(a?.file) ?? null,
  };
}

/** sha256 of a card's wording: a prediction names the rev it saw, so a reworded card is not scored as the same question. */
export function cardRev(it: J): string {
  const t = cardText(it);
  return crypto.createHash('sha256').update(JSON.stringify([t.title, t.prompt, t.description, t.why, t.pairA, t.pairB, t.image, str(it.kind) ?? null, str(it.judge) ?? null])).digest('hex');
}

// Use the same card order and round assignment as packages/board so Taste counts match the displayed board.
export function boardCards(spec: unknown): BoardCard[] {
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
  const out: BoardCard[] = [];
  const s0 = (spec && typeof spec === 'object' ? spec : {}) as J;
  for (const s of list(s0.sections)) for (const f of list(s.families)) for (const it of list(f.items)) {
    if (typeof it.id !== 'string' || it.kind === 'placeholder') continue;
    const own = cardSitting(it, f, s);
    out.push({
      id: it.id, n: num(it.n), sitting: own, position: out.length, kind: str(it.kind) ?? null, judge: str(it.judge) ?? str(f.judge) ?? null,
      section: str(s.id) ?? null, family: str(f.id) ?? null, text: cardText(it), rev: cardRev(it),
    });
  }
  return out;
}
