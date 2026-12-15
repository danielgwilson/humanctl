// Seal each prediction with its probabilities, selected answer, reasoning and
// the context available to the predictor. The server records the card revision
// so a changed question cannot count toward the original prediction.

import { z } from '@hono/zod-openapi';

import { CardId, IsoTime } from './common.ts';

export const PredictionIn = z.strictObject({
  cardId: CardId,
  odds: z.record(z.string(), z.number().min(0).max(1)).openapi({ description: 'A probability for every answer of the card, summing to 1.', example: { agree: 0.6, partly: 0.3, disagree: 0.1 } }),
  pick: z.string().max(64).optional().openapi({ description: 'Defaults to the answer with the highest odds.' }),
  why: z.string().max(2000).optional(),
  contextRef: z.unknown().optional().openapi({ description: 'What the predictor was shown: earlier cards, notes, leanings.' }),
});

export const PredictionsRequest = z.strictObject({
  predictor: z.string().trim().min(1).max(64).optional().openapi({ description: "Who predicts; defaults to the board's meta.agent, else Claude." }),
  predictions: z.array(PredictionIn).min(1).max(2000),
}).openapi('PredictionsRequest');
export type PredictionsRequest = z.output<typeof PredictionsRequest>;

export const PredictionsResponse = z.object({
  ok: z.literal(true),
  boardId: z.string(),
  predictor: z.string(),
  sealed: z.number().int(),
  sealedAt: IsoTime,
  afterVote: z.array(z.string()).openapi({ description: 'Cards the person had already voted on when these were sealed. Kept; a score leaves out a row sealed after the vote, or it counts as a hit.' }),
}).openapi('PredictionsResponse');
