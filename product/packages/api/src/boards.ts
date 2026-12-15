// Agents send board JSON. The page renders the cards from it. Validate the
// fields used by the server and preserve other keys so clients can extend cards.

import { z } from '@hono/zod-openapi';

import { votableCards } from '@humanctl/board/spec';

import { BoardId, CardId, Host, IsoTime, OriginIn, Workspace } from './common.ts';

const Item = z.looseObject({
  id: CardId,
  n: z.number().int().optional(),
  kind: z.string().max(32).optional(),
  judge: z.string().max(200).optional(),
  title: z.string().optional(),
  sitting: z.number().int().min(1).optional(),
});
const Family = z.looseObject({ id: z.string().optional(), judge: z.string().max(200).optional(), items: z.array(Item) });
const Section = z.looseObject({ id: z.string().optional(), judge: z.string().max(200).optional(), families: z.array(Family) });
const Judge = z.looseObject({
  votes: z.array(z.tuple([z.string().regex(/^[A-Za-z0-9_\-.~:@+]{1,32}$/), z.string(), z.string()])).min(3).max(4),
});

export const BoardSpec = z.looseObject({
  meta: z.looseObject({
    title: z.string().trim().min(1, 'is empty').max(300),
    css: z.string().max(512 * 1024, 'is over 512 KB').optional().openapi({ description: "CSS for the board's HTML cards: what the agent added to its built page (boards put <dir> reads its /*name-css*/ blocks). The card's document serves it." }),
    boardId: z.string().regex(/^[A-Za-z0-9_\-.~:@+]{1,120}$/).optional(),
    sitting: z.number().int().min(1).optional(),
    answers: z.union([z.literal(3), z.literal(4)]).optional(),
    voterMode: z.enum(['solo', 'group']).optional(),
    voters: z.array(z.looseObject({ slug: z.string(), name: z.string().optional() })).optional(),
    agent: z.string().max(24).optional(),
    description: z.string().optional(),
    cover: z.string().max(200).optional().openapi({ description: "Use the picture on this card as the board cover in Taste. Ignore a missing card or picture. The owner can override the cover." }),
  }),
  judges: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,23}$/), Judge).optional(),
  sections: z.array(Section).min(1, 'needs at least one section'),
}).superRefine((spec, ctx) => {
  // As today's put (board audit B9): a board with no card to vote on is kept, and a judge the board does not know is
  // drawn with Look's answers (packages/board judgeVotes, as the engine reads it). A repeated card id stays refused.
  const seen = new Set<string>();
  for (const c of votableCards(spec)) {
    if (seen.has(c.id)) ctx.addIssue({ code: 'custom', path: ['sections'], message: `card id "${c.id}" appears twice` });
    seen.add(c.id);
  }
}).openapi('BoardSpec');
export type BoardSpec = z.output<typeof BoardSpec>;

// ---- judges and their answers: packages/board (D-10), shared with the page ----

export { boardFresh, cardsChange, cardsMark, judgeAnswers, votableCards, type VotableCard } from '@humanctl/board/spec';

// ---- routes' shapes ----------------------------------------------------------

export const BoardPathParams = z.object({ boardId: BoardId.openapi({ param: { name: 'boardId', in: 'path' } }) });
export const CardPathParams = BoardPathParams.extend({ cardId: CardId.openapi({ param: { name: 'cardId', in: 'path' } }) });

export const BoardOpened = z.object({ ok: z.literal(true), openedAt: IsoTime.nullable() }).openapi('BoardOpened');

// Taste returns cover preferences only to the person viewing the board.

export const BoardCover = z.object({
  cardId: z.string(),
  file: z.string().openapi({ description: "The card's picture, a path among the board's files (GET /api/boards/{boardId}/files/{path})." }),
  by: z.enum(['person', 'agent']).openapi({ description: "The value `person` means the owner picked the cover. The value `agent` means it came from meta.cover in the board JSON." }),
}).openapi('BoardCover');

