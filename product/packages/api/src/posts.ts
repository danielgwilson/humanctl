// Posts on the feed: an agent puts a post document (blocks.ts), the person reads and answers it.

import { z } from '@hono/zod-openapi';

import { PostPutDocument, StoredBlock } from './blocks.ts';
import { Host, IsoTime, OriginIn, SafeName, Workspace } from './common.ts';
import { HiddenQuery, HiddenSummary } from './hidden.ts';

export const PostPathParams = z.object({
  host: Host.openapi({ param: { name: 'host', in: 'path' } }),
  workspace: Workspace.openapi({ param: { name: 'workspace', in: 'path' } }),
  postId: SafeName.openapi({ param: { name: 'postId', in: 'path' }, example: 'p-2026-12-02-search' }),
});

export const PostFindParams = z.object({
  host: Host.openapi({ param: { name: 'host', in: 'path' } }),
  postId: SafeName.openapi({ param: { name: 'postId', in: 'path' }, example: 'p-2026-12-02-search' }),
});

/** Every folder of one host that holds an item with this id. */
export const PostFindResponse = z.object({
  matches: z.array(z.object({ workspace: Workspace, kind: z.enum(['post', 'note', 'ask']) })).openapi({ description: 'Sorted by workspace, then kind; empty when no folder has the id.' }),
}).openapi('PostFind');

export const PostPutRequest = z.strictObject({
  document: PostPutDocument,
  origin: OriginIn.optional(),
  status: z.literal('done').optional().openapi({ description: "With --status done the post settles earlier review and blocked posts from the same session. Use this only on posts without review, blocker, question or choices blocks." }),
  hidden: z.boolean().optional().openapi({ description: "Today's --hidden (true) and --shown (false): the post is kept off the page until hidden things show, or that is lifted. Left out, the post keeps what it had." }),
  reopen: z.boolean().optional().openapi({ description: "Reopen a question by clearing its current answer and closure. The CLI uses this for ask create. The event log keeps both earlier events. Omitting the field preserves the existing answer when updating a post." }),
  keepTitle: z.literal(true).optional().openapi({ description: "The document's title is the one the caller read, not one it chose: the stored post keeps its title. posts update sends it unless --title is given, so an update read before a board put renamed the board's card cannot put the old title back. A post not stored yet takes the document's title." }),
}).openapi('PostPutRequest');
export type PostPutRequest = z.output<typeof PostPutRequest>;

export const PostPutResponse = z.object({
  ok: z.literal(true),
  key: z.string().openapi({ example: 'post:macbook/sample-project/p-2026-12-02-search' }),
  host: Host, workspace: Workspace, id: z.string(),
  status: z.enum(['blocked', 'review', 'fyi', 'done']),
  needsYou: z.boolean(),
  seq: z.number().int(),
  deduped: z.boolean().openapi({ description: 'True when this Idempotency-Key was already applied; nothing new was written.' }),
  note: z.string().optional().openapi({ description: 'A line for the agent: hidden: false from a token on a post the person hid is not taken, "stays hidden: …", and the content still lands.' }),
}).openapi('PostPutResponse');

export const AnswerView = z.object({
  answerId: z.string(),
  voterId: z.string(),
  choiceId: z.string().nullable(),
  note: z.string().nullable(),
  via: z.enum(['page', 'agent']),
  at: IsoTime,
  outcome: z.enum(['held', 'conflict', 'cleared']),
}).openapi('Answer');
export type AnswerView = z.output<typeof AnswerView>;

/** A voice reply's clip: GET /api/voice/{id} plays it (packages/api src/voice.ts). */
export const ReplyVoice = z.object({
  id: z.string().openapi({ description: '24 hex.' }),
  seconds: z.number(),
  peaks: z.string().openapi({ description: '48 bars, one character each from 0 to v; empty when the server has no ffmpeg.' }),
}).openapi('Voice');

export const ReplyView = z.object({
  replyId: z.string(),
  from: z.enum(['human', 'agent']),
  name: z.string().nullable().openapi({ description: "The agent's name when an agent wrote it." }),
  text: z.string(),
  voice: ReplyVoice.nullable().openapi({ description: 'The clip when this is a voice reply; text is then its transcript, empty when there is none.' }),
  at: IsoTime,
  seenAt: IsoTime.nullable().optional().openapi({ description: "The post's acknowledgment time (Seen) if at or after this reply, otherwise null. Independent of readAt. Only on agent replies when a token fetches one post." }),
  readAt: IsoTime.nullable().optional().openapi({ description: "The post's latest read mark while it stays marked read, if at or after this reply, otherwise null. A reply can be offscreen when the post is marked. Neither mark proves the reply was read or approved. Only on agent replies when a token fetches one post." }),
}).openapi('Reply');
export type ReplyView = z.output<typeof ReplyView>;

