// humanctl posts update <id> [today's flags]: only the fields given change, as today's server folded an update
// (lib/hub-store.ts postFromPayload: a field the update does not carry keeps what it had). The CLI reads
// the post, changes the blocks of the fields named in place, and puts the whole document again; every other block
// keeps its content and its place. The summary is the text block with role summary (or the review or blocker
// block's text, when it rides there), the body the one with role body, or on a post written as JSON the first text
// block with no role. --attach or --artifact replace the
// pictures and pages, as today. A picture or page the post keeps stays the same artifact, named by its id as stored
// (one imported from today's store has no file extension), and nothing is uploaded again.
//
// A post imported from today's store holds today's fields (summary and body columns, imported blocks); it is first
// laid out as post-flags.ts lays out a new post, then changed the same way.

import { CLI_NAME, extOf, MEDIA_TYPES, pageTitle, validatePost, type PostView } from '@humanctl/api';

import { documentOf, FIELD_ORDER, fieldBlocks, headBlocks, type Fields, type MediaRef } from './post-flags.ts';

type B = Record<string, unknown> & { type: string };

/** Today's fields of a post imported from today's store, or why posts update cannot lay it out. */
export function importedFields(v: PostView): { fields: Fields } | { problem: string } {
  const again = `send it again with ${CLI_NAME} post <file> --id ${v.id}`;
  const fields: Fields = { title: v.title ?? v.id };
  if (v.summary) fields.summary = v.summary;
  if (v.body) fields.body = v.body;
  if (v.status === 'review' || v.status === 'blocked' || v.status === 'done') fields.status = v.status;
  const typeOf = new Map(v.media.map((m) => [m.id, m]));
  const media: MediaRef[] = [];
  for (const b of v.blocks) {
    switch (b.type) {
      case 'check': fields.check = { what: b.what, result: b.result }; break;
      case 'link': fields.link = { url: b.url, ...(b.label ? { label: b.label } : {}) }; break;
      case 'diff': if (b.text !== undefined) fields.diff = b.text; break;
      case 'progress': fields.progress = { done: b.done, total: b.total, ...(b.label ? { label: b.label } : {}) }; break;
      case 'chart': fields.chart = { unit: b.unit, values: b.values, labels: b.labels ?? [] }; break;
      case 'stats': fields.stats = b.items.map((i) => (Array.isArray(i) ? [String(i[0]), String(i[1])] : [i.value, i.label])) as [string, string][]; break;
      case 'media':
        // Artifact ids with no extension, kept as they are; a page row keeps its name.
        for (const id of b.artifacts) {
          const m = typeOf.get(id);
          const image = m?.type === 'image';
          media.push({ kind: image ? 'image' : 'page', artifact: id, type: m?.type ?? 'html', title: !image && m?.title ? pageTitle(m.title, fields.title) || null : null });
        }
        if (b.layout === 'pages') fields.shots = 'pages';
        break;
      case 'board': fields.board = { boardId: b.boardId, cards: b.cards }; break;
      default: return { problem: `${v.id} holds a ${b.type} block, which today's flags cannot hold; ${again}` };
    }
  }
  if (media.length) fields.media = media;
  return { fields };
}

/** Whether the post holds today's fields (imported) rather than blocks this server takes. */
export function isImported(v: PostView): boolean {
  return Boolean(v.summary || v.body) || !validatePost({ title: 'x', blocks: v.blocks }, { titleOnly: true }).ok;
}

/** A post that asks a question: a choices or question block. --status done closes it (posts close), as a done post cannot hold one. */
export function asksQuestion(v: PostView): boolean {
  return v.blocks.some((b) => b.type === 'choices' || b.type === 'question');
}

const RANK: Record<string, number> = { review: 1, blocker: 1, image: 3, images: 3, page: 3, check: 4, link: 5, diff: 6, chart: 7, stats: 8, progress: 9 };
const rankOf = (b: B): number => (b.type === 'text' ? (b.role === 'summary' ? 0 : 2) : RANK[b.type] ?? 10);
const FIELD_TYPE: Record<(typeof FIELD_ORDER)[number], string> = { media: 'media', check: 'check', link: 'link', diff: 'diff', chart: 'chart', stats: 'stats', progress: 'progress' };
const isMedia = (b: B): boolean => b.type === 'image' || b.type === 'images' || b.type === 'page';

export interface Merged { doc: { title: string; blocks: B[] }; flagOf: string[]; kept: Set<string>; status?: 'done' }

