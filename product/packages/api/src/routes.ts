// Every route of the API as data: path, method, schemas and who may call it.
// The server attaches a handler to each (apps/server/src/routes/), the OpenAPI
// document is emitted from them (openapi.ts), and the CLI's client calls them
// (client.ts). A route not listed here does not exist.

import { createRoute, z } from '@hono/zod-openapi';

import { AnalyticsSettings } from './analytics.ts';
import { ArtifactPathParams, ArtifactPutRequest, ArtifactPutResponse } from './artifacts.ts';
import { BoardExport } from './board-export.ts';
import { InboxQuery, InboxResponse } from './changes.ts';
import { AnswerConflict, AnswerRequest, AnswerResponse, CloseRequest, FeedQuery, FeedResponse, ItemActionQuery, ItemQuery, MarkRequest, MarkResponse, PostFindParams, PostFindResponse, PostPathParams, PostPutRequest, PostPutResponse, PostView, ReactionRequest, ReactionResponse, RepliesQuery, ReplyRequest, ReplyResponse, SeenRequest, ArchiveRequest, ItemStateResponse, NotInterestedRequest, ReadRequest } from './posts.ts';
import { PredictionsRequest, PredictionsResponse } from './predictions.ts';
import { BoardList, BoardMetaRequest, BoardMetaResponse, BoardSearchQuery, BoardSearchResponse, BoardOpened, BoardPathParams, BoardPutRequest, BoardPutResponse, BoardView, CardPathParams, CoverRequest, CoverResponse, GroupRequest, GroupResponse, MergeRequest, MergeResponse, RunRequest, RunResponse, SittingRequest, TasteProfileResponse, TasteQueueQuery, TasteQueueResponse } from './boards.ts';
import { ErrorBody } from './common.ts';
import { BoardScoreQuery, BoardScoreResponse } from './board-score.ts';
import { TasteExportQuery, TasteExportResponse } from './taste-export.ts';
import { HiddenQuery, HiddenResponse, HideRequest, HideResponse, LockCreateAnswer, LockGetAnswer, LockInfoResponse, LockSetupResponse, LockUnlockResponse } from './hidden.ts';
import { LinkPathParams, LinkPollRequest, LinkPollResponse, LinkStartRequest, LinkStartResponse, LinkView } from './link.ts';
import { TokenIssued, TokenIssueRequest, TokenList, TokenScopesRequest, TokenView } from './tokens.ts';
import { Me } from './users.ts';
import { NoteRequest, NoteView, PinsRequest, PinsView, VoteList, VoteRequest, VoteStreamQuery, VoteView } from './votes.ts';

const json = <T extends z.ZodType>(schema: T, description: string) => ({ content: { 'application/json': { schema } }, description });
const body = <T extends z.ZodType>(schema: T) => ({ body: { content: { 'application/json': { schema } }, required: true } });
const errors = {
  400: json(ErrorBody, 'The request does not fit the schema; errors lists each problem.'),
  401: json(ErrorBody, 'Not signed in: no agent token, and no proxy sign-in. With locked: true, the Hidden lock: this browser holds no live unlock token.'),
  403: json(ErrorBody, 'Signed in, but this caller may not do this.'),
  426: json(ErrorBody, 'The CLI is too old for this server; the error says what to update.'),
} as const;
const notFound = { 404: json(ErrorBody, 'No such item, or not one this caller can see.') } as const;
// Spreading an object with numeric keys turns them into strings in the type, which the route types do not read; an intersection keeps them numbers.
const withErrors = <T extends object>(ok: T): T & typeof errors => Object.assign({}, errors, ok);
const withErrors404 = <T extends object>(ok: T): T & typeof errors & typeof notFound => Object.assign({}, errors, notFound, ok);
const stream = (description: string) => ({ content: { 'text/event-stream': { schema: z.string() } }, description });
const tooManyWaits = { 503: json(ErrorBody, 'This listener already holds the most open waits it allows (256); try again shortly.') } as const;
const withWaitErrors = <T extends object>(ok: T): T & typeof errors & typeof notFound & typeof tooManyWaits => Object.assign({}, errors, notFound, tooManyWaits, ok);
const tooManyStreams = { 503: json(ErrorBody, 'This listener already has 32 live streams. Try again later.') } as const;

