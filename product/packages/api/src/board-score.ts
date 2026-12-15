// GET /api/boards/{boardId}/score compares votes with sealed predictions by section,
// card type and answer position. A request with ?cards=1 also gets individual cards.
// Both the page and the taste profile use scoreBoard from the board package.

import { z } from '@hono/zod-openapi';

import { IsoTime } from './common.ts';
import { HiddenQuery } from './hidden.ts';

const int = z.number().int();
const Split = { called: int, same: int, near: int, far: int };

export const BoardScoreQuery = HiddenQuery.extend({
  cards: z.enum(['0', '1']).optional().openapi({ param: { name: 'cards', in: 'query' }, description: "1 adds each card (today's ?cards=1); a sealed prediction shows only against an answer." }),
});

export const ScoreListCard = z.object({
  id: z.string(), n: int.optional(), title: z.string(), section: z.string(), judge: z.string(), answers: z.array(z.string()),
  vote: z.string().optional(), prediction: z.string().optional(), step: int.nullable(), note: z.boolean(), t: z.string().optional(),
}).openapi('ScoreListCard');

export const BoardScore = z.object({
  id: z.string(), title: z.string(), agent: z.string().nullable(), voter: z.string().nullable(),
  cards: int, sealed: int,
  you: z.object({ voted: int, notes: int, noted: int, middle: int, minutes: int, days: int, firstVoteAt: IsoTime.optional(), lastVoteAt: IsoTime.optional() }),
  predictions: z.object(Split),
  chance: z.number().openapi({ description: 'What picking blind would have matched on the answered predictions.' }),
  sections: z.array(z.object({ id: z.string(), title: z.string(), cards: int, voted: int, notes: int, ...Split })),
  kinds: z.array(z.object({ kind: z.string(), label: z.string(), voted: int, ...Split })),
  matrix: z.array(z.array(int)).openapi({ description: "Rows give the predicted answer position. Columns give the actual answer position. For three options the positions are first, middle and last." }),
  matrix4: z.array(z.array(int)).optional().openapi({ description: 'The same for four-answer cards, when any is answered.' }),
  answers: int,
  list: z.array(ScoreListCard).optional(),
}).openapi('BoardScore');

export const BoardScoreResponse = z.object({ ok: z.literal(true), score: BoardScore }).openapi('BoardScoreResponse');
