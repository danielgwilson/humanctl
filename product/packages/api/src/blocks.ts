// Each post has a title and an ordered list of blocks. The API schemas,
// CLI and browser use this list and the same status rules.

import { z } from '@hono/zod-openapi';

export const BLOCK_TYPES = [
  'text', 'image', 'images', 'page', 'chart', 'stats', 'check', 'link', 'diff', 'progress',
  'choices', 'review', 'blocker', 'question',
] as const;
export type BlockType = typeof BLOCK_TYPES[number];

export const NEEDS_YOU_TYPES: readonly BlockType[] = ['review', 'blocker', 'question', 'choices'];
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
export const PAGE_EXTENSIONS = ['.html', '.htm', '.md'];
export const MEDIA_MAX = 8;
export const DIFF_MAX = 20000;

// ---- field helpers ----------------------------------------------------------

const missingOr = (what: string) => ({ error: (iss: { input?: unknown }) => (iss.input === undefined ? 'is missing' : `must be ${what}`) });

// Short text. A number is accepted and turned into text, because YAML and
// Markdown frontmatter read `value: 1` or `id: 2` as numbers.
const words = (max: number) => z
  .union([z.string(), z.number()], missingOr('text'))
  .transform((v) => String(v).trim())
  .pipe(z.string().min(1, 'is empty').max(max, `is over ${max} characters`));

// Markdown text, kept as written.
const markdown = (max: number) => z
  .string(missingOr('text'))
  .refine((s) => s.trim().length > 0, 'is empty')
  .refine((s) => s.length <= max, `is over ${max} characters; split it into two text blocks or attach a page`);

const extOf = (p: string): string => { const m = /\.[A-Za-z0-9]+$/.exec(p); return m ? m[0].toLowerCase() : ''; };

const filePath = (exts: string[], what: string) => z
  .string(missingOr('a file path'))
  .trim()
  .min(1, 'is empty')
  .max(500, 'is over 500 characters')
  .refine((p) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(p), 'must be a local file path, not a URL')
  .refine((p) => exts.includes(extOf(p)), `must be ${what} ending in ${exts.join(', ')}`);

// A path with no file extension names an artifact already on the server by its id as stored (a picture imported
// from today's store has one): the server checks that it is there and is a picture or a page.
const STORED_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const isStoredId = (p: string): boolean => extOf(p) === '' && STORED_ID.test(p);
const mediaPath = (exts: string[], what: string) => z
  .string(missingOr('a file path'))
  .trim()
  .min(1, 'is empty')
  .max(500, 'is over 500 characters')
  .refine((p) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(p), 'must be a local file path, not a URL')
  .refine((p) => exts.includes(extOf(p)) || isStoredId(p), `must be ${what} ending in ${exts.join(', ')}, or the id of an upload already on the server`);

const imagePath = mediaPath(IMAGE_EXTENSIONS, 'an image file');
const pagePath = mediaPath(PAGE_EXTENSIONS, 'a page file');

// The project is a display name, like origin.project. Post and workspace IDs remain separate.
const project = words(64).refine((v) => !/\p{Cc}/u.test(v), 'use a single line for the project name');

// An option's id (and recommended), as today took it (lib/hub-store.ts:545): any text, trimmed, up to 64. It is only
// ever data: the answer's choiceId, a key, a comparison; never a selector or a URL.
const optionId = z
  .union([z.string(), z.number()], missingOr('an option id'))
  .transform((v) => String(v).trim())
  .pipe(z.string().min(1, 'is empty').max(64, 'is over 64 characters'));

const count = (what: string) => z.number(missingOr('a whole number')).int(`must be a whole number (${what})`);

// ---- the blocks -------------------------------------------------------------

export const TextBlock = z.strictObject({
  type: z.literal('text'),
  text: markdown(4000),
  // The CLI sets this for --summary and --body. The feed row displays the summary.
  // posts update uses the role to replace just the requested text.
  role: z.enum(['summary', 'body']).optional(),
});

export const ImageBlock = z.strictObject({
  type: z.literal('image'),
  path: imagePath,
  caption: words(200).optional(),
});