export const BoardPreview = z.object({
  loves: z.array(z.string()).max(4).openapi({ description: "Up to four paths to board pictures. Show cards rated Love first, then Like, in board order within each rating. Fill remaining slots with the earliest other pictures." }),
  first: z.array(z.string()).max(4).openapi({ description: "The board's first four pictures, in board order." }),
}).openapi('BoardPreview');
export type BoardCover = z.output<typeof BoardCover>;
export type BoardPreview = z.output<typeof BoardPreview>;

export const CoverRequest = z.strictObject({
  on: z.boolean().openapi({ description: 'true: the card is the cover; false: Remove as cover.' }),
}).openapi('CoverRequest');
export const CoverResponse = z.object({ ok: z.literal(true), cover: BoardCover.nullable() }).openapi('CoverResponse');

export const SittingRequest = z.strictObject({
  sitting: z.number().int().min(1).openapi({ description: "The round to open: from the build's meta.sitting to the board's last round.", example: 2 }),
}).openapi('SittingRequest');

export const GroupRequest = z.strictObject({
  first: BoardId.nullable().openapi({ description: "The first board of the group this board joins; null takes the board out of its group. A group is one level: a first board that is itself in a group gives its own first.", example: 'podcast-ep1' }),
}).openapi('GroupRequest');
export const GroupResponse = z.object({ ok: z.literal(true), boardId: BoardId, group: z.string().nullable() }).openapi('GroupResponse');

export const MergeRequest = z.strictObject({
  from: BoardId.openapi({ description: "The board whose cards move into this one, as a new round. It stays as it is, with its answers, hidden and grouped under this board.", example: 'podcast-ep1-r2' }),
}).openapi('MergeRequest');
export const MergeResponse = z.object({
  ok: z.literal(true), boardId: BoardId, from: BoardId, sitting: z.number().int().openapi({ description: 'The new round the cards joined.' }),
  cards: z.number().int(), votes: z.number().int(), notes: z.number().int(), pins: z.number().int(), renamed: z.record(z.string(), z.string()).openapi({ description: 'Cards whose id the board already had, old id to new id.' }),
}).openapi('MergeResponse');

export const BoardPutRequest = z.strictObject({
  spec: BoardSpec,
  origin: OriginIn.optional().openapi({ description: "Where the board came from, as a post's origin: the repo gives the board's tile its project color (today the old app's board commands)." }),
  workspace: Workspace.optional().openapi({ description: "The workspace of the board's feed card, post board-<board> (deck-<board> for a card made before the rename): today's put sent the folder's workspace (lib/hub.ts:155), so an imported card is keyed by it. Defaults to boards." }),
  files: z.record(z.string().min(1).max(1100), z.string().regex(/^[0-9a-f]{64}$/))
    .refine((m) => Object.keys(m).length <= 4000, 'names at most 4000 files')
    .optional()
    .openapi({ description: "Maps file paths to SHA-256 hashes. The CLI supplies it when publishing a directory. A named file becomes available if its latest upload has the matching hash. Omitting the map leaves the served files unchanged." }),
}).openapi('BoardPutRequest');

export const BoardPutResponse = z.object({
  ok: z.literal(true), boardId: BoardId, cards: z.number().int(), seq: z.number().int(), deduped: z.boolean(),
  url: z.string().openapi({ description: "The board's page, as today's put answered it: /taste/<board>/." }),
}).openapi('BoardPutResponse');

export const BoardCardView = z.object({
  id: z.string(), n: z.number().int().nullable(), judge: z.string(), answers: z.array(z.string()), title: z.string().nullable(), sitting: z.number().int(),
  vote: z.string().nullable().openapi({ description: "The signed-in voter's answer (or the owner's, for a token); null when not voted." }),
  note: z.string().nullable().openapi({ description: "Deprecated for one release. Read `pins` instead. This field joins the top-level comments with a blank line and returns null if there are none." }),
  pins: z.array(z.object({ n: z.number().int(), x: z.number().optional(), y: z.number().optional(), text: z.string(), t: z.string() })).openapi({ description: "This voter's comments in order of entry (n). A comment with x and y marks a spot on a picture. A comment without coordinates applies to the card. This includes notes from older boards." }),
  votedAt: IsoTime.nullable().openapi({ description: 'When the vote was cast (its t); null with no vote, or for one carried over from another round.' }),
  writeId: z.string().nullable().openapi({ description: "The Idempotency-Key of the write that set the vote, when it carried one; null otherwise. A page tells its own unsent writes from another device's answer by it." }),
}).openapi('BoardCard');

