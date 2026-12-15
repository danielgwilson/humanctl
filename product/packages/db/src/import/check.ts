// The check after an import. It re-reads the source copy on its own and
// compares it with the database, and every difference is a problem:
//   - every file has an import_files row and a blob whose bytes hash to it
//   - every record (each log line, each board document line, each manifest,
//     each token entry) has an import_records row with the same text
//   - every record that became an event points at an event that exists
//   - per board, the owner's votes, notes, pins, voters and log, folded from
//     the source lines on their own, equal the projected rows
//   - the feed, folded from the source on its own (check-feed.ts), equals the
//     projected posts, notes, asks, replies and reactions
//   - rows the new app wrote last (a vote, note, post, reply or reaction the
//     owner changed there after an import, app-writes.ts) are counted in
//     inApp and left out of both comparisons above
//   - every call in a board's JSON has its predictions row
//   - the owner's voter is linked to the owner, has documents when anyone
//     does, and has more document lines than any other voter
//   - raw records carry only the expected reason codes (other-voter,
//     no-event-type, cache) unless the run allows another code by name
//   - nothing in the store was skipped (symlinks, special files, folders that
//     cannot be read) unless the run allows it
// Every raw record is counted by kind and by reason.

import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import type { BlobStore } from '../blobs.ts';
import { obj, parseJson, Statements, type J } from '../sql.ts';
import { boardCalls, boardDocKind, boardDocVoter, boardIds, boardJsonFromPage, BOARDS_DIR } from './boards.ts';
import { appWrites, type AppWrites } from './app-writes.ts';
import { checkFeed, type FeedCounts } from './check-feed.ts';
import { FEED_FILE, feedKind, numberedLines } from './feed.ts';
import { walkStore, type SkippedEntry } from './files.ts';
import { codeOf, EXPECTED_RAW } from './ledger.ts';
import { DB_SEGMENT_RE, sha256 } from './normalize.ts';
import { voterCounts, type VoterCount } from './owner.ts';
import { TOKENS_FILE } from './tokens.ts';

export interface KindRow { kind: string; source: number; event: number; same: number; raw: number }
export interface BoardRow { boardId: string; lines: number; votes: number; notes: number; pins: number; voters: number; log: number; otherVoters: number; predictions: number; inApp: number }
export interface CheckReport {
  ok: boolean;
  problems: string[];
  files: { source: number; matched: number; bytes: number };
  kinds: KindRow[];
  boards: BoardRow[];
  rawReasons: Record<string, number>;
  rawCodes: Record<string, number>;
  /** Imported text fields shorter than their source: the import's own tally plus what this check finds. Any entry fails the check. */
  clipped: Record<string, number>;
  skipped: SkippedEntry[];
  voters: VoterCount[];
  feed: FeedCounts;
  /** Rows the new app wrote last, left out of the comparison: board documents and feed items (posts, notes, asks, replies, reactions). */
  inApp: { boardDocs: number; feedItems: number };
  /** Calls in the boards' current JSON; each has its predictions row. */
  predictions: number;
}

const BOARD_TABLES = { voters: 'board_voters', log: 'board_log', votes: 'votes', notes: 'board_notes', pins: 'pins' } as const;
type DocTable = typeof BOARD_TABLES[keyof typeof BOARD_TABLES];

export interface CheckOptions {
  /** Raw reason codes this run accepts beyond other-voter, no-event-type and cache (for example a torn last line: not-json). */
  allowRaw?: readonly string[];
  /** Accept symlinks, special files and unreadable folders in the store (they are still listed). */
  allowSkipped?: boolean;
}