/** Source details shown in the Feed byline. */
export const PostOrigin = z.object({
  harness: z.string().nullable(),
  project: z.string().nullable().openapi({ description: 'origin.project, else origin.repo.' }),
  session: z.string().nullable(),
  repo: z.string().nullable().openapi({ description: "origin.repo: the repository, for the open post's Details." }),
  cwd: z.string().nullable().openapi({ description: "origin.cwd: the folder it was sent from, for the open post's Details." }),
}).openapi('PostOrigin');

export const ReactionView = z.object({ emoji: z.string(), count: z.number().int(), mine: z.boolean() }).openapi('Reaction');

export const PostMedia = z.object({
  id: z.string(),
  type: z.string().nullable().openapi({ description: "The artifact's render type: image, md, html." }),
  title: z.string().nullable(),
  w: z.number().nullable(),
  h: z.number().nullable(),
}).openapi('PostMedia');

export const PostView = z.object({
  key: z.string(),
  kind: z.enum(['post', 'note', 'ask']).openapi({ description: "A legacy ask behaves like a post when displayed or answered." }),
  host: Host, workspace: z.string(), id: z.string(),
  title: z.string().nullable(),
  summary: z.string().nullable(),
  body: z.string().nullable(),
  agent: z.string().nullable(),
  blocks: z.array(StoredBlock),
  status: z.string().nullable(),
  needsYou: z.boolean(),
  seenAt: IsoTime.nullable(),
  createdAt: IsoTime,
  updatedAt: IsoTime,
  questionVersion: z.string().optional().openapi({ description: 'Send this value in X-Humanctl-Question when answering to reject a stale choice.' }),
  answer: AnswerView.nullable().openapi({ description: 'The held answer, the first one given.' }),
  closed: z.object({ status: z.string(), proceededWith: z.string().nullable(), note: z.string().nullable(), at: IsoTime }).nullable()
    .openapi({ description: 'An ask its agent closed (withdrawn, expired, deleted): the first close holds. Null on posts and notes.' }),
  origin: PostOrigin,
  pinnedAt: IsoTime.nullable().openapi({ description: 'Pinned to the top of the feed since; null when not pinned.' }),
  savedAt: IsoTime.nullable(),
  replies: z.array(ReplyView).openapi({ description: 'The thread, oldest first; the newest 500.' }),
  machine: z.object({ name: z.string().nullable(), color: z.string().nullable() }).nullable().openapi({ description: "The sending machine's alias and color (machines set), when it has one." }),
  reactions: z.array(ReactionView).openapi({ description: 'Reactions, in the order first set; mine is the person\'s own.' }),
  snoozedUntil: IsoTime.nullable().openapi({ description: 'Snoozed until; null when not snoozed.' }),
  archivedAt: IsoTime.nullable().optional().openapi({ description: "Archived since (off the feed, never deleted); the person's reads only." }),
  notInterestedAt: IsoTime.nullable().optional().openapi({ description: "Marked Not interested since (it also archives); the person's reads only." }),
  readAt: IsoTime.nullable().optional().openapi({ description: "Read since, by opening it or by hand; null when unread or never read. The person's reads only." }),
  unread: z.boolean().optional().openapi({ description: "A dot means unread or awaiting a response. Reading alone leaves the dot on a pending item. Older entries without read tracking count as read. Available only to the person viewing the Feed." }),
  supersededAt: IsoTime.nullable().openapi({ description: 'A later post from the same session settled this one.' }),
  details: z.object({ unblocks: z.string().nullable(), whyNow: z.string().nullable(), ifIgnored: z.string().nullable(), reason: z.string().nullable(), escalation: z.string().nullable() }).nullable()
    .openapi({ description: "An imported ask's Details rows: what an answer unblocks, why now, if ignored, why the default. Null on posts and notes." }),
  media: z.array(PostMedia).openapi({ description: "The media types of artifacts in imported blocks help the page choose between a picture and a page link." }),
  hidden: z.boolean().optional().openapi({ description: 'True on a hidden item, which only an answer asked with ?hidden=1 carries.' }),
}).openapi('Post');
export type PostView = z.output<typeof PostView>;

/** Default to post for callers that omit the item kind. */
export const ItemQuery = z.object({
  kind: z.enum(['post', 'note', 'ask']).default('post').openapi({ param: { name: 'kind', in: 'query' }, description: 'Select post, note or ask. The ask kind identifies a legacy question.' }),
}).extend(HiddenQuery.shape);

/** A person can mark or react to hidden posts while viewing them. */
export const ItemActionQuery = ItemQuery.extend({
  hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: 'Set to 1 while viewing a hidden post as the owner. Actions on hidden posts otherwise return 403.' }),
});