export const ImagesBlock = z.strictObject({
  type: z.literal('images'),
  paths: z.array(imagePath, missingOr('a list of image paths'))
    .min(2, 'needs 2 to 8 paths; for one image use an image block')
    .max(MEDIA_MAX, `holds at most ${MEDIA_MAX} paths`),
  layout: z.enum(['row', 'pages'], missingOr('row or pages')).optional(),
});

export const PageBlock = z.strictObject({
  type: z.literal('page'),
  path: pagePath,
  title: words(120).optional(),
});

export const ChartBlock = z.strictObject({
  type: z.literal('chart'),
  unit: words(40),
  // A drop from the previous day draws a bar below zero.
  values: z.array(z.number(missingOr('a number')).finite('must be a finite number'), missingOr('a list of numbers'))
    .min(2, 'needs 2 to 31 numbers')
    .max(31, 'holds at most 31 numbers'),
  labels: z.array(words(16), missingOr('a list of labels')).optional(),
}).superRefine((b, ctx) => {
  if (b.labels && b.labels.length !== b.values.length) {
    ctx.addIssue({ code: 'custom', path: ['labels'], message: `has ${b.labels.length} labels for ${b.values.length} values; give one label per value` });
  }
});

export const StatsBlock = z.strictObject({
  type: z.literal('stats'),
  items: z.array(z.strictObject({ value: words(24), label: words(60) }), missingOr('a list of {value, label}'))
    .min(1, 'needs 1 to 4 items')
    .max(4, 'holds at most 4 items; put the rest in text'),
});

export const CheckBlock = z.strictObject({
  type: z.literal('check'),
  what: words(200),
  result: words(200),
});

export const LinkBlock = z.strictObject({
  type: z.literal('link'),
  url: z.string(missingOr('a URL')).trim().max(500, 'is over 500 characters').regex(/^https?:\/\/\S+$/, 'must be a web address starting with http:// or https://'),
  label: words(80).optional(),
});

export const DiffBlock = z.strictObject({
  type: z.literal('diff'),
  text: z.string(missingOr('text')).max(DIFF_MAX, `is over ${DIFF_MAX} characters; send the part to read and link the rest`).optional(),
  path: filePath(['.diff', '.patch'], 'a diff file').optional(),
}).superRefine((b, ctx) => {
  if ((b.text === undefined) === (b.path === undefined)) {
    ctx.addIssue({ code: 'custom', path: [], message: 'needs exactly one of text (the diff itself) or path (a .diff or .patch file)' });
  } else if (b.text !== undefined && !diffHasHunk(b.text)) {
    ctx.addIssue({ code: 'custom', path: ['text'], message: 'is not a unified diff: it has no @@ hunk with lines (give the output of git diff)' });
  }
});

export const ProgressBlock = z.strictObject({
  type: z.literal('progress'),
  done: count('steps done').min(0, 'must be 0 or more'),
  total: count('steps in all').min(1, 'must be 1 or more'),
  label: words(120).optional(),
}).superRefine((b, ctx) => {
  if (b.done > b.total) ctx.addIssue({ code: 'custom', path: ['done'], message: `is ${b.done}, more than total ${b.total}` });
});

export const ChoicesBlock = z.strictObject({
  type: z.literal('choices'),
  // Today's limits (lib/hub-store.ts:541-545, :581): the prompt to 4000, 1 to 12 options, a label to 120 and a
  // description to 400. Today clipped past them; an ask that worked today must post here.
  question: words(4000),
  options: z.array(z.strictObject({ id: optionId, label: words(120), description: words(400).optional() }), missingOr('a list of options'))
    .min(1, 'needs 1 to 12 options')
    .max(12, 'holds at most 12 options'),
  // The following fields are optional. A person can always select an option with one tap.
  recommended: optionId.optional(),
  // Today's ask --escalation (lib/hub-store.ts:584, up to 16; "ask" when not given), kept apart from the blocker
  // block: --escalation block and --status blocked both drew as blocked, and ask get tells them apart by this.
  escalation: words(16).optional(),
  // The reason (today's --reason), shown under Details as "Why the default", with or without a recommendation.
  why: words(500).optional(),
  // The rest of today's ask Details rows (lib/hub-page.ts:737), each clipped at 300 there (lib/hub-store.ts:585-588).
  unblocks: words(300).optional(),
  whyNow: words(300).optional(),
  ifIgnored: words(300).optional(),
}).superRefine((b, ctx) => {
  const ids = b.options.map((o) => o.id);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup) ctx.addIssue({ code: 'custom', path: ['options'], message: `use each id once; "${dup}" appears twice` });
  if (b.recommended !== undefined && !ids.includes(b.recommended)) {
    ctx.addIssue({ code: 'custom', path: ['recommended'], message: `is "${b.recommended}", which is not an option id (${ids.join(', ')})` });
  }
});

