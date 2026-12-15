// Validate event envelopes and payloads before appending them to the log.

import { z } from '@hono/zod-openapi';

import { StoredBlock } from './blocks.ts';
import { IsoTime } from './common.ts';

export const Auth = z.enum(['proxy', 'better-auth', 'token', 'legacy', 'system']);
export const EventEnvelope = z.object({
  seq: z.number().int(),
  id: z.string().regex(/^ev_[0-9a-f]{20}$/),
  type: z.string(),
  version: z.number().int(),
  ownerId: z.string(),
  actor: z.string().regex(/^(user:|token:|machine:).+$|^system$/),
  auth: Auth,
  source: z.string(),
  idempotencyKey: z.string().nullable(),
  origin: z.record(z.string(), z.unknown()).nullable(),
  createdAt: IsoTime,
  payload: z.record(z.string(), z.unknown()),
}).openapi('Event');

const Item = z.strictObject({ type: z.enum(['post', 'note', 'ask', 'artifact']), host: z.string(), workspace: z.string(), id: z.string() });

export const EVENT_PAYLOADS = {
  'post.put': z.strictObject({
    item: Item, title: z.string(), blocks: z.array(StoredBlock), status: z.enum(['fyi', 'review', 'blocked', 'done']),
    agent: z.string().optional(), summary: z.string().optional(), body: z.string().optional(), createdAt: IsoTime.optional(), hidden: z.boolean().optional(),
    reopen: z.literal(true).optional().openapi({ description: "Asks again: the held answer and the close no longer stand (posts route reopen)." }),
  }),
  'post.answer': z.strictObject({ item: Item, voterId: z.string(), choiceId: z.string().optional(), note: z.string().optional() }),
  'post.seen': z.strictObject({ item: Item, on: z.boolean() }),
  // A reaction on a post, note or ask: by is the person's voter id, as the import writes it (import/feed.ts).
  'reaction.set': z.strictObject({ item: Item, emoji: z.string().min(1).max(16), on: z.boolean(), by: z.string() }),
  // For a snooze, until is the time the item returns.
  'mark.set': z.strictObject({ item: Item, mark: z.enum(['saved', 'pinned', 'snoozed']), on: z.boolean(), until: IsoTime.optional() }),
  'ask.answer': z.strictObject({ item: Item, voterId: z.string(), choiceId: z.string().optional(), note: z.string().optional() }),
  // Only the person sets these feed signals. The events stay out of the agent stream. An agent
  // fetching one post can see the matching read time on agent replies (Reply.readAt).
  // Not interested also archives the item. The read event distinguishes opening from a manual toggle.
  'archive.set': z.strictObject({ item: Item, on: z.boolean() }),
  'not_interested.set': z.strictObject({ item: Item, on: z.boolean() }),
  'read.set': z.strictObject({ item: Item, read: z.boolean(), via: z.enum(['open', 'toggle']) }),
  'artifact.put': z.strictObject({
    item: Item, title: z.string(), kind: z.string(), summary: z.string().optional(),
    render: z.strictObject({ type: z.string(), entry: z.string(), w: z.number().int().optional(), h: z.number().int().optional() }),
    updatedAt: IsoTime.optional(), body: z.strictObject({ bytes: z.number().int(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
  }),
  'post.close': z.strictObject({ item: Item, status: z.enum(['withdrawn', 'expired', 'closed', 'deleted']), proceededWith: z.string().optional(), note: z.string().optional() }),
  'ask.close': z.strictObject({ item: Item, status: z.string(), proceededWith: z.string().optional(), note: z.string().optional() }),
  'reply.add': z.strictObject({
    item: Item, text: z.string(),
    // A voice reply's clip: its id, length and bars, and the blob it is kept in (routes/voice.ts). Imported clips name no blob; import_files does.
    voice: z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/), seconds: z.number(), peaks: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(), bytes: z.number().int().optional(), ext: z.string().optional() }).optional(),
    from: z.enum(['human', 'agent']), name: z.string().optional(), authorUserId: z.string().optional() }),
  'board.put': z.strictObject({
    boardId: z.string(), boardKey: z.string().optional(), title: z.string(), summary: z.string().optional(), agent: z.string().optional(),
    origin: z.record(z.string(), z.unknown()).optional(), cards: z.number().int(), voters: z.array(z.unknown()), solo: z.boolean(), sitting: z.number().int(),
    entry: z.string(), files: z.number().int(), bytes: z.number().int(), spec: z.record(z.string(), z.unknown()), createdAt: IsoTime.optional(),
    // Map the file paths to the SHA-256 hashes of the uploads to serve.
    named: z.record(z.string(), z.string()).optional(),
    change: z.object({ at: z.string(), added: z.number().int(), changed: z.number().int(), removed: z.number().int(), sections: z.number().int() }).optional(),
  }),
  'board.opened': z.strictObject({ boardId: z.string(), at: z.string() }),
  'board.sitting': z.strictObject({ boardId: z.string(), sitting: z.number().int().min(1) }),
  // The cover a person selects for a Taste tile stays private. Turning it off while
  // the same card is selected restores meta.cover or the four-picture preview.
  'board.cover.set': z.strictObject({ boardId: z.string(), cardId: z.string(), on: z.boolean() }),
  // Point related boards to their first board. The route resolves nested references
  // to a single root. Setting first to null removes the board from the group.
  'board.group.set': z.strictObject({ boardId: z.string(), first: z.string().nullable() }),
  // A board's archive mark, tags and project. A field left out keeps what the board had; project null clears it
  // (the board shows origin.project, else origin.repo again). Tags are already normal: lower case, no #.
  'board.meta.set': z.strictObject({ boardId: z.string(), archived: z.boolean().optional(), tags: z.array(z.string()).optional(), project: z.string().nullable().optional() }),
  // One of a board's files, uploaded; the bytes are in the blob store (routes/board-files.ts).
  'board.file.put': z.strictObject({ boardId: z.string(), host: z.string(), path: z.string(), bytes: z.number().int(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  // A host's uploads under a board id nobody put, removed an hour after the last (routes/board-files.ts sweep).
  'board.file.drop': z.strictObject({ boardId: z.string(), host: z.string(), files: z.number().int(), reason: z.literal('abandoned') }),
  'vote.set': z.strictObject({
    boardId: z.string(), voterId: z.string(), cardId: z.string(), op: z.enum(['set', 'update', 'delete']),
    data: z.looseObject({ v: z.string(), t: z.string(), prev: z.string(), sitting: z.number().int().optional(), n: z.number().int().optional(), by: z.string().optional() }),
  }),
  'board_note.set': z.strictObject({
    boardId: z.string(), voterId: z.string(), cardId: z.string(), op: z.enum(['set', 'update', 'delete']),
    data: z.looseObject({ text: z.string(), t: z.string(), by: z.string().optional(), src: z.string().optional() }),
  }),
  'pin.set': z.strictObject({
    boardId: z.string(), voterId: z.string(), cardId: z.string(), op: z.enum(['set', 'update', 'delete']),
    data: z.looseObject({ pins: z.array(z.looseObject({ n: z.number().int(), x: z.number().optional(), y: z.number().optional(), text: z.string(), t: z.string() })), file: z.string().optional(), w: z.number().int().optional(), h: z.number().int().optional(), t: z.string(), by: z.string().optional() }),
  }),
  'board.log': z.strictObject({
    boardId: z.string(), logId: z.string(), op: z.enum(['set', 'update', 'delete']),
    data: z.looseObject({ voter: z.string(), item: z.string(), action: z.string(), v: z.string().optional(), prev: z.string().optional(), t: z.string(), n: z.number().int().optional(), sitting: z.number().int().optional() }),
  }),
  // Hidden: source keys are harness=..|repo=..|host=.., item keys item_key, board keys the board id.
  'hide.set': z.strictObject({
    scope: z.enum(['source', 'item', 'board']), key: z.string(), hidden: z.boolean(),
    match: z.strictObject({ harness: z.string().optional(), repo: z.string().optional(), host: z.string().optional() }).optional(),
  }),
  'token.issue': z.strictObject({
    tokenId: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), prefix: z.string(), host: z.string(), label: z.string().optional(),
    scopes: z.array(z.string()), createdByUserId: z.string().optional(), createdAt: IsoTime.optional(),
  }),
  // A piece of a board's talk track (apps/server/src/routes/talk.ts): the audio's blob, when it began, which card
  // was on top when, and the words with their times and cards. No table: board export reads these events.
  'talk.piece': z.strictObject({
    boardId: z.string(), pieceId: z.string(), voterId: z.string(),
    audio: z.strictObject({ sha256: z.string().regex(/^[0-9a-f]{64}$/), bytes: z.number().int(), ext: z.string() }),
    startTime: IsoTime, seconds: z.number(),
    marks: z.array(z.tuple([z.string(), z.number().int()])),
    segments: z.array(z.strictObject({ start: z.number(), end: z.number(), text: z.string(), card: z.string().optional() })),
    transcribed: z.boolean(),
  }),
  'token.scopes': z.strictObject({ tokenId: z.string(), scopes: z.array(z.string()) }),
  'token.revoke': z.strictObject({ tokenId: z.string() }),
  'machine.set': z.strictObject({ host: z.string(), name: z.string().optional(), color: z.string().optional() }), // machines.ts
  'voter.link': z.strictObject({ voterId: z.string(), userId: z.string(), name: z.string().optional() }),
  'prediction.seal': z.strictObject({
    boardId: z.string(), cardId: z.string(), predictor: z.string().min(1).max(64), voterId: z.string().optional(),
    odds: z.record(z.string(), z.number().min(0).max(1)).refine((o) => !Object.keys(o).length || Math.abs(Object.values(o).reduce((a, b) => a + b, 0) - 1) < 1e-6, 'odds must sum to 1'),
    pick: z.string(), why: z.string().optional(), cardRev: z.string().regex(/^[0-9a-f]{64}$/), contextRef: z.unknown().optional(), sealedAt: z.string().optional(),
  }),
} as const;
export type WrittenEventType = keyof typeof EVENT_PAYLOADS;
