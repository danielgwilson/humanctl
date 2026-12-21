// Votes: the signed-in person answers a board card; an agent reads or waits for it.

import { z } from '@hono/zod-openapi';

import { BoardId, IsoTime } from './common.ts';

/** Today's cap on one of a board's documents (lib/hub-db.ts DB_DOC_MAX_BYTES, 256 KiB): a vote or a note up to it is kept. */
export const BOARD_DOC_MAX = 256 * 1024;

export const VoteRequest = z.strictObject({
  v: z.string().max(BOARD_DOC_MAX).openapi({ description: "The card's answer, usually one of BoardCard.answers; one outside them is kept, as today. An empty string undoes it.", example: 'agree' }),
  each: z.literal(true).optional().openapi({ description: 'Cast with "show the prediction after each answer" on: the earlier predictions were on screen, so the vote is marked (board.template.html castVote :1780).' }),
  undo: z.literal(true).optional().openapi({ description: "An undo: `v` is the answer it puts back (empty when there was none). Marked on the vote and logged as an undo, as today's engine undoLast did (board.template.html :1789-1799)." }),
}).openapi('VoteRequest');

export const VoteView = z.object({
  boardId: BoardId,
  cardId: z.string(),
  voterId: z.string(),
  v: z.string().openapi({ description: 'Empty after an undo.' }),
  prev: z.string().nullable(),
  n: z.number().int().nullable(),
  at: IsoTime,
  seq: z.number().int().openapi({ description: 'The event that wrote it; rises with every write.' }),
}).openapi('Vote');
export type VoteView = z.output<typeof VoteView>;

export const VoteList = z.object({ votes: z.array(VoteView) }).openapi('VoteList');

export const VoteStreamQuery = z.object({
  card: z.string().optional().openapi({ param: { name: 'card', in: 'query' }, description: 'Wait for this card. Without it, the stream ends when every card has a vote.' }),
});

export const NoteRequest = z.strictObject({
  text: z.string().max(BOARD_DOC_MAX, `is over ${BOARD_DOC_MAX} characters`).openapi({ description: 'Deprecated for one release. Use card comments instead. Setting a note adds or edits its corresponding top-level comment. An empty string removes that comment.' }),
}).openapi('NoteRequest');

export const NoteView = z.object({
  boardId: BoardId,
  cardId: z.string(),
  voterId: z.string(),
  text: z.string(),
  at: IsoTime,
}).openapi('Note');
export type NoteView = z.output<typeof NoteView>;

// Pins: a short typed note on one spot of a card's picture (board.template.html:1811-1830). One document per card
// holds the card's whole list; x and y are fractions of the picture from its upper left. A pin with no x and y is a
// top-level comment on the card; the list is the card's comment thread, in n order.
export const Pin = z.object({
  n: z.number().int().min(1).openapi({ description: 'The number on the marker; a new pin takes the highest on the card plus one.' }),
  x: z.number().min(0).max(1).optional().openapi({ description: 'Where on the picture, with y. A pin without x and y is a top-level comment on the card: it has no marker.' }),
  y: z.number().min(0).max(1).optional(),
  text: z.string().min(1).max(BOARD_DOC_MAX).openapi({ description: 'Up to the document size limit. A note converted to a comment can exceed the earlier pin size limit.' }),
  t: z.string(),
}).refine((p) => (p.x === undefined) === (p.y === undefined), { message: 'x and y go together' }).openapi('Pin');
export type Pin = z.output<typeof Pin>;

export const PinsRequest = z.strictObject({
  pins: z.array(Pin).max(200).openapi({ description: "The card's whole list after the change." }),
  op: z.enum(['add', 'edit', 'move', 'remove']).openapi({ description: 'What happened to one pin; the board log says so.' }),
  pin: z.number().int().min(1).openapi({ description: 'The pin the change was about.' }),
  previous: Pin.optional().openapi({ description: 'For edits, moves and removals, the exact comment before the change. A mismatch returns 409. Older clients can omit this check.' }),
  w: z.number().int().positive().optional().openapi({ description: "The picture's pixel width when the pins were written." }),
  h: z.number().int().positive().optional(),
}).openapi('PinsRequest');

export const PinsView = z.object({
  boardId: BoardId,
  cardId: z.string(),
  voterId: z.string(),
  pins: z.array(Pin),
  file: z.string().nullable(),
  at: IsoTime,
}).openapi('Pins');
export type PinsView = z.output<typeof PinsView>;