export function checkImport(db: DatabaseSync, blobs: BlobStore, store: string, ownerId: string, ownerVoter: string, opts: CheckOptions = {}): CheckReport {
  const q = new Statements(db);
  const problems: string[] = [];
  const problem = (s: string): void => { if (problems.length < 200) problems.push(s); else if (problems.length === 200) problems.push('more problems not listed'); };
  const kinds = new Map<string, KindRow>();
  const rawReasons: Record<string, number> = {};
  const rawCodes: Record<string, number> = {};

  // 1. Files.
  const walk = walkStore(store);
  const files = walk.files;
  for (const x of walk.skipped) if (!opts.allowSkipped) problem(`store entry ${x.path} was not copied: ${x.why} (allow with --allow-skipped)`);
  let matched = 0; let bytes = 0;
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(store, ...rel.split('/')));
    const sha = sha256(buf);
    bytes += buf.length;
    const row = q.get('SELECT 1 AS ok FROM import_files WHERE owner_id = ? AND path = ? AND sha256 = ?', ownerId, rel, sha);
    if (!row) problem(`file ${rel}: no import_files row with its sha256`);
    else if (!blobs.verify(sha)) problem(`file ${rel}: its blob is missing or does not hash to ${sha.slice(0, 12)}`);
    else matched += 1;
  }

  // 2. Records, one by one.
  const seeRecord = (file: string, line: number, raw: string, kind: string): void => {
    const r = q.get('SELECT outcome, event_id, reason FROM import_records WHERE owner_id = ? AND file = ? AND line = ? AND sha256 = ?', ownerId, file, line, sha256(raw));
    const k = kinds.get(kind) ?? { kind, source: 0, event: 0, same: 0, raw: 0 };
    kinds.set(kind, k);
    k.source += 1;
    if (!r) { problem(`${file}${line ? `:${line}` : ''} (${kind}): no import record with this text`); return; }
    const outcome = String(r.outcome) as 'event' | 'same' | 'raw';
    k[outcome] += 1;
    if (outcome === 'raw') {
      const reason = String(r.reason);
      rawReasons[`${kind}: ${reason}`] = (rawReasons[`${kind}: ${reason}`] ?? 0) + 1;
      rawCodes[codeOf(reason)] = (rawCodes[codeOf(reason)] ?? 0) + 1;
    }
    else if (!q.get('SELECT 1 AS ok FROM events WHERE id = ?', r.event_id)) problem(`${file}:${line} (${kind}): its event ${String(r.event_id)} is missing`);
  };
  const read = (rel: string): string | null => { try { return fs.readFileSync(path.join(store, ...rel.split('/')), 'utf8'); } catch { return null; } };

  const feedText = read(FEED_FILE) ?? '';
  for (const { line, raw } of numberedLines(feedText)) seeRecord(FEED_FILE, line, raw, feedKind(raw));

  const app = appWrites(q, ownerId);
  const boards: BoardRow[] = [];
  let predictions = 0;
  for (const id of boardIds(store)) {
    const manifest = read(`${BOARDS_DIR}/${id}/deck.json`);
    if (manifest !== null) {
      seeRecord(`${BOARDS_DIR}/${id}/deck.json`, 0, manifest, 'board manifest');
      const rec = q.get(`SELECT outcome FROM import_records WHERE owner_id = ? AND file = ? AND line = 0 AND sha256 = ?`, ownerId, `${BOARDS_DIR}/${id}/deck.json`, sha256(manifest));
      if (rec?.outcome !== 'raw' && !q.get('SELECT 1 AS ok FROM boards WHERE owner_id = ? AND board_id = ?', ownerId, id)) problem(`board ${id}: manifest imported but no boards row`);
      if (rec?.outcome !== 'raw') predictions += checkCalls(q, ownerId, ownerVoter, id, manifest, read, problem);
    }
    const lines = numberedLines(read(`${BOARDS_DIR}/${id}/db.jsonl`) ?? '');
    for (const { line, raw } of lines) seeRecord(`${BOARDS_DIR}/${id}/db.jsonl`, line, raw, boardDocKind(raw));
    boards.push({ ...checkBoardDocs(q, ownerId, ownerVoter, id, lines.map((l) => l.raw), app, problem), predictions: Number(q.get('SELECT COUNT(*) AS n FROM predictions WHERE owner_id = ? AND board_id = ?', ownerId, id)?.n) });
  }

  const tokensText = read(TOKENS_FILE);
  if (tokensText !== null) {
    let tokens: J | undefined;
    try { tokens = obj(JSON.parse(tokensText)); } catch { tokens = undefined; }
    if (!tokens) seeRecord(TOKENS_FILE, 0, tokensText, 'token');
    else for (const sha of Object.keys(tokens).sort()) seeRecord(TOKENS_FILE, 0, JSON.stringify({ [sha]: tokens[sha] }), 'token');
  }

  // 3. Every event a record points at exists (also for records from earlier imports).
  const dangling = Number(q.get(`SELECT COUNT(*) AS n FROM import_records r LEFT JOIN events e ON e.id = r.event_id WHERE r.owner_id = ? AND r.outcome <> 'raw' AND e.id IS NULL`, ownerId)?.n);
  if (dangling) problem(`${dangling} import records point at events that do not exist`);

  // 4. The feed, folded on its own, at full length. Then the import's own tally of shortened fields.
  const clipped: Record<string, number> = {};
  const feed = checkFeed(q, ownerId, ownerVoter, feedText, app, problem, clipped);
  const last = q.get('SELECT unplaced FROM imports WHERE owner_id = ? ORDER BY started_at DESC LIMIT 1', ownerId);
  const tallied = (obj(parseJson<J>(last?.unplaced, {}).clipped) ?? {}) as Record<string, number>;
  for (const [f, n] of Object.entries(tallied)) {
    if (!n) continue;
    clipped[`import:${f}`] = n;
    problem(`the import shortened ${n} ${f} field${n > 1 ? 's' : ''}; imported text is never cut`);
  }

  // 5. Raw records: only the expected reasons pass.
  const allowed = new Set<string>([...EXPECTED_RAW, ...(opts.allowRaw ?? [])]);
  for (const [code, n] of Object.entries(rawCodes)) if (!allowed.has(code)) problem(`${n} records kept raw with reason ${code}; see rawReasons (allow with --allow-raw ${code})`);

  // 6. The owner's voter: linked to the owner, and the one whose documents these mostly are.
  const voters = voterCounts(store);
  const linked = q.all('SELECT voter_id FROM voters WHERE owner_id = ? AND user_id = ?', ownerId, ownerId).map((r) => String(r.voter_id));
  if (!linked.includes(ownerVoter)) problem(`the owner's voter ${ownerVoter} is not linked to the owner (linked: ${linked.join(', ') || 'none'})`);
  const mine = voters.find((v) => v.voter === ownerVoter)?.lines ?? 0;
  const others = voters.filter((v) => v.voter !== ownerVoter);
  if (mine === 0 && others.length) problem(`the owner's voter ${ownerVoter} has no board documents, while ${others.map((v) => `${v.voter} has ${v.lines}`).join(', ')}; the owner's voter is wrong (pass --owner-voter)`);
  else for (const v of others) if (v.lines > mine) problem(`voter ${v.voter} has ${v.lines} board document lines, more than the owner's voter ${ownerVoter} (${mine}); the owner's voter is probably wrong`);

  return {
    ok: problems.length === 0, problems,
    files: { source: files.length, matched, bytes },
    kinds: [...kinds.values()].sort((a, b) => a.kind.localeCompare(b.kind)),
    boards, rawReasons, rawCodes, clipped, skipped: walk.skipped, voters, feed, predictions,
    inApp: { boardDocs: boards.reduce((n, b) => n + b.inApp, 0), feedItems: feed.inApp },
  };
}

