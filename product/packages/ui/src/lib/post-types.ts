// UI types mirror packages/api/src/blocks.ts. Posts have a title, ordered blocks and a status derived
// from those blocks. Local definitions keep api/src/sse.ts out of the browser type check. Fields marked
// “page” add display data such as resolved URLs and image dimensions.

export type Hue = 'blue' | 'indigo' | 'purple' | 'pink' | 'orange' | 'teal' | 'brown' | 'gray';
export type AgentMark = 'claude' | 'codex' | 'cursor' | 'openclaw' | 'github' | 'spark' | 'board';

export interface TextBlock { type: 'text'; text: string }
/** page: url is where the page serves the file at `path`. */
export interface ImageBlock { type: 'image'; path: string; url: string; caption?: string; alt?: string }
/** page: urls as for image; aspects are each picture's width over height when the page knows them (1.6 when not). */
export interface ImagesBlock { type: 'images'; paths: string[]; urls: string[]; aspects?: number[]; layout?: 'row' | 'pages' }
/** page: board marks a board's own row in a post (it opens the board, with the board glyph). */
export interface PageBlock { type: 'page'; path: string; url: string; title?: string; board?: boolean }
export interface ChartBlock { type: 'chart'; unit: string; values: number[]; labels?: string[] }
export interface StatsBlock { type: 'stats'; items: Array<{ value: string; label: string }> }
export interface CheckBlock { type: 'check'; what: string; result: string }
export interface LinkBlock { type: 'link'; url: string; label?: string }
/** page: text holds the diff even when the post gave a path. */
export interface DiffBlock { type: 'diff'; text: string; path?: string }
export interface ProgressBlock { type: 'progress'; done: number; total: number; label?: string }
export interface ChoiceOption { id: string; label: string; description?: string }
export interface ChoicesBlock { type: 'choices'; question: string; options: ChoiceOption[]; recommended?: string; why?: string }
export interface ReviewBlock { type: 'review'; text: string }
export interface BlockerBlock { type: 'blocker'; text: string; unblocks?: string }
export interface QuestionBlock { type: 'question'; text: string }

export type Block =
  | TextBlock | ImageBlock | ImagesBlock | PageBlock | ChartBlock | StatsBlock | CheckBlock | LinkBlock
  | DiffBlock | ProgressBlock | ChoicesBlock | ReviewBlock | BlockerBlock | QuestionBlock;

export type BlockType = Block['type'];

export const NEEDS_YOU_TYPES: readonly BlockType[] = ['review', 'blocker', 'question', 'choices'];

export function needsYou(blocks: readonly Block[]): boolean {
  return blocks.some((b) => NEEDS_YOU_TYPES.includes(b.type));
}

/** Who sent a post and from where: the agent, its project and its machine, each in its own color. */
export interface PostAuthor {
  agent: string;
  /** The agent's name is only its host: the who line leaves it out, as the machine already says it (whoHtml). */
  anonymous?: boolean;
  mark: AgentMark;
  /** The agent's tile color. */
  hue: Hue;
  project?: { name: string; hue: Hue };
  machine?: { name: string; kind: 'laptop' | 'cloud'; hue: Hue };
}

export interface Reaction { emoji: string; count: number; mine: boolean }

/** A summary of how the ask was settled, such as “You chose $25 deposit” or “Settled by a later post”. */
export interface Settled { text: string; note?: string; checked: boolean }

export interface FeedPost {
  id: string;
  /** A new decision can reuse the same title and choices. */
  questionVersion?: string;
  title: string;
  blocks: Block[];
  author: PostAuthor;
  /** When, as the feed says it ("6:32 PM", "Yesterday") and as an ISO time. */
  time: { label: string; iso: string };
  /** Derive from the blocks unless the page has more context, such as an answer that settled the ask. */
  needsYou: boolean;
  /** Mark unread posts and posts that need attention. When omitted, follow `needsYou`. */
  unread?: boolean;
  pinned?: boolean;
  saved?: boolean;
  replies?: number;
  reactions?: Reaction[];
  settled?: Settled;
  /** page: its dot is ringing, started this many ms ago (lib/hub-dot-page.ts). */
  ring?: number;
  /** page: snoozed: the post folds to one dimmed line, "until 9:00 AM" (lib/hub-tools-page.ts:82-90). */
  snoozedUntil?: string;
  /** page: back from a snooze: a tag over the who line (lib/hub-tools-page.ts:67). */
  woke?: boolean;
  /** page: it just arrived at the top of the feed: it drops in (lib/hub-page.ts:124-125). */
  arrive?: boolean;
  /** page: a tap on the new-post pill let it in this many ms ago: its highlight fades (lib/hub-arrive-page.ts:59). */
  lit?: number;
  /** A hidden post, drawn because hidden things show: its project name takes the hidden color and a lock. */
  hidden?: boolean;
}