// Status blocks. Each one puts the post in "needs you".
export const ReviewBlock = z.strictObject({ type: z.literal('review'), text: words(500) });
export const BlockerBlock = z.strictObject({ type: z.literal('blocker'), text: words(500), unblocks: words(200).optional() });
export const QuestionBlock = z.strictObject({ type: z.literal('question'), text: words(500) });

export const BLOCK_SCHEMAS = {
  text: TextBlock,
  image: ImageBlock,
  images: ImagesBlock,
  page: PageBlock,
  chart: ChartBlock,
  stats: StatsBlock,
  check: CheckBlock,
  link: LinkBlock,
  diff: DiffBlock,
  progress: ProgressBlock,
  choices: ChoicesBlock,
  review: ReviewBlock,
  blocker: BlockerBlock,
  question: QuestionBlock,
} as const;

export const Block = z.discriminatedUnion('type', [
  TextBlock, ImageBlock, ImagesBlock, PageBlock, ChartBlock, StatsBlock, CheckBlock, LinkBlock,
  DiffBlock, ProgressBlock, ChoicesBlock, ReviewBlock, BlockerBlock, QuestionBlock,
]);
export type Block = z.output<typeof Block>;

export const Post = z.strictObject({
  title: words(300),
  project: project.optional(),
  // A title alone is today's `post "title"` with no other flag (post-flags.ts in the CLI). A post document the
  // agent writes still needs a block: validatePost refuses an empty list unless titleOnly is set.
  blocks: z.array(Block).max(40, 'holds at most 40 blocks'),
}).openapi('PostDocument');
export type Post = z.output<typeof Post>;

// A board's feed card (the server's board-card.ts) holds a board block. posts update puts the card again with its
// fields changed, so a put may carry the board block the stored card already holds, and only that one (the server
// checks); an agent's post never makes one.
export const BoardBlock = z.strictObject({ type: z.literal('board'), boardId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/), cards: z.number().int().min(0) });
export const PostPutDocument = Post.extend({ blocks: z.array(z.union([Block, BoardBlock])).max(40, 'holds at most 40 blocks') }).openapi('PostPutDocument');
export type PostPutDocument = z.output<typeof PostPutDocument>;

// ---- validation with readable errors ----------------------------------------

export type Validation = { ok: true; post: Post } | { ok: false; errors: string[] };

// `where(i)` names block i in the author's own terms (a line number, an array index).
// `titleOnly` takes a post with no blocks: today's `post "title"` with no other flag. `boards` takes the board block
// a board's feed card holds (posts update puts the card again).
export interface ValidateOptions { where?: (index: number, type: string) => string; titleOnly?: boolean; boards?: boolean }

const fieldsOf = (type: BlockType): string[] => Object.keys((BLOCK_SCHEMAS[type] as unknown as { shape: Record<string, unknown> }).shape).filter((k) => k !== 'type');

function issueLines(issues: z.core.$ZodIssue[], prefix: string, type?: BlockType): string[] {
  return issues.map((iss) => {
    const at = iss.path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('').replace(/^\./, '');
    if (iss.code === 'unrecognized_keys') {
      const allowed = type ? fieldsOf(type) : ['title', 'project', 'blocks'];
      return `${prefix}${at ? `${at}: ` : ''}unknown field${iss.keys.length > 1 ? 's' : ''} ${iss.keys.map((k) => `"${k}"`).join(', ')}; ${type ? `the ${type} block has` : 'a post has'} ${allowed.join(', ')}`;
    }
    return `${prefix}${at ? `${at} ` : ''}${iss.message}`;
  });
}

