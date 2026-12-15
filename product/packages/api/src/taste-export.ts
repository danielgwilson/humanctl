// GET /api/taste-export: the person's raw reactions across boards, for an agent to weigh. Each vote, note and pin
// comes with its card's content, its board's context, its date and whose it is. Nothing is scored, summed or ruled.

import { z } from '@hono/zod-openapi';

import { IsoTime } from './common.ts';
import { HiddenQuery } from './hidden.ts';

export const TasteExportQuery = HiddenQuery.extend({
  project: z.string().trim().min(1).max(128).optional().openapi({ param: { name: 'project', in: 'query' }, description: "Only boards whose project is this: the board's origin.project, else its origin.repo (what the page shows as its project). Exact match, ignoring case." }),
  agent: z.string().trim().min(1).max(128).optional().openapi({ param: { name: 'agent', in: 'query' }, description: "Only boards this agent put: the board's agent name (meta.agent or --agent). Exact match, ignoring case." }),
  since: z.string().trim().min(1).max(64).optional().openapi({ param: { name: 'since', in: 'query' }, description: 'Only reactions made at or after this time: an ISO date or time.', example: '2026-12-01' }),
});

export const TasteExportBoard = z.object({
  id: z.string(), title: z.string(),
  summary: z.string().nullable(), agent: z.string().nullable(), project: z.string().nullable(), repo: z.string().nullable(), host: z.string().nullable(),
  createdAt: IsoTime, updatedAt: IsoTime,
}).openapi('TasteExportBoard');

export const TasteExportCard = z.object({
  id: z.string(), n: z.number().int().nullable(),
  title: z.string().nullable(), prompt: z.string().nullable(), description: z.string().nullable(), why: z.string().nullable(),
  pairA: z.string().nullable(), pairB: z.string().nullable(), image: z.string().nullable(),
  kind: z.string().nullable(), judge: z.string().nullable(),
  answers: z.array(z.string()).openapi({ description: "The answers the card's judge offers, in order." }),
  section: z.object({ id: z.string(), title: z.string().nullable() }).nullable(),
}).openapi('TasteExportCard');

const Common = {
  boardId: z.string(), cardId: z.string(),
  voterId: z.string().openapi({ description: 'Whose reaction it is: the voter slug on the board.' }),
  at: IsoTime.openapi({ description: "When it was made: the client's time when it reads as a time, else when the server stored it." }),
  board: TasteExportBoard,
  card: TasteExportCard.nullable().openapi({ description: 'The card as the current build holds it; null when a later build removed it.' }),
};

export const TasteReaction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('vote'), ...Common, value: z.string().openapi({ description: "The answer, as the card's judge names it." }), source: z.string().nullable().openapi({ description: "'carried' for an answer carried from another copy of the board." }) }),
  z.object({ kind: z.literal('note'), ...Common, value: z.string().openapi({ description: "The note's text." }), source: z.string().nullable().openapi({ description: "'talk-track' for words from the recording." }) }),
  z.object({ kind: z.literal('pin'), ...Common, value: z.array(z.object({ n: z.number(), x: z.number().optional(), y: z.number().optional(), text: z.string().optional(), t: z.string().optional() })).openapi({ description: "The card's comments: marks on the picture (x and y from 0 to 1 from the upper left) and, with no x and y, top-level comments on the card." }) }),
]).openapi('TasteReaction');

export const TasteExportResponse = z.object({
  ok: z.literal(true),
  filters: z.object({ project: z.string().nullable(), agent: z.string().nullable(), since: IsoTime.nullable() }),
  boards: z.number().int().openapi({ description: 'Boards that matched the filters and held a reaction.' }),
  reactions: z.array(TasteReaction).openapi({ description: 'Newest first. Raw: no score, summary or rule is added.' }),
}).openapi('TasteExportResponse');
export type TasteExportResponse = z.output<typeof TasteExportResponse>;
export type TasteReaction = z.output<typeof TasteReaction>;
