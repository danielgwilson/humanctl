// Agents seal predictions with odds covering every answer and summing to 1. The pick defaults to the answer with the
// highest odds. Record the wording at the time of the prediction using cardRev from the board JSON.
// Keep predictions made after a vote and identify them in afterVote because the agent could already have seen the
// answer. The board view shows each card's latest prediction (reads/boards.ts predictionsFor).

import { judgeAnswers, routes, votableCards } from '@humanctl/api';
import { cardRev, parseJson, Statements, type J } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { getBoardRow, ownerVoter } from '../reads/boards.ts';
import { write, type Write } from '../write.ts';

/** A card's item in the board JSON by id. */
function specItem(spec: J, cardId: string): J | null {
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
  for (const sec of list(spec.sections)) for (const f of list(sec.families)) for (const it of list(f.items)) if (it.id === cardId) return it;
  return null;
}

export function predictionRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  app.openapi(routes.predictionsPut, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'board.put', row ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const spec = parseJson<J>(row.spec, {});
    const meta = (spec.meta && typeof spec.meta === 'object' ? spec.meta : {}) as J;
    const body = c.req.valid('json');
    const predictor = body.predictor ?? (typeof meta.agent === 'string' && meta.agent ? meta.agent : 'Claude');
    const cards = new Map(votableCards(spec).map((x) => [x.id, x]));
    const q = new Statements(db);
    const errors: string[] = [];
    const sealedAt = new Date().toISOString();
    const writes: Write[] = [];
    const voter = ownerVoter(db, a.ownerId);
    const afterVote: string[] = [];
    body.predictions.forEach((p, i) => {
      const card = cards.get(p.cardId);
      if (!card) { errors.push(`predictions[${i}]: no votable card ${p.cardId} on this board`); return; }
      const answers = judgeAnswers(spec, card.judge);
      const keys = Object.keys(p.odds);
      const stray = keys.filter((k) => !answers.includes(k));
      const missing = answers.filter((k) => !keys.includes(k));
      if (stray.length || missing.length) { errors.push(`predictions[${i}] (${p.cardId}): odds need exactly the card's answers ${answers.join(', ')}${stray.length ? `; not answers: ${stray.join(', ')}` : ''}${missing.length ? `; missing: ${missing.join(', ')}` : ''}`); return; }
      const sum = Object.values(p.odds).reduce((x, y) => x + y, 0);
      if (Math.abs(sum - 1) > 1e-6) { errors.push(`predictions[${i}] (${p.cardId}): odds sum to ${Number(sum.toFixed(6))}, not 1`); return; }
      const pick = p.pick ?? answers.reduce((best, k) => ((p.odds[k] ?? 0) > (p.odds[best] ?? 0) ? k : best), answers[0]!);
      if (!answers.includes(pick)) { errors.push(`predictions[${i}] (${p.cardId}): pick ${pick} is not an answer of the card`); return; }
      // The wording it predicts, from the board JSON itself (packages/db cardRev, as board_cards.rev is made).
      const item = specItem(spec, p.cardId);
      if (!item) { errors.push(`predictions[${i}] (${p.cardId}): the card is not in the board JSON`); return; }
      // Flag predictions made after the voter answered the card.
      if (voter && q.get(`SELECT 1 AS x FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ? AND v <> ''`, a.ownerId, boardId, voter, p.cardId)) afterVote.push(p.cardId);
      writes.push({ type: 'prediction.seal', payload: {
        boardId, cardId: p.cardId, predictor, odds: p.odds, pick, ...(p.why ? { why: p.why } : {}), cardRev: cardRev(item), ...(p.contextRef !== undefined ? { contextRef: p.contextRef } : {}), sealedAt,
      } });
    });
    if (errors.length) return c.json({ ok: false as const, error: 'nothing was sealed; fix each prediction listed', errors }, 400);
    write(deps, a, 'api', writes);
    return c.json({ ok: true as const, boardId, predictor, sealed: writes.length, sealedAt, afterVote }, 200);
  });
}