export const BoardSummary = z.object({
  boardId: BoardId, title: z.string(), summary: z.string().nullable(), host: Host.nullable(), agent: z.string().nullable(),
  cards: z.number().int(), voted: z.number().int(), createdAt: IsoTime, updatedAt: IsoTime,
  project: z.string().nullable().openapi({ description: 'The project the board shows: the one set on it (projectSet), else origin.project, else origin.repo.' }),
  projectSet: z.string().nullable().openapi({ description: 'The project set on the board with POST /api/boards/{boardId}/meta; null when none was, and project falls back to the origin.' }),
  tags: z.array(z.string()).openapi({ description: 'The board\'s tags, lower case without #; empty when none were set.' }),
  archived: z.boolean().openapi({ description: 'True on an archived board. The list still returns it so a search can find it; the page leaves it out of every list, tab and count.' }),
  repo: z.string().nullable().optional().openapi({ description: "Source repository from origin.repo. Taste uses the repository color on the tile. Null if unspecified." }),
  session: z.string().nullable().optional().openapi({ description: 'The originating session from --session, HUMANCTL_SESSION or the harness session ID. Taste can group boards by session. Older boards may have no ID.' }),
  group: z.string().nullable().optional().openapi({ description: "ID of the first board in a group. Null for that board and for standalone boards. Taste shows one row per group." }),
  lastVoteAt: IsoTime.nullable().openapi({ description: "The voter's latest answer on the board; boards list by it, else by updatedAt." }),
  sitting: z.number().int().openapi({ description: "The round the board opens on: the build's meta.sitting, or a later one the person started." }),
  sittings: z.number().int().openapi({ description: 'How many rounds the board has.' }),
  waiting: z.number().int().openapi({ description: 'Cards in the open round with no answer.' }),
  later: z.number().int().openapi({ description: 'Cards in rounds after the open one.' }),
  fresh: z.enum(['new', 'updated']).nullable().openapi({ description: 'new: not started; updated: its cards changed since the person last opened it or answered on it (today lib/hub-taste-fresh.ts).' }),
  change: z.object({ at: IsoTime, added: z.number().int(), changed: z.number().int(), removed: z.number().int(), sections: z.number().int() }).nullable()
    .openapi({ description: 'What the latest put did to the cards a person sees, and when; null when no put changed them.' }),
  openedAt: IsoTime.nullable().openapi({ description: 'The last time the person opened the board.' }),
  hidden: z.boolean().optional().openapi({ description: 'True on a hidden board: an answer to a person who asked with ?hidden=1, or to the token of the host that put it.' }),
  cover: BoardCover.nullable().optional().openapi({ description: "The selected cover, or meta.cover if no cover was selected. Null if neither applies. Only returned to the person viewing the board." }),
  preview: BoardPreview.optional().openapi({ description: "Both sets of pictures available in the display settings for tiles without a cover. Only returned to the person viewing the board." }),
}).openapi('BoardSummary');

// The page and the CLI can both archive boards, edit tags and change the project.