export function validatePost(input: unknown, opts: ValidateOptions = {}): Validation {
  const where = opts.where || ((i: number, t: string) => `blocks[${i}]${t ? ` (${t})` : ''}`);
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['the post must be an object with title and blocks'] };
  const raw = input as Record<string, unknown>;
  const shell = z.strictObject({ title: words(300), project: project.optional(), blocks: z.array(z.unknown(), missingOr('a list of blocks')).min(opts.titleOnly ? 0 : 1, 'needs at least one block').max(40, 'holds at most 40 blocks') })
    .safeParse(raw);
  if (!shell.success) errors.push(...issueLines(shell.error.issues, 'post: '));
  const blocks: Block[] = [];
  const list = Array.isArray(raw.blocks) ? raw.blocks : [];
  list.forEach((b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) { errors.push(`${where(i, '')}: must be an object with a type`); return; }
    const t = (b as Record<string, unknown>).type;
    if (t === undefined) { errors.push(`${where(i, '')}: has no type; use one of ${BLOCK_TYPES.join(', ')}`); return; }
    if (t === 'board' && opts.boards) {
      const r = BoardBlock.safeParse(b);
      if (r.success) blocks.push(r.data as unknown as Block); else errors.push(...issueLines(r.error.issues, `${where(i, 'board')}: `));
      return;
    }
    if (!(BLOCK_TYPES as readonly unknown[]).includes(t)) { errors.push(`${where(i, String(t))}: "${String(t)}" is not a block type; use one of ${BLOCK_TYPES.join(', ')}`); return; }
    const type = t as BlockType;
    const r = (BLOCK_SCHEMAS[type] as z.ZodType).safeParse(b);
    if (!r.success) errors.push(...issueLines(r.error.issues, `${where(i, type)}: `, type));
    else blocks.push(r.data as Block);
  });
  // Rules across blocks.
  const media = list.reduce((n: number, b) => {
    const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
    if (o.type === 'image' || o.type === 'page') return n + 1;
    if (o.type === 'images' && Array.isArray(o.paths)) return n + o.paths.length;
    return n;
  }, 0);
  if (media > MEDIA_MAX) errors.push(`post: ${media} images and pages in all; a post holds ${MEDIA_MAX}. Send the ones that matter or put the set in one page`);
  const choices = list.filter((b) => b && typeof b === 'object' && (b as Record<string, unknown>).type === 'choices').length;
  if (choices > 1) errors.push(`post: ${choices} choices blocks; a post asks one question with choices. Split it into two posts`);
  if (errors.length) return { ok: false, errors };
  return { ok: true, post: { title: shell.data!.title, ...(shell.data!.project ? { project: shell.data!.project } : {}), blocks } };
}

// ---- derived status ---------------------------------------------------------

export function needsYou(post: Post): boolean {
  return post.blocks.some((b) => NEEDS_YOU_TYPES.includes(b.type));
}

// The feed groups by the strongest status block: blocked, then decide, then
// question, then review. A post with none is an update.
export function postStatus(post: Post): 'blocked' | 'decide' | 'question' | 'review' | 'update' {
  const has = (t: BlockType): boolean => post.blocks.some((b) => b.type === t);
  if (has('blocker')) return 'blocked';
  if (has('choices')) return 'decide';
  if (has('question')) return 'question';
  if (has('review')) return 'review';
  return 'update';
}

// ---- unified diff check (from main/lib/hub-diff.ts parseDiff) ------

