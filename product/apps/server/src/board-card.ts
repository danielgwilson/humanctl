// Each board upload creates or updates a single feed card on the publishing host. Keep existing keys, including
// legacy deck-<board id> keys. New cards use board-<board id>.
// Each sealed call in the board JSON (call, callsBy or calls for the owner's voter) becomes a prediction, just as it
// does on import. A call can include odds for each answer or just a pick with empty odds.
// Write the card and predictions in the board transaction. When the upload has an idempotency key, derive both sets
// of keys from it so a retry adds nothing.

import { judgeAnswers, votableCards } from '@humanctl/api';
import { boardCalls, parseJson, Statements, voterFor, type J } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import type { Actor } from './context.ts';
import { boardCardId, findBoardCard } from './board-card-id.ts';
import type { Write } from './write.ts';

/** Default workspace for a board's feed card. */
export const BOARD_CARD_WORKSPACE = 'boards';

const obj = (v: unknown): J | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? v as J : undefined);

/** Odds a call carries, kept only when every key is an answer of the card and they sum to 1. */
export function callOdds(raw: unknown, answers: string[]): Record<string, number> | null {
  const o = obj(raw);
  if (!o) return null;
  const entries = Object.entries(o);
  if (!entries.length || !entries.every(([k, v]) => answers.includes(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) return null;
  const sum = entries.reduce((a, [, v]) => a + (v as number), 0);
  return Math.abs(sum - 1) < 1e-6 ? Object.fromEntries(entries) as Record<string, number> : null;
}

/** The odds on a card's call in the board JSON, by card id and predictor. */
function oddsIn(spec: J, ownerVoter: string): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!obj(x)) : []);
  const agent = typeof obj(spec.meta)?.agent === 'string' && obj(spec.meta)!.agent ? String(obj(spec.meta)!.agent) : 'Claude';
  for (const s of list(spec.sections)) for (const f of list(s.families)) for (const it of list(f.items)) {
    const id = String(it.id);
    const put = (c: unknown, predictor: string): void => { const odds = obj(c)?.odds; if (odds !== undefined) out.set(`${id}\n${predictor}`, odds as Record<string, unknown>); };
    put(it.call, agent);
    for (const [p, c] of Object.entries(obj(it.callsBy) ?? {})) put(c, p);
    put(obj(it.calls)?.[ownerVoter], agent);
  }
  return out;
}

export function boardPutFollows(db: DatabaseSync, actor: Actor, w: Write, at: string): Write[] {
  if (w.type !== 'board.put' || actor.kind !== 'token') return [];
  const p = w.payload as J;
  const boardId = String(p.boardId);
  const spec = (obj(p.spec) ?? {}) as J;
  const key = (suffix: string): string | null => (w.idempotencyKey ? `${w.idempotencyKey}:${suffix}` : null);
  const origin = obj(p.origin) ?? {};
  // Keep the existing card's workspace on this host so a rebuild from another workspace updates the same card.
  // Otherwise use the stored board's origin, the incoming workspace or the default, in that order.
  const q0 = new Statements(db);
  const found = findBoardCard(db, actor.ownerId, actor.host, boardId, 'workspace');
  const card = found?.row;
  const stored = card ? null : q0.get('SELECT origin FROM boards WHERE owner_id = ? AND board_id = ?', actor.ownerId, boardId);
  const ws = card ? card.workspace : stored ? parseJson<J>(stored.origin, {}).workspace ?? origin.workspace : origin.workspace;
  const workspace = typeof ws === 'string' && ws ? ws : BOARD_CARD_WORKSPACE;
  const out: Write[] = [{
    type: 'post.put',
    idempotencyKey: key('card'),
    // Keep the session on the board. A post with that session would settle its waiting posts.
    origin: { ...Object.fromEntries(Object.entries(origin).filter(([k]) => k !== 'session')), host: actor.host, workspace },
    payload: {
      item: { type: 'post', host: actor.host, workspace, id: found?.id ?? boardCardId(boardId) }, title: String(p.title), status: 'fyi',
      blocks: [{ type: 'board', boardId, cards: Number(p.cards) }],
      ...(typeof p.summary === 'string' ? { summary: p.summary } : {}), ...(typeof p.agent === 'string' ? { agent: p.agent } : {}),
    },
  }];
  const voter = voterFor(db, actor.ownerId) ?? '';
  const cards = new Map(votableCards(spec).map((c) => [c.id, c]));
  const odds = oddsIn(spec, voter);
  const q = new Statements(db);
  for (const c of boardCalls(spec, voter)) {
    const card = cards.get(c.cardId);
    if (!card) continue;
    const answers = judgeAnswers(spec, card.judge);
    const sealed = callOdds(odds.get(`${c.cardId}\n${c.predictor}`), answers) ?? {};
    // A re-put with the same call on the same wording seals nothing new.
    const last = q.get('SELECT pick, card_rev, odds FROM predictions WHERE owner_id = ? AND board_id = ? AND card_id = ? AND predictor = ? AND voter_id = ? ORDER BY sealed_at DESC, seq DESC LIMIT 1',
      actor.ownerId, boardId, c.cardId, c.predictor, c.voterId);
    if (last && last.pick === c.pick && last.card_rev === c.cardRev && last.odds === JSON.stringify(sealed)) continue;
    out.push({
      type: 'prediction.seal',
      idempotencyKey: key(`call:${c.cardId}:${c.predictor}:${c.voterId}`),
      payload: {
        boardId, cardId: c.cardId, predictor: c.predictor, ...(c.voterId ? { voterId: c.voterId } : {}),
        odds: sealed, pick: c.pick, ...(c.why !== null ? { why: c.why } : {}), cardRev: c.cardRev, sealedAt: at,
      },
    });
  }
  return out;
}