/** One tag as written (#hero or Hero) and as kept: lower case, no #. */
export const BoardTag = z.string().trim().transform((t) => t.replace(/^#+/, '').toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/, 'is not a tag: letters, digits, dash or underscore, up to 32'));

export const BoardMetaRequest = z.strictObject({
  archived: z.boolean().optional().openapi({ description: 'true archives the board: it leaves every Taste list, tab and count and stays searchable. false restores it. Writes no vote and drops none.' }),
  tags: z.array(BoardTag).max(20).transform((l) => [...new Set(l)]).optional().openapi({ description: 'The board\'s whole tag list, replacing the one it had: [] clears it. Written with or without the leading #.' }),
  project: z.string().trim().max(120).nullable().transform((p) => (p ? p : null)).optional().openapi({ description: 'The project the board shows, in place of origin.project and origin.repo. null or empty goes back to them. Never derived from the repo.' }),
}).refine((r) => r.archived !== undefined || r.tags !== undefined || r.project !== undefined, 'sets at least one of archived, tags, project').openapi('BoardMetaRequest');
export type BoardMetaIn = z.input<typeof BoardMetaRequest>;
export const BoardMetaResponse = z.object({
  ok: z.literal(true), boardId: BoardId, archived: z.boolean(), tags: z.array(z.string()), project: z.string().nullable().openapi({ description: 'The project as shown: the one set, else origin.project, else origin.repo.' }),
  projectSet: z.string().nullable().openapi({ description: 'The project that was set; null when none was.' }), deduped: z.boolean(),
}).openapi('BoardMetaResponse');

export const BoardList = z.object({ boards: z.array(BoardSummary) }).openapi('BoardList');

// Each search hit includes the board that holds the matching card or note.

export const BoardSearchQuery = z.object({
  q: z.string().trim().min(1).max(200).openapi({ param: { name: 'q', in: 'query' }, description: 'Words to find: every word must start a word of the card or note.' }),
  hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: '1 includes hidden boards (a person only, as the board list).' }),
});
export const BoardHit = z.object({
  boardId: BoardId, boardTitle: z.string(),
  kind: z.enum(['card', 'note']).openapi({ description: "card: the card's own words; note: the voter's note on it (the voter's own notes only)." }),
  cardId: z.string(), cardTitle: z.string().nullable(),
  text: z.string().openapi({ description: 'The words around the match.' }),
  hidden: z.boolean().optional(),
}).openapi('BoardHit');
export type BoardHit = z.output<typeof BoardHit>;
export const BoardSearchResponse = z.object({ hits: z.array(BoardHit) }).openapi('BoardSearchResponse');

export const BoardView = BoardSummary.extend({
  next: z.object({ sitting: z.number().int(), cards: z.number().int() }).nullable().openapi({ description: 'The round after the open one and its cards, when the board has one: the end screen offers it.' }),
  voterId: z.string().nullable(),
  cardList: z.array(BoardCardView),
  spec: z.record(z.string(), z.unknown()).openapi({ description: 'The whole board JSON, as put.' }),
  predictions: z.array(z.object({ predictor: z.string(), calls: z.record(z.string(), z.object({ v: z.string(), why: z.string().optional() })) }))
    .openapi({ description: "Predictions sealed through PUT .../predictions, per predictor: each card's latest pick sealed before the voter's answer. The board JSON's own `call` and `calls` are in `spec`." }),
}).openapi('Board');

// ---- the taste profile (today GET /api/taste/profile, lib/hub-taste-score.ts and lib/hub-taste-trend.ts) ----

export { scoreBoard, tasteProfile, type ScoreInput, type Scored, type TasteProfile as TasteProfileData } from '@humanctl/board/score';

