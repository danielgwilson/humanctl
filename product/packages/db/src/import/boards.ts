// Import decks/<id>/deck.json as board.put plus board.sitting and board.opened when present.
// Each line in decks/<id>/db.jsonl describes one document write. Preserve other voters’ documents
// verbatim as raw records outside the projections. files.ts copies built pages, images and audio as blobs.

import fs from 'node:fs';
import path from 'node:path';

import type { ActorRef } from '../events.ts';
import { cardRev } from '../project-boards.ts';
import { obj, str, type J } from '../sql.ts';
import { numberedLines } from './feed.ts';
import { raw as rawOutcome, type Ledger, type Outcome } from './ledger.ts';
import { DB_SEGMENT_RE, BOARD_ID_RE, normalizeOrigin, strip } from './normalize.ts';

// The import store keeps boards under decks/<id>/ with a deck.json manifest. Those names are on disk, so they stay.
export const BOARDS_DIR = 'decks';
const DOC_EVENT: Record<string, string> = { votes: 'vote.set', notes: 'board_note.set', pins: 'pin.set' };

/** The kind a board document line is counted under: its collection, or why it has none. Shared with the check. */
export function boardDocKind(line: string): string {
  let l: unknown;
  try { l = JSON.parse(line); } catch { return 'board doc (not JSON)'; }
  const o = obj(l);
  const segs = o && typeof o.path === 'string' ? o.path.split('/') : [];
  if (!segs.length) return 'board doc (no path)';
  if (segs[0] === 'snap' && segs.length >= 3) return `board doc snap/${segs[2] ?? ''}`;
  return `board doc ${segs[0] ?? ''}`;
}

/** The voter a board document belongs to, or null when it names none. */
export function boardDocVoter(segs: string[], data: J): string | null {
  if (segs[0] === 'voters' || segs[0] === 'snap') return segs[1] ?? null;
  if (segs[0] === 'log') return typeof data.voter === 'string' ? data.voter : null;
  return null;
}

/** Read the board JSON from a built page’s board-data script, or return null. */
export function boardJsonFromPage(html: string): J | null {
  const m = /<script id="board-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const spec = JSON.parse(m[1]!.replace(/<\\\//g, '</').replace(/<\\!--/g, '<!--')) as unknown;
    const o = obj(spec);
    return o && Object.keys(o).length ? o : null;
  } catch { return null; }
}

export interface SealedCall { cardId: string; predictor: string; voterId: string; pick: string; why: string | null; cardRev: string }

/** Read predictions from `call` for the board’s agent, `callsBy.<predictor>` for other agents,
 *  and `calls.<voter>` for individual voters. Keep voter-specific predictions only for the owner. */
export function boardCalls(spec: J, ownerVoter: string): SealedCall[] {
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
  const agent = str(obj(spec.meta)?.agent) || 'Claude';
  const out: SealedCall[] = [];
  for (const s of list(spec.sections)) for (const f of list(s.families)) for (const it of list(f.items)) {
    if (typeof it.id !== 'string' || it.kind === 'placeholder') continue;
    const rev = cardRev(it);
    const add = (c: unknown, predictor: string, voterId: string): void => {
      const o = obj(c);
      if (o && typeof o.v === 'string' && o.v) out.push({ cardId: it.id as string, predictor, voterId, pick: o.v, why: str(o.why) ?? null, cardRev: rev });
    };
    add(it.call, agent, '');
    for (const [id, c] of Object.entries(obj(it.callsBy) ?? {})) add(c, id, '');
    add(obj(it.calls)?.[ownerVoter], agent, ownerVoter);
  }
  return out;
}

export interface BoardsContext { ledger: Ledger; store: string; ownerId: string; ownerVoter: string }