export function diffHasHunk(raw: string): boolean {
  const text = String(raw).replace(/\r\n?/g, '\n').slice(0, DIFF_MAX);
  type Hunk = { lines: string[] };
  type DiffFile = { hunks: Hunk[]; other?: boolean };
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: Hunk | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  const open = (): DiffFile => { const f: DiffFile = { hunks: [] }; files.push(f); hunk = null; return f; };
  for (const line of text.split('\n')) {
    if (hunk && (oldLeft > 0 || newLeft > 0)) {
      const h: Hunk = hunk;
      const c = line[0];
      if (c === '\\') continue;
      if (c === '+' && file) { h.lines.push(line); newLeft -= 1; continue; }
      if (c === '-' && file) { h.lines.push(line); oldLeft -= 1; continue; }
      if (c === ' ' || line === '') { h.lines.push(line); oldLeft -= 1; newLeft -= 1; continue; }
      oldLeft = 0; newLeft = 0;
    }
    if (/^diff --git (?:"?a\/(.+?)"?) (?:"?b\/(.+?)"?)$/.test(line)) { file = open(); continue; }
    if (line.startsWith('diff ')) { file = null; hunk = null; continue; }
    if (line.startsWith('--- ')) { if (!file || file.hunks.length) file = open(); continue; }
    if (line.startsWith('+++ ')) { if (!file) file = open(); continue; }
    if (file && !file.hunks.length && /^(new file mode|deleted file mode|rename from |rename to |Binary files )/.test(line)) { file.other = true; continue; }
    const at = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
    if (at) {
      if (!file) file = open();
      hunk = { lines: [] };
      oldLeft = at[2] === undefined ? 1 : Number(at[2]);
      newLeft = at[4] === undefined ? 1 : Number(at[4]);
      file.hunks.push(hunk);
    }
  }
  return files.some((f) => f.hunks.some((h) => h.lines.length) || f.other);
}

// ---- added for the server ---------------------------------------------------

/** The status column a post is stored with (schema.sql posts.status), from its blocks. */
export function storedStatus(post: Post): 'blocked' | 'review' | 'fyi' {
  const s = postStatus(post);
  return s === 'blocked' ? 'blocked' : s === 'update' ? 'fyi' : 'review';
}

/** Blocks that name a file on the agent's machine: the CLI uploads pictures and pages and reads a diff file in. */
export function fileBlocks(post: Post): string[] {
  return post.blocks.filter((b) => b.type === 'image' || b.type === 'images' || b.type === 'page' || (b.type === 'diff' && b.path !== undefined)).map((b) => b.type);
}

/** Each picture and page path a post's blocks name, in order, with the kind of file it must be. */
export type MediaPath = { path: string; kind: 'image' | 'page' };
export function mediaPaths(post: Post): MediaPath[] {
  return post.blocks.flatMap((b): MediaPath[] => {
    if (b.type === 'image') return [{ path: b.path, kind: 'image' as const }];
    if (b.type === 'images') return b.paths.map((p) => ({ path: p, kind: 'image' as const }));
    if (b.type === 'page') return [{ path: b.path, kind: 'page' as const }];
    return [];
  });
}

// Block shapes imported from today's store (packages/db import/legacy-blocks.ts).
// They are read back as stored; new posts never write them.
const ImportedMedia = z.object({ type: z.literal('media'), artifacts: z.array(z.string()), layout: z.enum(['row', 'pages']) });
const ImportedCheck = z.object({ type: z.literal('check'), what: z.string(), result: z.string(), at: z.string().optional() });
const ImportedLink = z.object({ type: z.literal('link'), url: z.string(), label: z.string().optional() });
const ImportedDiff = z.object({ type: z.literal('diff'), text: z.string() });
const ImportedChart = z.object({ type: z.literal('chart'), unit: z.string(), values: z.array(z.number()), labels: z.array(z.string()) });
const ImportedStats = z.object({ type: z.literal('stats'), items: z.array(z.tuple([z.string(), z.string()])) });
const ImportedProgress = z.object({ type: z.literal('progress'), done: z.number(), total: z.number(), label: z.string().optional() });
const ImportedBoard = z.object({ type: z.literal('board'), boardId: z.string(), cards: z.number() });
export const ImportedBlock = z.discriminatedUnion('type', [ImportedMedia, ImportedCheck, ImportedLink, ImportedDiff, ImportedChart, ImportedStats, ImportedProgress, ImportedBoard]).openapi('ImportedBlock');
export type ImportedBlock = z.output<typeof ImportedBlock>;

/** A block as the API returns it: the post format, or a block imported from today's store. */
export const StoredBlock = z.union([Block, ImportedBlock]).openapi('StoredBlock');
export type StoredBlock = z.output<typeof StoredBlock>;