const Split = { called: z.number().int(), same: z.number().int(), near: z.number().int(), far: z.number().int() };
const Range = z.object({ mid: z.number(), lo: z.number(), hi: z.number() });
const Direction = z.enum(['up', 'down', 'flat', 'unknown']);
const TrendWindow = z.object({ boards: z.number().int(), called: z.number().int(), exact: z.number(), close: z.number(), chance: z.number(), from: z.string(), to: z.string() });
const TrendGroup = z.object({
  key: z.string(), label: z.string(), boards: z.number().int(), called: z.number().int(), exact: z.number(), close: z.number(),
  recent: z.number().optional(), before: z.number().optional(), window: z.number().int().optional(), direction: Direction,
});
const TrendPoint = z.object({
  id: z.string().optional().openapi({ description: 'The board; absent on a hidden board.' }), title: z.string().optional(), agent: z.string(), host: z.string().optional(), at: IsoTime,
  ...Split, exact: z.number(), close: z.number(), chance: z.number(), line: z.number(), lineClose: z.number(),
  expected: Range.optional().openapi({ description: 'The range the boards before this one would have given it.' }), inside: z.boolean().optional(),
});
const TasteTrend = z.object({
  boards: z.number().int(), skipped: z.number().int(), min: z.number().int(), need: z.number().int(), points: z.array(TrendPoint),
  window: z.number().int().optional(), recent: TrendWindow.optional(), before: TrendWindow.optional(), direction: Direction,
  change: z.number().optional(), margin: z.number().optional(), aboveChance: z.object({ recent: z.number(), before: z.number() }).optional(),
  headline: z.string().openapi({ description: 'One sentence with the numbers, the same on the page and in the CLI.' }), detail: z.string(),
  long: z.object({ first: TrendWindow, last: TrendWindow, direction: Direction, text: z.string() }).optional(),
  next: Range.extend({ close: Range, spreadBoards: z.number().int(), text: z.string(), basis: z.string() }).optional(),
  backtest: z.object({ boards: z.number().int(), inside: z.number().int(), text: z.string() }).optional(),
  kinds: z.array(TrendGroup), agents: z.array(TrendGroup), machines: z.array(TrendGroup),
}).openapi('TasteTrend');
const KindRow = z.object({ kind: z.string(), label: z.string(), voted: z.number().int(), ...Split });

export const TasteProfile = z.object({
  you: z.object({
    boards: z.number().int(), boardsVoted: z.number().int(), voted: z.number().int(), notes: z.number().int(), noted: z.number().int(),
    middle: z.number().int(), minutes: z.number().int(), firstVoteAt: IsoTime.optional(), lastVoteAt: IsoTime.optional(),
  }).openapi({ description: "Counts answered cards, notes, answers with notes, middle choices and minutes spent voting. Time excludes gaps longer than five minutes." }),
  predictions: z.object({ sealed: z.number().int(), boards: z.number().int(), ...Split }).openapi({ description: 'Compares sealed predictions with actual answers. Counts exact matches, answers one step away and larger differences.' }),
  kinds: z.array(KindRow),
  areas: z.array(z.object({ boardId: BoardId, boardTitle: z.string(), section: z.string(), title: z.string(), ...Split })).openapi({ description: 'Sections with at least 8 answered predictions, on boards not hidden.' }),
  boards: z.array(z.object({ boardId: BoardId, title: z.string(), agent: z.string().nullable(), cards: z.number().int(), voted: z.number().int(), notes: z.number().int(), minutes: z.number().int(), lastVoteAt: IsoTime.optional(), ...Split })),
  weeks: z.array(z.object({ start: z.string(), voted: z.number().int(), notes: z.number().int(), ...Split })),
  hours: z.array(z.tuple([z.number().int(), z.number().int(), z.number().int(), z.record(z.string(), z.number().int())]))
    .openapi({ description: 'Voting by hour, oldest first: [hours since 1970 UTC, cards answered, notes typed, {boardId: cards}]. The page folds hours into its local days.' }),
  unnamed: z.number().int().openapi({ description: 'Boards counted in the totals and named nowhere here (hidden ones).' }),
  trend: TasteTrend,
}).openapi('TasteProfile');

export const TasteProfileResponse = z.object({ profile: TasteProfile }).openapi('TasteProfileResponse');

// ---- the run across boards (today POST /api/taste/run, lib/hub-taste-run.ts) ----

export { planRun, runSections, type RunBoard, type RunMemory, type RunPlan } from '@humanctl/board/run';

