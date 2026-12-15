// The raw reactions across boards (GET /api/taste-export): each vote, note and pin of one voter with its card's content
// and its board's context. Read only. Nothing is scored, summed or turned into a rule.

import { judgeAnswers, type TasteExportResponse, type TasteReaction } from '@humanctl/api';
import { parseJson, Statements, type J, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import { boardRowHidden, hideState } from './hidden.ts';

export interface TasteExportFilter { project?: string | undefined; agent?: string | undefined; since?: number | undefined }

const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const same = (a: string | null, b: string): boolean => a !== null && a.toLowerCase() === b.toLowerCase();
/** A reaction's time: the client's own when it reads as a time, else when the server stored it (as the score does). */
const when = (t: unknown, stored: unknown): string => (typeof t === 'string' && Number.isFinite(Date.parse(t)) ? new Date(t).toISOString() : String(stored));

export function readTasteExport(db: DatabaseSync, ownerId: string, host: string | null, voterId: string | null, showHidden: boolean, f: TasteExportFilter): Pick<TasteExportResponse, 'boards' | 'reactions'> {
  if (!voterId) return { boards: 0, reactions: [] };
  const q = new Statements(db);
  const h = hideState(db, ownerId);
  const rows = q.all('SELECT * FROM boards WHERE owner_id = ? AND (? IS NULL OR host = ?) ORDER BY board_id', ownerId, host, host)
    .filter((r) => showHidden || !boardRowHidden(h, r))
    .filter((r) => {
      const origin = parseJson<J>(r.origin, {});
      return (f.agent === undefined || same(s(r.agent), f.agent)) && (f.project === undefined || same(s(origin.project) ?? s(origin.repo), f.project));
    });
  const out: TasteReaction[] = [];
  let boards = 0;
  for (const r of rows) {
    const boardId = String(r.board_id);
    const origin = parseJson<J>(r.origin, {});
    const spec = parseJson<J>(r.spec, {});
    const board = { id: boardId, title: String(r.title), summary: s(r.summary), agent: s(r.agent), project: s(origin.project) ?? s(origin.repo), repo: s(origin.repo), host: s(r.host), createdAt: String(r.created_at), updatedAt: String(r.updated_at) };
    const sections = new Map((Array.isArray(spec.sections) ? spec.sections as J[] : []).map((x) => [String(x.id), s(x.title) ?? s(x.kicker)] as const));
    const cards = new Map(q.all('SELECT * FROM board_cards WHERE owner_id = ? AND board_id = ?', ownerId, boardId).map((c: Row) => {
      const sec = s(c.section_id);
      return [String(c.card_id), {
        id: String(c.card_id), n: typeof c.n === 'number' ? c.n : null,
        title: s(c.title), prompt: s(c.prompt), description: s(c.description), why: s(c.why), pairA: s(c.pair_a), pairB: s(c.pair_b), image: s(c.image),
        kind: s(c.kind), judge: s(c.judge), answers: judgeAnswers(spec, s(c.judge) ?? ''),
        section: sec ? { id: sec, title: sections.get(sec) ?? null } : null,
      }] as const;
    }));
    const from = [boardId, voterId] as const;
    const common = (cardId: string, at: string) => ({ boardId, cardId, voterId, at, board, card: cards.get(cardId) ?? null });
    const mine: TasteReaction[] = [];
    for (const x of q.all("SELECT card_id, v, t, src, updated_at FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND v <> ''", ownerId, ...from)) {
      mine.push({ kind: 'vote', ...common(String(x.card_id), when(x.t, x.updated_at)), value: String(x.v), source: s(x.src) });
    }
    for (const x of q.all('SELECT card_id, pins, t, updated_at FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ?', ownerId, ...from)) {
      const pins = parseJson<unknown[]>(x.pins, []).filter((p): p is { n: number; x?: number; y?: number; text?: string; t?: string } => !!p && typeof p === 'object' && typeof (p as J).n === 'number' && ((p as J).x === undefined || typeof (p as J).x === 'number') && ((p as J).y === undefined || typeof (p as J).y === 'number'));
      if (pins.length) mine.push({ kind: 'pin', ...common(String(x.card_id), when(x.t, x.updated_at)), value: pins });
    }
    const kept = mine.filter((x) => f.since === undefined || Date.parse(x.at) >= f.since);
    if (kept.length) boards += 1;
    out.push(...kept);
  }
  out.sort((a, b) => b.at.localeCompare(a.at) || a.boardId.localeCompare(b.boardId) || a.cardId.localeCompare(b.cardId) || a.kind.localeCompare(b.kind));
  return { boards, reactions: out };
}