export function boardIds(store: string): string[] {
  try { return fs.readdirSync(path.join(store, BOARDS_DIR), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { return []; }
}

export function importBoards(ctx: BoardsContext): void {
  for (const id of boardIds(ctx.store)) importBoard(ctx, id);
}

function importBoard(ctx: BoardsContext, id: string): void {
  const { ledger, store, ownerId, ownerVoter } = ctx;
  const human: ActorRef = `user:${ownerId}`;
  const dir = path.join(store, BOARDS_DIR, id);
  const rel = (f: string): string => `${BOARDS_DIR}/${id}/${f}`;
  const read = (f: string): string | null => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return null; } };

  // 1. The manifest: one record for the whole file.
  const manifestRaw = read('deck.json');
  if (manifestRaw !== null) {
    const rec = { file: rel('deck.json'), line: 0, raw: manifestRaw, kind: 'board manifest', boardId: id };
    ledger.record(rec, manifest(manifestRaw));
  }

  function manifest(raw: string): Outcome {
    if (!BOARD_ID_RE.test(id)) return rawOutcome('unsafe-id', 'board folder with an id today does not accept');
    let m: J | undefined;
    try { m = obj(JSON.parse(raw)); } catch { return rawOutcome('not-json', 'manifest that is not JSON'); }
    if (!m || m.id !== id) return rawOutcome('malformed', 'manifest whose id differs from its folder');
    const spec = boardJsonFromPage(read(path.join('files', String(m.entry))) ?? '') ?? {};
    const meta = obj(spec.meta) ?? {};
    const sitting = typeof meta.sitting === 'number' && meta.sitting >= 1 ? Math.floor(meta.sitting) : 1;
    const origin = normalizeOrigin(m.origin);
    const b = { actor: (origin ? `machine:${String(origin.host)}` : human) as ActorRef, source: 'import:board-manifest', origin };
    const updatedAt = String(m.updatedAt);
    const put = ledger.emit({ ...b, type: 'board.put', key: `board-manifest:${id}:${updatedAt}`, at: updatedAt, payload: strip({
      boardId: id, boardKey: typeof m.boardId === 'string' ? m.boardId : undefined, title: m.title, summary: m.summary, agent: m.agent, origin: origin ?? undefined,
      cards: m.cards, voters: m.voters, solo: m.solo === true, sitting, entry: m.entry, files: m.files, bytes: m.bytes, spec, change: m.change,
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : undefined,
    }) });
    if (put.outcome !== 'raw') {
      for (const c of boardCalls(spec, ownerVoter)) {
        ledger.emit({ ...b, type: 'prediction.seal', key: `board-call:${id}:${c.cardId}:${c.predictor}:${c.voterId}:${c.cardRev}:${c.pick}`, at: updatedAt, payload: {
          boardId: id, cardId: c.cardId, predictor: c.predictor, ...(c.voterId ? { voterId: c.voterId } : {}), odds: {}, pick: c.pick, ...(c.why !== null ? { why: c.why } : {}), cardRev: c.cardRev, sealedAt: updatedAt,
        } });
      }
    }
    if (typeof m.openSitting === 'number') ledger.emit({ ...b, actor: human, type: 'board.sitting', key: `board-manifest:${id}:sitting:${m.openSitting}`, at: updatedAt, payload: { boardId: id, sitting: m.openSitting } });
    if (typeof m.openedAt === 'string') ledger.emit({ ...b, actor: human, type: 'board.opened', key: `board-manifest:${id}:opened:${m.openedAt}`, at: m.openedAt, payload: { boardId: id, at: m.openedAt } });
    return put;
  }

  // 2. The documents, in file order.
  for (const { line, raw } of numberedLines(read('db.jsonl') ?? '')) {
    ledger.record({ file: rel('db.jsonl'), line, raw, kind: boardDocKind(raw), boardId: id }, doc(raw));
  }

  function doc(raw: string): Outcome {
    let l: J;
    try { l = JSON.parse(raw) as J; } catch { return rawOutcome('not-json', 'document line that is not JSON (a torn write)'); }
    const segs = typeof l.path === 'string' ? l.path.split('/') : [];
    if (typeof l.v !== 'number' || !segs.length || segs.length % 2 || segs.length > 16 || !segs.every((s) => DB_SEGMENT_RE.test(s)) || !['set', 'update', 'delete'].includes(l.op as string)) {
      return rawOutcome('malformed', 'document line today skips');
    }
    const data = obj(l.data) ?? {};
    const voter = boardDocVoter(segs, data);
    if (voter !== null && voter !== ownerVoter) return rawOutcome('other-voter', 'another voter (kept out until multiplayer)');
    const e = { actor: human, source: 'import:board-db', origin: null, at: String(l.t), key: `board-db:${id}:${l.v}:${String(l.path)}` };
    const d = { boardId: id, op: l.op, data };
    if (segs.length === 2 && segs[0] === 'voters') return ledger.emit({ ...e, type: 'board.voter', payload: { ...d, voterId: segs[1] } });
    if (segs.length === 2 && segs[0] === 'log') return ledger.emit({ ...e, type: 'board.log', payload: { ...d, logId: segs[1] } });
    const type = segs.length === 4 && segs[0] === 'snap' ? DOC_EVENT[segs[2]!] : undefined;
    if (type) return ledger.emit({ ...e, type, payload: { ...d, voterId: segs[1], cardId: segs[3] } });
    return rawOutcome('no-event-type', `document under ${segs[0]}/${segs[0] === 'snap' ? `<voter>/${segs[2] ?? ''}` : ''} has no event type yet`);
  }
}