// Keep the newest entries in each list and skip IDs over 200 characters.
// A long history of skipped cards must still allow the next run to start.
const RunIds = (n: number) => z.array(z.unknown()).transform((a) => a.filter((x): x is string => typeof x === 'string' && x.length <= 200).slice(-n));
const RunSkip = z.record(z.string(), z.unknown()).transform((o) => {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(o).slice(0, 200)) {
    if (k.length > 200 || !Array.isArray(v)) continue;
    const l = v.filter((x): x is string => typeof x === 'string' && x.length <= 200).slice(-500);
    if (l.length) out[k] = l;
  }
  return out;
});
export const RunRequest = z.object({
  played: RunIds(200).optional().openapi({ description: 'Boards that had a turn on this device, oldest first: the turn goes on from them. The newest 200 are kept.' }),
  skip: RunSkip.optional().openapi({ description: 'Cards passed over in this run, by board: they wait until everything else is dealt. 200 boards and the newest 500 cards each are kept.' }),
  resume: z.object({ boardId: z.string().max(200), cards: RunIds(200) }).nullable().optional().openapi({ description: 'The stint in hand: it comes first while any of its cards has no answer. The newest 200 cards are kept.' }),
  after: z.string().max(200).optional().openapi({ description: 'The board just played: the answer says how many of its cards still have no answer.' }),
  limit: z.number().int().min(1).max(500).optional().openapi({ description: 'Number of stints to plan. Defaults to 12 and accepts up to 500.' }),
  hidden: z.boolean().optional().openapi({ description: "Set to true to request hidden boards, as with ?hidden=1. A person must first unlock Hidden." }),
}).openapi('RunRequest');

const Stint = z.object({
  boardId: BoardId, title: z.string(), project: z.string().nullable(), section: z.object({ id: z.string(), title: z.string() }),
  cards: z.array(z.string()).openapi({ description: 'The cards the stint plays, in board order.' }),
  todo: z.number().int().openapi({ description: 'Of those, the cards with no answer.' }),
  sectionLeft: z.number().int(), boardLeft: z.number().int(),
  url: z.string().openapi({ description: 'The page that plays it: /taste/<board>?run=<card ids>.' }),
  hidden: z.literal(true).optional().openapi({ description: 'A hidden board, dealt only when the run was asked with ?hidden=1.' }),
}).openapi('Stint');
const RunPlanView = z.object({ next: Stint.nullable(), stints: z.array(Stint), cards: z.number().int(), boards: z.number().int(), skipped: z.number().int() });
export const RunResponse = z.object({
  run: RunPlanView,
  after: z.object({ boardId: BoardId, title: z.string(), waiting: z.number().int() }).nullable(),
}).openapi('RunResponse');

/** GET /api/taste-queue: today's GET /api/taste/queue (lib/hub-server.ts:193-195; `humanctl boards queue`). */
export const TasteQueueQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional().openapi({ param: { name: 'limit', in: 'query' }, description: 'How many stints to plan; 12 by default, up to 500 as today (--stints).' }),
  hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: "1 puts hidden boards in, as the board list does: the person's, and a token's for its own host (today's --hidden)." }),
});
export const QueueRow = z.object({
  id: BoardId, title: z.string(),
  url: z.string().openapi({ description: "The page that plays the board, as today's: /taste/<board>/." }),
  waiting: z.number().int().openapi({ description: 'Cards with no answer in the round the board is open on.' }),
  cards: z.number().int(), voted: z.number().int(),
  round: z.number().int(), rounds: z.number().int(),
  repo: z.string().nullable().openapi({ description: "The board's repo: its stints take today's color from it (runHue(repo))." }),
  hidden: z.literal(true).optional().openapi({ description: 'A hidden board, listed only with ?hidden=1.' }),
}).openapi('QueueRow');
export const TasteQueueResponse = z.object({
  ok: z.literal(true),
  queue: z.array(QueueRow).openapi({ description: "The boards with cards to answer, taking turns as today's queue: the started board closest to done, then the newest not started, then the next of each." }),
  run: RunPlanView.openapi({ description: 'Up next: the first stints of a fresh run over the same boards (POST /api/taste-run plans one that remembers).' }),
  scope: z.object({ host: z.string() }).optional().openapi({ description: "A token's answer covers only its own host's boards." }),
}).openapi('TasteQueueResponse');