/** Folds one board's document lines for the owner, as the projector should, and compares with the projected rows. */
function checkBoardDocs(q: Statements, ownerId: string, ownerVoter: string, boardId: string, lines: string[], app: AppWrites, problem: (s: string) => void): BoardRow {
  const fold: Record<DocTable, Map<string, J>> = { board_voters: new Map(), board_log: new Map(), votes: new Map(), board_notes: new Map(), pins: new Map() };
  let otherVoters = 0;
  for (const raw of lines) {
    let l: J;
    try { l = JSON.parse(raw) as J; } catch { continue; }
    const segs = typeof l.path === 'string' ? l.path.split('/') : [];
    if (typeof l.v !== 'number' || !segs.length || segs.length % 2 || segs.length > 16 || !segs.every((s) => DB_SEGMENT_RE.test(s)) || !['set', 'update', 'delete'].includes(l.op as string)) continue;
    const data = obj(l.data) ?? {};
    const voter = boardDocVoter(segs, data);
    if (voter !== null && voter !== ownerVoter) { otherVoters += 1; continue; }
    let table: DocTable | undefined; let key = '';
    if (segs.length === 2 && segs[0] === 'voters') { table = 'board_voters'; key = segs[1]!; }
    else if (segs.length === 2 && segs[0] === 'log') { table = 'board_log'; key = segs[1]!; }
    else if (segs.length === 4 && segs[0] === 'snap' && (segs[2] === 'votes' || segs[2] === 'notes' || segs[2] === 'pins')) { table = BOARD_TABLES[segs[2]]; key = `${segs[1]!}/${segs[3]!}`; }
    if (!table) continue;
    const m = fold[table];
    if (l.op === 'delete') m.delete(key);
    else m.set(key, l.op === 'update' && m.has(key) ? { ...m.get(key), ...data } : data);
  }
  let skippedInApp = 0;
  for (const table of Object.keys(fold) as DocTable[]) {
    const keyCols = table === 'board_log' ? 'log_id' : table === 'board_voters' ? 'voter_id' : `voter_id || '/' || card_id`;
    const rows = q.all(`SELECT ${keyCols} AS k, data FROM ${table} WHERE owner_id = ? AND board_id = ?`, ownerId, boardId);
    // A row the new app wrote last is the owner's newer word: counted, and compared with nothing.
    const inApp = (k: string): boolean => app.boardDocs.has(`${table}\t${boardId}\t${k}`);
    const want = new Map([...fold[table]].filter(([k]) => !inApp(k)));
    const got = new Map(rows.filter((r) => !inApp(String(r.k))).flatMap((r): Array<[string, string]> => {
      const k = String(r.k);
      if (table !== 'pins') return [[k, String(r.data)]];
      // Exclude comments converted from notes (`data.fromNote`) when comparing with the source.
      // Ignore a pins row that only held the converted note.
      const d = JSON.parse(String(r.data)) as J;
      if (typeof d.fromNote !== 'number') return [[k, String(r.data)]];
      if (app.boardDocs.has(`board_notes\t${boardId}\t${k}`)) return []; // the app wrote that note last: the owner's newer word
      const list = (Array.isArray(d.pins) ? d.pins : []).filter((p) => (p as J).n !== d.fromNote);
      const rest: J = { ...d, pins: list };
      delete rest.fromNote;
      return !want.has(k) && list.length === 0 ? [] : [[k, JSON.stringify(rest)]];
    }));
    skippedInApp += new Set([...rows.map((r) => String(r.k)), ...fold[table].keys()].filter(inApp)).size;
    if (got.size !== want.size) problem(`board ${boardId}: ${table} has ${got.size} rows, the source folds to ${want.size}`);
    for (const [k, data] of want) {
      const g = got.get(k);
      if (g === undefined) problem(`board ${boardId}: ${table} ${k} is missing`);
      else if (g !== JSON.stringify(data)) problem(`board ${boardId}: ${table} ${k} differs from the source`);
    }
  }
  return { boardId, lines: lines.length, predictions: 0, votes: fold.votes.size, notes: fold.board_notes.size, pins: fold.pins.size, voters: fold.board_voters.size, log: fold.board_log.size, otherVoters, inApp: skippedInApp };
}

/** Every call in a board's JSON has its sealed prediction row (pick and card rev equal). Returns how many calls there are. */
function checkCalls(q: Statements, ownerId: string, ownerVoter: string, boardId: string, manifestRaw: string, read: (rel: string) => string | null, problem: (s: string) => void): number {
  let m: J | undefined;
  try { m = obj(JSON.parse(manifestRaw)); } catch { return 0; }
  const spec = boardJsonFromPage(read(`${BOARDS_DIR}/${boardId}/files/${String(m?.entry)}`) ?? '') ?? {};
  const calls = boardCalls(spec, ownerVoter);
  for (const c of calls) {
    const row = q.get('SELECT 1 AS ok FROM predictions WHERE owner_id = ? AND board_id = ? AND card_id = ? AND predictor = ? AND voter_id = ? AND pick = ? AND card_rev = ?',
      ownerId, boardId, c.cardId, c.predictor, c.voterId, c.pick, c.cardRev);
    if (!row) problem(`board ${boardId}: the call on ${c.cardId} by ${c.predictor} has no predictions row`);
  }
  return calls.length;
}