type Security = Record<string, string[]>[];
const AGENT: Security = [{ agentToken: [] }];
const PERSON: Security = [{ proxySignIn: [] }];
const EITHER: Security = [{ agentToken: [] }, { proxySignIn: [] }];
const IdempotencyHeader = z.object({
  'idempotency-key': z.string().max(200).optional().openapi({ param: { name: 'idempotency-key', in: 'header' }, description: 'A retry with the same key writes nothing new and answers deduped: true.' }),
});

export const routes = {
  me: createRoute({
    method: 'get', path: '/api/me', tags: ['session'], security: EITHER, summary: 'Who this request is',
    responses: withErrors({ 200: json(Me, 'The signed-in person or the agent token.') }),
  }),

  tokenIssue: createRoute({
    method: 'post', path: '/api/tokens', tags: ['tokens'], security: PERSON, summary: 'Issue an agent token',
    request: body(TokenIssueRequest),
    responses: withErrors({ 201: json(TokenIssued, 'The token, shown once.') }),
  }),
  tokenList: createRoute({
    method: 'get', path: '/api/tokens', tags: ['tokens'], security: PERSON, summary: 'List agent tokens',
    description: "The response omits machines hidden by a source rule unless the owner requests ?hidden=1, as in GET /api/machines.",
    request: { query: HiddenQuery },
    responses: withErrors({ 200: json(TokenList, 'Every token, revoked ones included.') }),
  }),
  tokenScopes: createRoute({
    method: 'patch', path: '/api/tokens/{tokenId}', tags: ['tokens'], security: PERSON, summary: "Change a token's scopes, no reissue",
    request: { params: z.object({ tokenId: z.string().openapi({ param: { name: 'tokenId', in: 'path' } }) }), ...body(TokenScopesRequest) },
    responses: withErrors404({ 200: json(TokenView, 'The token with its new scopes.') }),
  }),
  tokenRevoke: createRoute({
    method: 'delete', path: '/api/tokens/{tokenId}', tags: ['tokens'], security: PERSON, summary: 'Revoke a token',
    request: { params: z.object({ tokenId: z.string().openapi({ param: { name: 'tokenId', in: 'path' } }) }) },
    responses: withErrors404({ 200: json(TokenView, 'The revoked token.') }),
  }),
  meTokenRevoke: createRoute({
    method: 'delete', path: '/api/me/token', tags: ['tokens'], security: AGENT, summary: 'Revoke the token making this request (humanctl logout)',
    responses: withErrors({ 200: json(TokenView, 'This token, revoked.') }),
  }),

  linkStart: createRoute({
    method: 'post', path: '/api/link/start', tags: ['link'], security: [], summary: 'Ask for a token for this machine (humanctl login)',
    description: 'No credential: nothing is issued until the person allows it at the returned url. Served on both listeners; rate limited.',
    request: body(LinkStartRequest),
    responses: {
      200: json(LinkStartResponse, 'The code to compare, the page to open, and the poll secret.'),
      400: json(ErrorBody, 'The request does not fit the schema.'),
      426: json(ErrorBody, 'The CLI is too old for this server.'),
      429: json(ErrorBody, 'Too many links asked for; wait a minute.'),
    },
  }),
  linkPoll: createRoute({
    method: 'post', path: '/api/link/poll', tags: ['link'], security: [], summary: "Collect a link's token once it is allowed",
    request: body(LinkPollRequest),
    responses: {
      200: json(LinkPollResponse, 'pending, denied, or linked with the token (once).'),
      400: json(ErrorBody, 'The request does not fit the schema.'),
      404: json(ErrorBody, 'No such link: never made, expired, or its token already collected.'),
      426: json(ErrorBody, 'The CLI is too old for this server.'),
    },
  }),
  linkGet: createRoute({
    method: 'get', path: '/api/link/{code}', tags: ['link'], security: PERSON, summary: 'A link waiting for the person (the /link page)',
    request: { params: LinkPathParams },
    responses: withErrors404({ 200: json(LinkView, 'The machine asking, and what its token may do.') }),
  }),
  linkAllow: createRoute({
    method: 'post', path: '/api/link/{code}/allow', tags: ['link'], security: PERSON, summary: 'Allow it: issue the token for the next poll',
    request: { params: LinkPathParams },
    responses: withErrors404({ 200: json(LinkView, 'Allowed; the machine collects the token on its next poll.') }),
  }),
  linkDeny: createRoute({
    method: 'post', path: '/api/link/{code}/deny', tags: ['link'], security: PERSON, summary: 'Deny it: nothing is issued',
    request: { params: LinkPathParams },
    responses: withErrors404({ 200: json(LinkView, 'Denied.') }),
  }),

  postPut: createRoute({
    method: 'put', path: '/api/posts/{host}/{workspace}/{postId}', tags: ['posts'], security: AGENT, summary: 'Put a post (create, or replace its blocks)',
    description: "The host must be the token's host. Putting the same id again updates the post in place.",
    request: { params: PostPathParams, headers: IdempotencyHeader, ...body(PostPutRequest) },
    responses: withErrors({ 200: json(PostPutResponse, 'Stored.') }),
  }),
  artifactPut: createRoute({
    method: 'put', path: '/api/artifacts/{host}/{workspace}/{artifactId}', tags: ['posts'], security: AGENT, summary: 'Upload a file a post shows',
    description: "Upload a picture (.png, .jpg, .jpeg, .gif, .webp) or page (.html, .htm, .md). The limits are 4 MB per file and 256 MB per host. An upload over quota fails without evicting older files. The host must match the token. Reusing an ID replaces the file. Image, images and page blocks use the artifact ID as the path.",
    request: { params: ArtifactPathParams, headers: IdempotencyHeader, ...body(ArtifactPutRequest) },
    responses: withErrors({ 200: json(ArtifactPutResponse, 'Stored.'), 413: json(ErrorBody, "The file is over 4 MB, or the host's uploads would pass 256 MB; nothing stored is removed.") }),
  }),
  feed: createRoute({
    method: 'get', path: '/api/feed', tags: ['posts'], security: EITHER, summary: 'The feed, newest first',
    request: { query: FeedQuery },
    responses: withErrors({ 200: json(FeedResponse, 'Posts and notes. A token sees only its own host.') }),
  }),
  postFind: createRoute({
    method: 'get', path: '/api/hosts/{host}/posts/{postId}', tags: ['posts'], security: EITHER, summary: 'The folders of a host that hold a post id',
    description: 'For a caller that has the id but not the folder (--workspace). Lists each folder of the host with a post, note or imported ask by that id; read one with GET /api/posts/{host}/{workspace}/{postId}. A token may ask only about its own host.',
    request: { params: PostFindParams },
    responses: withErrors({ 200: json(PostFindResponse, 'The folders, possibly none.') }),
  }),
  postGet: createRoute({
    method: 'get', path: '/api/posts/{host}/{workspace}/{postId}', tags: ['posts'], security: EITHER, summary: 'One post',
    request: { params: PostPathParams, query: ItemQuery },
    responses: withErrors404({ 200: json(PostView, 'The post and its held answer.') }),
  }),
  postAnswer: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/answer', tags: ['posts'], security: PERSON, summary: 'Answer a post',
    description: 'The first answer wins. A later one is kept on record and answered with 409 and the held answer. A retry with the same Idempotency-Key as the held answer writes nothing and answers 200 with it, even after the item was hidden or closed. An ask its agent closed is answered with 409.',
    request: { params: PostPathParams, query: ItemQuery, headers: IdempotencyHeader.extend({ 'x-humanctl-question': z.string().regex(/^[a-f0-9]{64}$/).optional() }), ...body(AnswerRequest) },
    responses: withErrors404({ 200: json(AnswerResponse, 'Held.'), 409: json(AnswerConflict.or(ErrorBody), 'Question changed, already answered (the held answer), or an ask already closed.') }),
  }),
  postSeen: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/seen', tags: ['posts'], security: PERSON, summary: 'Mark a post seen, or unread',
    description: 'Seen takes a waiting post out of "needs you" without an answer. on: false is Mark unread.',
    request: { params: PostPathParams, query: ItemQuery, ...body(SeenRequest) },
    responses: withErrors404({ 200: json(PostView, 'The post as it now stands.') }),
  }),
  postReply: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/replies', tags: ['posts'], security: EITHER, summary: 'Reply to a post',
    description: "A reply from the owner settles a waiting post, as Seen does. A token replies as the agent and can address only items on its own host.",
    request: { params: PostPathParams, query: ItemQuery, ...body(ReplyRequest) },
    responses: withErrors404({ 200: json(ReplyResponse, 'The reply as stored.') }),
  }),
  postRepliesStream: createRoute({
    method: 'get', path: '/api/posts/{host}/{workspace}/{postId}/replies/stream', tags: ['posts'], security: EITHER, summary: "Wait for the person's reply",
    description: "Server-sent events. Sends `ready`, then `reply` for each of the person's replies after `after` (the newest reply when the wait opened, when absent), then `done` once one or more were sent. A `: ping` comment every 15 s.",
    request: { params: PostPathParams, query: RepliesQuery },
    responses: withWaitErrors({ 200: stream('event: ready; event: reply, data: Reply; event: done') }),
  }),
  postClose: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/close', tags: ['posts'], security: AGENT, summary: 'Withdraw a question',
    description: "The first close takes effect. It removes the post from Needs you and ends an active wait with `closed`. A later answer returns 409. The host must match the token.",
    request: { params: PostPathParams, query: ItemQuery, ...body(CloseRequest) },
    responses: withErrors404({ 200: json(PostView, 'The post as it now stands.') }),
  }),
  postReaction: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/reactions', tags: ['posts'], security: PERSON, summary: 'Set or take back a reaction',
    request: { params: PostPathParams, query: ItemActionQuery, ...body(ReactionRequest) },
    responses: withErrors404({ 200: json(ReactionResponse, "The item's reactions as they now stand.") }),
  }),
  markSet: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/marks', tags: ['posts'], security: EITHER, summary: 'Save, pin or snooze an item, or undo one',
    description: "Set a mark on this item. An agent token with the post scope can save, pin or snooze items on its own host. This item route replaces the former /api/marks endpoint.",
    request: { params: PostPathParams, query: ItemActionQuery, ...body(MarkRequest) },
    responses: withErrors404({ 200: json(MarkResponse, "The item's marks as they now stand.") }),
  }),
  archiveSet: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/archive', tags: ['posts'], security: PERSON, summary: 'Archive an item, or unarchive it',
    description: "Archive a post without deleting it. A waiting question stays in Needs you. Unarchiving also clears Not interested. Only the owner can change this setting.",
    request: { params: PostPathParams, query: ItemActionQuery, ...body(ArchiveRequest) },
    responses: withErrors404({ 200: json(ItemStateResponse, 'Current state of this item for the owner.') }),
  }),
  notInterestedSet: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/not-interested', tags: ['posts'], security: PERSON, summary: 'Not interested, or Undo',
    description: "Mark the item as Not interested and archive it. Undo (on set to false) restores the earlier archive state. This signal is tracked separately. Only the owner can set it.",
    request: { params: PostPathParams, query: ItemActionQuery, ...body(NotInterestedRequest) },
    responses: withErrors404({ 200: json(ItemStateResponse, 'Current state of this item for the owner.') }),
  }),
  readSet: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/read', tags: ['posts'], security: PERSON, summary: 'Mark an item read or unread',
    description: 'Only the person can set this mark. It is separate from Seen. A token fetching one post can see a matching post read mark on agent replies (Reply.readAt).',
    request: { params: PostPathParams, query: ItemActionQuery, ...body(ReadRequest) },
    responses: withErrors404({ 200: json(ItemStateResponse, 'Current state of this item for the owner.') }),
  }),
  postAnswerStream: createRoute({
    method: 'get', path: '/api/posts/{host}/{workspace}/{postId}/answer/stream', tags: ['posts'], security: EITHER, summary: 'Wait for the answer to a post',
    description: 'Server-sent events. Sends `ready` when the line is open, then `answer` with the held answer as soon as there is one (at once when it exists), or `closed` when its agent withdrew it, then `done` and closes. A `: ping` comment every 15 s keeps the line open.',
    request: { params: PostPathParams, query: ItemActionQuery },
    responses: withWaitErrors({ 200: stream('event: ready; event: answer, data: Answer; event: closed, data: {status, proceededWith, note, at}; event: done') }),
  }),

  boardPut: createRoute({
    method: 'put', path: '/api/boards/{boardId}', tags: ['boards'], security: AGENT, summary: 'Put a board (board JSON)',
    description: 'Putting the same id again replaces the cards and keeps every vote.',
    request: { params: BoardPathParams, headers: IdempotencyHeader, ...body(BoardPutRequest) },
    responses: withErrors({ 200: json(BoardPutResponse, 'Stored.') }),
  }),
  boardList: createRoute({
    method: 'get', path: '/api/boards', tags: ['boards'], security: EITHER, summary: 'Boards, newest first',
    request: { query: HiddenQuery },
    responses: withErrors({ 200: json(BoardList, 'A token sees only its own host.') }),
  }),
  boardSearch: createRoute({
    method: 'get', path: '/api/boards-search', tags: ['boards'], security: EITHER, summary: 'Find words inside boards',
    description: "Cards and the voter's notes whose words start with each typed word, each hit naming its board. Hidden boards are left out unless a person asks with ?hidden=1; a token reads only its own host's boards.",
    request: { query: BoardSearchQuery },
    responses: withErrors({ 200: json(BoardSearchResponse, 'Up to 40 hits, best first.') }),
  }),
  boardScore: createRoute({
    method: 'get', path: '/api/boards/{boardId}/score', tags: ['boards'], security: EITHER, summary: "Compare votes on one board with sealed predictions",
    description: "Today's GET /api/decks/<id>/score (the old app's board commands boards score <id>). The same rules as GET /api/boards/{boardId}: a token reads its own host's boards, a hidden board needs ?hidden=1 from a person, and a voter's own predictions reach only that voter.",
    request: { params: BoardPathParams, query: BoardScoreQuery },
    responses: withErrors404({ 200: json(BoardScoreResponse, 'The score.') }),
  }),
  tasteProfile: createRoute({
    method: 'get', path: '/api/taste-profile', tags: ['boards'], security: EITHER, summary: 'Compare actual answers with sealed predictions across boards',
    description: "Provides streaks, voting days and profile totals for Taste. Totals include hidden boards. Request ?hidden=1 to see their names. An agent token covers only boards on its own host. The former GET /api/taste/profile returns 426.",
    request: { query: HiddenQuery },
    responses: withErrors({ 200: json(TasteProfileResponse, 'The profile.') }),
  }),
  tasteExport: createRoute({
    method: 'get', path: '/api/taste-export', tags: ['boards'], security: EITHER, summary: "The person's raw reactions across boards",
    description: "Every vote, note and pin on the boards the caller may read, each with its card's content, its board's context, its date and whose it is. Read only, newest first, with no scoring, summaries or rules: an agent weighs the evidence itself. Filters: ?project (origin.project, else origin.repo), ?agent (the board's agent), ?since (a date or time). Hidden boards are left out unless a person asks with ?hidden=1; a token reads its own host's boards.",
    request: { query: TasteExportQuery },
    responses: withErrors({ 200: json(TasteExportResponse, 'The reactions.') }),
  }),
  tasteRun: createRoute({
    method: 'post', path: '/api/taste-run', tags: ['boards'], security: EITHER, summary: 'The run across boards: the next stints',
    description: "Plan one section per board in turn. The device sends the recent run history because the server keeps no position. Use ?hidden=1 or set hidden to true to include hidden boards. Their stints carry a hidden flag. An agent token covers only its own host. A person must first unlock Hidden. The former POST /api/taste/run returns 426.",
    request: { query: HiddenQuery, ...body(RunRequest) },
    responses: withErrors({ 200: json(RunResponse, 'The plan.') }),
  }),
  tasteQueue: createRoute({
    method: 'get', path: '/api/taste-queue', tags: ['boards'], security: EITHER, summary: 'List boards waiting for answers and the next cards in the queue',
    description: "The `humanctl boards queue` command uses this list of boards waiting for answers and the first stints of a fresh run. Include hidden boards with ?hidden=1. Tokens cover only boards on their own host.",
    request: { query: TasteQueueQuery },
    responses: withErrors({ 200: json(TasteQueueResponse, 'The queue and up next.') }),
  }),
  boardGet: createRoute({
    method: 'get', path: '/api/boards/{boardId}', tags: ['boards'], security: EITHER, summary: 'One board with its cards and votes',
    request: { params: BoardPathParams, query: HiddenQuery },
    responses: withErrors404({ 200: json(BoardView, 'The board.') }),
  }),
  boardOpened: createRoute({
    method: 'post', path: '/api/boards/{boardId}/opened', tags: ['boards'], security: PERSON, summary: 'The person opened a board',
    description: 'Record when a person last saw an update. Skip the write if nothing changed or the person has seen the same update within the hour. Hidden boards require ?hidden=1.',
    request: { params: BoardPathParams, query: HiddenQuery },
    responses: withErrors404({ 200: json(BoardOpened, 'Stored, or nothing to store.') }),
  }),
  boardSitting: createRoute({
    method: 'post', path: '/api/boards/{boardId}/sitting', tags: ['boards'], security: PERSON, summary: 'Open a later round of a board',
    description: "Advance to the next round from the end of a board. The page reopens on that round. The earliest allowed round is the one in the published board. The sequence ends at the last round.",
    request: { params: BoardPathParams, query: HiddenQuery, ...body(SittingRequest) },
    responses: withErrors404({ 200: json(BoardView, 'The board, open on that round.') }),
  }),
  boardMeta: createRoute({
    method: 'post', path: '/api/boards/{boardId}/meta', tags: ['boards'], security: EITHER, summary: "Archive or restore a board, set its tags or its project",
    description: "One write for what the person edits on the board's own screen and what an agent sets with humanctl boards archive, restore, tag and project. A field left out keeps what the board had. A token reaches its own host's boards. Archiving writes no vote and drops none.",
    request: { params: BoardPathParams, query: HiddenQuery, headers: IdempotencyHeader, ...body(BoardMetaRequest) },
    responses: withErrors404({ 200: json(BoardMetaResponse, 'The board as marked now.') }),
  }),
  coverSet: createRoute({
    method: 'post', path: '/api/boards/{boardId}/cards/{cardId}/cover', tags: ['boards'], security: PERSON, summary: "Make a card the board's cover, or remove it",
    description: "Set the picture on a card as the cover in Taste. Turning this off restores meta.cover or the four-picture preview. A card must have a picture. Only the owner can choose a cover.",
    request: { params: CardPathParams, query: HiddenQuery, ...body(CoverRequest) },
    responses: withErrors404({ 200: json(CoverResponse, "The board's cover now.") }),
  }),
  boardGroup: createRoute({
    method: 'put', path: '/api/boards/{boardId}/group', tags: ['boards'], security: AGENT, summary: "Set or clear the first board of a board's group",
    description: "Group rounds or parts of one project under the first board. Taste displays one row per group. Tokens require access to all boards involved on the same host. Groups have a single level and cannot contain cycles.",
    request: { params: BoardPathParams, ...body(GroupRequest) },
    responses: withErrors404({ 200: json(GroupResponse, 'The board, grouped or not.') }),
  }),
  boardMerge: createRoute({
    method: 'post', path: '/api/boards/{boardId}/merge', tags: ['boards'], security: AGENT, summary: "Move another board's cards into this one as a new round",
    description: "The cards join as the board's next round, with every voter's vote, note and pin on them copied to the new cards. The merged board keeps all of its own answers, is hidden and is grouped under this one. A card id the board already has gets a new one. A token merges boards of its own host only.",
    request: { params: BoardPathParams, ...body(MergeRequest) },
    responses: withErrors404({ 200: json(MergeResponse, 'What moved.'), 409: json(ErrorBody, 'Both boards have a different file at one path.') }),
  }),
  vote: createRoute({
    method: 'put', path: '/api/boards/{boardId}/votes/{cardId}', tags: ['boards'], security: PERSON, summary: 'Vote on a card',
    description: 'Writes the vote and the board log entry in one transaction, as the signed-in voter.',
    request: { params: CardPathParams, query: HiddenQuery, headers: IdempotencyHeader, ...body(VoteRequest) },
    responses: withErrors404({ 200: json(VoteView, 'The vote as stored.') }),
  }),
  note: createRoute({
    method: 'put', path: '/api/boards/{boardId}/notes/{cardId}', tags: ['boards'], security: PERSON, summary: 'Write the note on a card',
    description: 'Writes the note and its board log entry in one transaction, as the signed-in voter. An empty text clears the note.',
    request: { params: CardPathParams, query: HiddenQuery, ...body(NoteRequest) },
    responses: withErrors404({ 200: json(NoteView, 'The note as stored.') }),
  }),
  pins: createRoute({
    method: 'put', path: '/api/boards/{boardId}/pins/{cardId}', tags: ['boards'], security: PERSON, summary: "Write the pins on a card's picture",
    description: "Replace the full comment list and log the changed comment in one transaction for the signed-in voter. Pinning a comment with x and y requires a picture. A comment without coordinates can go on any card.",
    request: { params: CardPathParams, query: HiddenQuery, ...body(PinsRequest) },
    responses: withErrors404({
      200: json(PinsView, 'The pins as stored.'),
      409: json(ErrorBody, 'The list is not the stored one changed only at pin: another write landed first. Read the board again and retry.'),
    }),
  }),
  votes: createRoute({
    method: 'get', path: '/api/boards/{boardId}/votes', tags: ['boards'], security: EITHER, summary: "The owner's votes on a board",
    request: { params: BoardPathParams, query: HiddenQuery },
    responses: withErrors404({ 200: json(VoteList, 'Votes in card order.') }),
  }),
  voteStream: createRoute({
    method: 'get', path: '/api/boards/{boardId}/votes/stream', tags: ['boards'], security: EITHER, summary: 'Wait for votes',
    description: 'Server-sent events. Sends `ready` when the line is open, then each vote already given, then each new one as it lands (`vote`, data: Vote). Sends `done` and closes once the card has a vote, or, without card, once every card has one. A `: ping` comment every 15 s.',
    request: { params: BoardPathParams, query: VoteStreamQuery.extend(HiddenQuery.shape) },
    responses: withWaitErrors({ 200: stream('event: ready; event: vote, data: Vote; event: done') }),
  }),

  hiddenGet: createRoute({
    method: 'get', path: '/api/hidden', tags: ['hidden'], security: EITHER, summary: 'What is hidden',
    description: 'The summary with its rules, and the list: each rule with what it hides now, then items and boards hidden one by one.',
    responses: withErrors({ 200: json(HiddenResponse, 'What is hidden.') }),
  }),
  hiddenSet: createRoute({
    method: 'post', path: '/api/hidden', tags: ['hidden'], security: EITHER, summary: 'Hide or show a source, an item or a board',
    description: 'A rule on a source hides everything from it; a mark on an item or a board hides it, or with hidden: false shows it although its source is hidden.',
    request: body(HideRequest),
    responses: withErrors404({ 200: json(HideResponse, 'Stored; the summary as it now stands.') }),
  }),
  hiddenLock: createRoute({
    method: 'get', path: '/api/hidden/lock', tags: ['hidden'], security: PERSON, summary: 'The Hidden lock: on or off, and a challenge to sign',
    responses: withErrors({ 200: json(LockInfoResponse, 'The lock as this host sees it.') }),
  }),
  hiddenLockSetup: createRoute({
    method: 'post', path: '/api/hidden/lock/setup', tags: ['hidden'], security: PERSON, summary: 'Add a passkey to the lock',
    description: 'While the lock is on this needs a live unlock token (x-humanctl-unlock): a new device is added from a page that just passed the lock.',
    request: body(LockCreateAnswer),
    responses: withErrors({ 200: json(LockSetupResponse, 'Added; the token sent is released and a new one given.') }),
  }),
  hiddenLockUnlock: createRoute({
    method: 'post', path: '/api/hidden/lock/unlock', tags: ['hidden'], security: PERSON, summary: 'Trade a signature for an unlock token',
    request: body(LockGetAnswer),
    responses: withErrors({ 200: json(LockUnlockResponse, 'Unlocked.') }),
  }),
  hiddenLockOff: createRoute({
    method: 'post', path: '/api/hidden/lock/off', tags: ['hidden'], security: PERSON, summary: 'Turn the lock off (a fresh signature)',
    request: body(LockGetAnswer),
    responses: withErrors({ 200: json(LockInfoResponse, 'Every passkey is removed.') }),
  }),
  hiddenLockRelease: createRoute({
    method: 'post', path: '/api/hidden/lock/release', tags: ['hidden'], security: PERSON, summary: 'End the unlock token in x-humanctl-unlock',
    responses: withErrors({ 200: json(z.object({ ok: z.literal(true) }), 'Released.') }),
  }),

  stream: createRoute({
    method: 'get', path: '/api/stream', tags: ['session'], security: EITHER, summary: 'Live updates',
    description: 'The server sends `hello` with the cursor and a `change` event for each visible write. People receive changes on visible items and boards. Tokens need feed.read and receive changes on their own host. Changes can include reply text, choices and notes. Reconnect with Last-Event-ID or ?since= to replay up to 256 changes after `hello`. For a longer gap the server sets resumed to false. Read the current state again. A ping comment arrives every 15 seconds.',
    request: { query: z.object({ since: z.string().regex(/^\d+$/).optional().openapi({ param: { name: 'since', in: 'query' }, description: 'The seq to replay after, when the client cannot send Last-Event-ID.' }) }) },
    responses: withErrors({ 200: stream('event: hello, data: {cursor, resumed}; event: change, data: Change'), ...tooManyStreams }),
  }),

  inbox: createRoute({
    method: 'get', path: '/api/inbox', tags: ['session'], security: EITHER, summary: 'What the person did on one machine\'s items',
    description: "Read replies, reactions, answers, Seen events, marks, board votes and notes after `since`, oldest first. The event log survives restarts. An agent token needs answers.read and can read only its own host.",
    request: { query: InboxQuery },
    responses: withErrors({ 200: json(InboxResponse, 'The changes, and `now` to pass as since next time.') }),
  }),

  predictionsPut: createRoute({
    method: 'put', path: '/api/boards/{boardId}/predictions', tags: ['boards'], security: AGENT, summary: "Seal predictions of the person's answers, with odds",
    description: "One row per card: a probability for every answer of the card (summing to 1), the pick, why. The board must be the token's host's. Each row names the card's wording as sealed (card_rev). A board's own calls in its JSON are sealed when it is put.",
    request: { params: BoardPathParams, ...body(PredictionsRequest) },
    responses: withErrors404({ 200: json(PredictionsResponse, 'Sealed.') }),
  }),

  boardExport: createRoute({
    method: 'get', path: '/api/boards/{boardId}/export', tags: ['boards'], security: EITHER, summary: "A board's votes as documents, for read_votes.py",
    request: { params: BoardPathParams, query: HiddenQuery },
    responses: withErrors404({ 200: json(BoardExport, 'The page with the board JSON, and every vote, note, pin and log document of the owner\'s voter.') }),
  }),

  analytics: createRoute({
    method: 'get', path: '/api/analytics', tags: ['session'], security: PERSON, summary: 'Telemetry status',
    description: 'Compatibility route. This distribution has no analytics forwarder.',
    responses: withErrors({ 200: json(AnalyticsSettings, 'Always disabled.') }),
  }),
} as const;

export type Routes = typeof routes;