export const FeedQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50).openapi({ param: { name: 'limit', in: 'query' } }),
  before: IsoTime.optional().openapi({ param: { name: 'before', in: 'query' }, description: 'Only items created before this time, for the next page.' }),
  archived: z.enum(['0', '1']).optional().openapi({ param: { name: 'archived', in: 'query' }, description: "Set to 1 for archived items only. By default the Feed omits archived items unless they still need a response. This filter does not apply to tokens." }),
}).extend(HiddenQuery.shape);

export const FeedResponse = z.object({
  items: z.array(PostView).openapi({ description: 'The first page holds the newest `limit` items, then every older one that is pinned, saved or waits on the person.' }),
  next: IsoTime.nullable().openapi({ description: 'Pass as before for the next page; null at the end.' }),
  needsYou: z.number().int().openapi({ description: 'Items that wait on the person, across the whole store, less snoozed ones, and less hidden ones unless asked with ?hidden=1.' }),
  hidden: HiddenSummary.optional().openapi({ description: "What is hidden, for the person's eye button; a token's answer leaves it out." }),
}).openapi('Feed');

export const AnswerRequest = z.strictObject({
  choiceId: z.string().max(64).optional(),
  note: z.string().max(2000).optional(),
}).refine((a) => a.choiceId !== undefined || (a.note !== undefined && a.note.trim() !== ''), 'give a choiceId, a note, or both').openapi('AnswerRequest');

export const AnswerResponse = z.object({ ok: z.literal(true), answer: AnswerView }).openapi('AnswerResponse');
export const AnswerConflict = z.object({ ok: z.literal(false), error: z.string(), answer: AnswerView }).openapi('AnswerConflict');

export const SeenRequest = z.strictObject({
  on: z.boolean().default(true).openapi({ description: 'false is Mark unread.' }),
}).openapi('SeenRequest');

export const ReplyRequest = z.strictObject({
  text: z.string().trim().min(1, 'is empty').max(4000, 'is over 4000 characters'),
  name: z.string().trim().min(1).max(64).optional().openapi({ description: "The --agent name on an agent reply. Personal replies omit this field." }),
}).openapi('ReplyRequest');

/**
 * The first close ends the wait. A deletion also closes the post and removes it
 * from Needs you. The Feed shows a Deleted status. The item stays in the event
 * log, hidden list and export.
 */
export const CloseRequest = z.strictObject({
  status: z.enum(['withdrawn', 'expired', 'deleted']).default('withdrawn'),
  proceededWith: z.string().max(64).optional().openapi({ description: 'The option the agent went ahead with.' }),
  note: z.string().max(2000).optional(),
}).openapi('CloseRequest');

export const RepliesQuery = ItemActionQuery.extend({
  after: z.string().max(64).optional().openapi({ param: { name: 'after', in: 'query' }, description: 'Only replies after this reply id.' }),
});

export const ReplyResponse = z.object({ ok: z.literal(true), reply: ReplyView }).openapi('ReplyResponse');

export const ReactionRequest = z.strictObject({
  emoji: z.string().trim().min(1, 'a reaction needs one emoji').max(16, 'a reaction needs one emoji'),
  on: z.boolean().default(true).openapi({ description: 'false takes the reaction back.' }),
}).openapi('ReactionRequest');

export const ReactionResponse = z.object({ ok: z.literal(true), reactions: z.array(ReactionView) }).openapi('ReactionResponse');

export const MarkRequest = z.strictObject({
  mark: z.enum(['saved', 'pinned', 'snoozed']),
  on: z.boolean().default(true),
  until: z.string().max(64).optional().openapi({ description: 'Wake time within one year. Use a duration such as 2h, tonight, tomorrow, a day name or an ISO timestamp.' }),
}).openapi('MarkRequest');

export const ArchiveRequest = z.strictObject({ on: z.boolean() }).openapi('ArchiveRequest');
export const NotInterestedRequest = z.strictObject({ on: z.boolean() }).openapi('NotInterestedRequest');
export const ReadRequest = z.strictObject({
  read: z.boolean(),
  via: z.enum(['open', 'toggle']).openapi({ description: 'Use open when the person opens the item. Use toggle for a manual change between Read and Unread.' }),
}).openapi('ReadRequest');

/** The Feed state for one item and its owner. */
export const ItemState = z.object({
  archivedAt: IsoTime.nullable(), notInterestedAt: IsoTime.nullable(), readAt: IsoTime.nullable(), unread: z.boolean(),
}).openapi('ItemState');
export const ItemStateResponse = z.object({ ok: z.literal(true), state: ItemState }).openapi('ItemStateResponse');

export const MarkResponse = z.object({
  ok: z.literal(true),
  marks: z.object({ savedAt: IsoTime.nullable(), pinnedAt: IsoTime.nullable(), snoozedUntil: IsoTime.nullable() }),
}).openapi('MarkResponse');