/** The post with the named fields changed and nothing else, or why posts update cannot. */
export function mergeUpdate(v: PostView, next: Partial<Fields>, given: Set<keyof Fields>): Merged | { problem: string } {
  const again = `send it again with ${CLI_NAME} post <file> --id ${v.id}`;
  if (v.kind !== 'post') return { problem: `${v.id} is ${v.kind === 'ask' ? 'an ask' : 'a note'}; posts update takes a post` };
  const oldTitle = v.title ?? v.id;
  let blocks: B[];
  if (isImported(v)) {
    const got = importedFields(v);
    if ('problem' in got) return got;
    blocks = documentOf(got.fields).doc.blocks as B[];
  } else {
    blocks = v.blocks.map((b) => ({ ...b }) as B);
  }
  const flags = new WeakMap<B, string>();
  // Every picture and page the post names now is an artifact on the server, kept by its id.
  const kept = new Set(blocks.flatMap((b) => (b.type === 'images' ? (b.paths as string[]) : isMedia(b) ? [String(b.path)] : [])));
  for (const m of next.media ?? []) if (m.artifact !== undefined) kept.add(m.artifact);

  const at = (rank: number): number => { const i = blocks.findIndex((b) => rankOf(b) > rank); return i < 0 ? blocks.length : i; };
  const put = (i: number, add: B[], flagOf: string[]): void => { add.forEach((b, k) => flags.set(b, flagOf[k]!)); blocks.splice(i, 0, ...add); };
  const drop = (idx: number[]): number => { const sorted = [...idx].sort((a, b) => b - a); for (const i of sorted) blocks.splice(i, 1); return idx.length ? Math.min(...idx) : -1; };

  const waits = blocks.flatMap((b, i) => (b.type === 'review' || b.type === 'blocker' ? [i] : []));
  const sumIdx = blocks.findIndex((b) => b.type === 'text' && b.role === 'summary');
  const waitText = waits.length === 1 ? String(blocks[waits[0]!]!.text) : undefined;
  const folded = sumIdx < 0 && waitText !== undefined && waitText !== oldTitle ? waitText : undefined;
  const curSummary = sumIdx >= 0 ? String(blocks[sumIdx]!.text) : folded;
  const curStatus: Fields['status'] = waits.length ? (blocks[waits[0]!]!.type === 'review' ? 'review' : 'blocked') : v.status === 'done' ? 'done' : 'fyi';
  const title = given.has('title') && next.title ? next.title : oldTitle;
  const status = given.has('status') ? next.status : curStatus;

  // The summary and the review or blocker block, laid out again when the summary or the status changes, or when the
  // title changes and the block shows the title.
  if (given.has('summary') || given.has('status') || (title !== oldTitle && waitText === oldTitle)) {
    if (waits.length > 1) return { problem: `${v.id} has ${waits.length} review or blocker blocks; ${again}` };
    const summary = given.has('summary') ? next.summary : curSummary;
    const was = drop([...(sumIdx >= 0 ? [sumIdx] : []), ...waits]);
    const head = headBlocks(title, summary, status);
    put(was >= 0 ? was : 0, head.blocks as B[], head.flagOf);
  }
  if (given.has('body')) {
    const marked = blocks.findIndex((b) => b.type === 'text' && b.role === 'body');
    const i = marked >= 0 ? marked : blocks.findIndex((b) => b.type === 'text' && b.role === undefined);
    const text = next.body ?? '';
    if (i >= 0 && text.trim()) blocks[i] = { ...blocks[i]!, text, role: 'body' };
    else if (i >= 0) blocks.splice(i, 1);
    else if (text.trim()) put(at(2), [{ type: 'text', text, role: 'body' }], ['--body']);
  }
  for (const field of FIELD_ORDER) {
    if (field === 'media') {
      if (given.has('media')) {
        const was = drop(blocks.flatMap((b, i) => (isMedia(b) ? [i] : [])));
        const shots = given.has('shots') ? next.shots : (blocks.find((b) => b.type === 'images')?.layout as Fields['shots'] | undefined);
        const built = fieldBlocks({ ...next, ...(shots ? { shots } : {}) }, 'media', title);
        put(was >= 0 ? was : at(3), built.blocks as B[], built.flagOf);
      } else if (given.has('shots')) {
        for (const b of blocks) if (b.type === 'images') b.layout = next.shots;
      }
      continue;
    }
    if (!given.has(field)) continue;
    const type = FIELD_TYPE[field];
    const idx = blocks.flatMap((b, i) => (b.type === type ? [i] : []));
    if (idx.length > 1) return { problem: `${v.id} has ${idx.length} ${type} blocks, and --${field === 'stats' ? 'stat' : field} would not know which to change; ${again}` };
    const built = fieldBlocks(next, field, title);
    const was = drop(idx);
    put(was >= 0 ? was : at(RANK[type]!), built.blocks as B[], built.flagOf);
  }
  return {
    doc: { title, blocks }, flagOf: blocks.map((b) => flags.get(b) ?? `blocks (${b.type})`), kept,
    ...(status === 'done' ? { status: 'done' as const } : {}),
  };
}

/** The --artifact refs whose kind the server must say: an id with no extension. */
export const unknownKinds = (media: MediaRef[] | undefined): MediaRef[] => (media ?? []).filter((m) => m.artifact !== undefined && !MEDIA_TYPES[extOf(m.artifact)] && !m.type);
