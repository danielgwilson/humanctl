// Convert server posts for the components in @humanctl/ui (lib/post-types).

import { hueOf } from '@humanctl/ui/ios/avatar-tile';
import type { ViewerItem } from '@humanctl/ui/blocks/media-viewer';
import type { AgentMark, Block, ChoicesBlock, FeedPost, Hue, PostAuthor, Settled } from '@humanctl/ui/lib/post-types';

import type { PostView, StoredBlock } from './api';
import { DAYS, MONTHS, clock, plural, when } from './time';
import { unreadOf } from './archive';

// Both claude and claude-code identify Claude Code. Keep unrecognized names except for the unknown placeholder.
const HARNESS: Record<string, string> = { 'claude-code': 'Claude Code', claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor' };

const HUES: readonly Hue[] = ['blue', 'indigo', 'purple', 'pink', 'orange', 'teal', 'brown'];
// Keep this palette order stable so existing hosts keep their assigned colors.
const MACHINE_HUES: readonly Hue[] = ['orange', 'purple', 'blue', 'indigo', 'pink', 'brown', 'teal'];
const fnv = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
const MACS = /macbook|mac-?mini|mac-?studio|imac|mac-?pro/i;

/** Remove local domain suffixes and shorten long host names by dropping the owner prefix. */
export function machineLabel(host: string): string {
  const h = host.toLowerCase().replace(/\.(local|lan|home|internal)$/, '');
  return h.length <= 14 ? h : h.replace(/^[a-z]+s-(?=.{6})/, '').replace(/macbook-?pro/, 'mbp').replace(/macbook-?air/, 'mba');
}

/** Use the machine name when available and its short host name otherwise. */
export const machineName = (names: ReadonlyMap<string, string>, host: string): string => names.get(host) ?? machineLabel(host);

/** A machine as the who line draws it: its alias or short host name, laptop or cloud, and its color. */
export function machineLook(host: string, m: { name: string | null; color: string | null } | null): { name: string; kind: 'laptop' | 'cloud'; hue: Hue } {
  const c = m?.color;
  return { name: m?.name || machineLabel(host), kind: MACS.test(host) ? 'laptop' : 'cloud', hue: c && (HUES as readonly string[]).includes(c) ? (c as Hue) : MACHINE_HUES[fnv(host.toLowerCase()) % MACHINE_HUES.length]! };
}

const machineHue = (p: PostView): Hue => {
  const c = p.machine?.color;
  return c && (HUES as readonly string[]).includes(c) ? (c as Hue) : MACHINE_HUES[fnv(p.host.toLowerCase()) % MACHINE_HUES.length]!;
};

/** Prefer the agent name, then the harness name, then the host. */
export function agentName(p: PostView): string {
  const h = p.origin.harness;
  return p.agent || (h ? HARNESS[h] : undefined) || (h && h !== 'unknown' ? h : p.host);
}

/** Identify GitHub by harness. Otherwise look for a known name in the harness or agent label. */
function markOf(p: PostView): AgentMark {
  const h = (p.origin.harness ?? '').toLowerCase();
  const n = (p.agent ?? '').toLowerCase();
  if (h === 'github') return 'github';
  for (const [re, k] of [[/claude/, 'claude'], [/codex/, 'codex'], [/cursor/, 'cursor'], [/claw/, 'openclaw']] as const) if (re.test(h) || re.test(n)) return k;
  return 'spark';
}

export function authorOf(p: PostView): PostAuthor {
  const agent = agentName(p);
  const github = p.origin.harness === 'github' || p.host === 'github';
  const project = p.origin.project && p.origin.project !== 'fleet' ? p.origin.project : null;
  const showMachine = !github && p.host !== 'hub';
  return {
    agent,
    // The machine label already identifies the host when it stands in for the agent.
    ...(agent === p.host ? { anonymous: true } : {}),
    mark: markOf(p),
    // Derive the color from machine, session (or checkout) and agent name.
    hue: github ? 'gray' : hueOf([p.host, p.origin.session || p.workspace, agent].join('/')),
    ...(project ? { project: { name: project, hue: hueOf(project) } } : {}),
    ...(showMachine ? { machine: { name: p.machine?.name || machineLabel(p.host), kind: MACS.test(p.host) ? 'laptop' : 'cloud', hue: machineHue(p) } } : {}),
  };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const seg = (s: string): string => encodeURIComponent(s);

/** Build the server URL for a file attached to a post. */
export const fileUrl = (p: PostView, path: string): string => `/api/files/${seg(p.host)}/${seg(p.workspace)}/${path.split('/').map(seg).join('/')}${p.hidden ? '?hidden=1' : ''}`;

/** A stored block as a registry block, or null when the page cannot draw it yet. */
function blockOf(p: PostView, b: StoredBlock): Block | null {
  switch (b.type) {
    case 'text': case 'chart': case 'check': case 'link': case 'progress': case 'choices': case 'review': case 'blocker': case 'question':
      return b as unknown as Block;
    case 'diff':
      return str(b.text) ? { type: 'diff', text: String(b.text) } : null;
    case 'stats': {
      const items = Array.isArray(b.items) ? b.items : [];
      return { type: 'stats', items: items.map((it: unknown) => (Array.isArray(it) ? { value: String(it[0]), label: String(it[1]) } : (it as { value: string; label: string }))) };
    }
    case 'image': {
      const path = String(b.path);
      const caption = str(b.caption);
      return { type: 'image', path, url: fileUrl(p, path), ...(caption ? { caption, alt: caption } : {}) };
    }
    case 'images': {
      const paths = Array.isArray(b.paths) ? b.paths.map(String) : [];
      // Reserve space before the pictures load using the sizes in PostView.media.
      // Use an aspect ratio of 1.6 when the size is unknown.
      const aspects = paths.map((x) => { const m = p.media.find((a) => a.id === x); return m?.w && m.h ? m.w / m.h : 1.6; });
      return { type: 'images', paths, urls: paths.map((x) => fileUrl(p, x)), aspects, ...(b.layout === 'pages' ? { layout: 'pages' as const } : {}) };
    }
    case 'page': {
      const title = str(b.title);
      return { type: 'page', path: String(b.path), url: fileUrl(p, String(b.path)), ...(title ? { title } : {}) };
    }
    case 'board': // An imported board has its own row.
      return { type: 'page', path: `${String(b.boardId)}.board`, url: `/taste/${seg(String(b.boardId))}`, title: `Open board · ${plural(Number(b.cards) || 0, 'card')}`, board: true };
    case 'media': // blocksOf expands imported media into pictures and page rows.
      return null;
    default:
      return null;
  }
}

/** Group imported pictures into one image block or set, followed by a row for each page. */
function mediaBlocks(p: PostView, b: StoredBlock): Block[] {
  const ids = Array.isArray(b.artifacts) ? b.artifacts.map(String) : [];
  const info = (id: string) => p.media.find((m) => m.id === id);
  const pics = ids.filter((id) => info(id)?.type === 'image');
  const out: Block[] = [];
  const aspects = pics.map((id) => { const m = info(id); return m?.w && m.h ? m.w / m.h : 1.6; });
  if (pics.length === 1) out.push({ type: 'image', path: pics[0]!, url: fileUrl(p, pics[0]!) });
  else if (pics.length > 1) out.push({ type: 'images', paths: pics, urls: pics.map((x) => fileUrl(p, x)), aspects, ...(b.layout === 'pages' ? { layout: 'pages' as const } : {}) });
  for (const id of ids.filter((x) => !pics.includes(x))) {
    const t = info(id)?.title?.replace(/\.(md|html?)$/i, '');
    out.push({ type: 'page', path: id, url: fileUrl(p, id), ...(t && !/^(index|media|image|page)$/i.test(t) ? { title: t } : { title: p.title ?? id }) });
  }
  return out;
}

/**
 * Legacy notes store one message. Use the first sentence as the title if it is 12 to 90 characters,
 * otherwise use the first line. Trim lines over 90 characters to about 70 at a word boundary.
 * Keep the rest as body text.
 */
export function noteWords(message: string): { title: string; text: string } {
  const m = message.trim();
  const first = m.split('\n')[0] ?? '';
  const sent = /^(.{12,90}?[.!?])(\s|$)/.exec(first);
  const cut = sent?.[1] ?? (first.length > 90 ? first.slice(0, 70).replace(/[ ,;:]+[^ ]*$/, '') : first);
  return { title: cut || 'Post', text: m.slice(cut.length).trim() };
}

/**
 * Show the remaining text of a note, the prompt of an ask or the summary of a post.
 * An open post also shows its body.
 */
function wordsOf(p: PostView, variant: 'row' | 'open'): { title: string; text: string } {
  if (p.kind === 'note') return noteWords(p.body ?? p.summary ?? '');
  if (p.kind === 'ask') return { title: p.title ?? '', text: p.summary ?? '' };
  return { title: p.title ?? '', text: variant === 'open' ? [p.summary, p.body].filter(Boolean).join('\n\n') : p.summary ?? '' };
}

export const choicesOf = (p: PostView): ChoicesBlock | undefined => p.blocks.find((b): b is StoredBlock & ChoicesBlock => b.type === 'choices');
/**
 * On an open ask, send the reply field with the answer. On a review or blocked post it becomes
 * a thread reply, and Seen acknowledges the post.
 */
export const answerable = (p: PostView): boolean => isAsk(p) && !p.answer && !p.closed && p.needsYou;

// Replace answer controls with the outcome once the post is settled.
function settledOf(p: PostView): Settled | undefined {
  const a = p.answer;
  const options = choicesOf(p)?.options ?? [];
  if (a) {
    const label = a.choiceId ? options.find((o) => o.id === a.choiceId)?.label ?? a.choiceId : null;
    return { text: label ? `You chose ${label}` : 'You replied', ...(a.note ? { note: a.note } : {}), checked: true };
  }
  if (p.closed) {
    const took = p.closed.proceededWith ? options.find((o) => o.id === p.closed?.proceededWith)?.label ?? p.closed.proceededWith : null;
    return { text: `${p.closed.status.charAt(0).toUpperCase()}${p.closed.status.slice(1)}${took ? `, the agent took ${took}` : ''}`, checked: false };
  }
  // Only show a later post from the same session as the resolution when the server supplies supersededAt.
  if (p.supersededAt) return { text: 'Settled by a later post', checked: false };
  return undefined;
}

/**
 * Show the summary in the feed and add the body on the open post. Skip review or blocker blocks
 * that repeat the title. The CLI assigns the text roles in post-flags.ts.
 */
function drawn(p: PostView, b: StoredBlock, variant: 'row' | 'open'): boolean {
  if (b.type === 'text' && 'role' in b && b.role === 'body') return variant === 'open';
  if ((b.type === 'review' || b.type === 'blocker') && 'text' in b && String(b.text).trim() === (p.title ?? '').trim()) return false;
  return true;
}

/** What answering an ask unblocks: its choices block's (ask create --unblocks), else an imported ask's details. */
export function unblocksOf(p: PostView): string {
  const v: unknown = p.blocks.find((b) => b.type === 'choices')?.['unblocks'];
  return (typeof v === 'string' || typeof v === 'number' ? String(v) : '') || p.details?.unblocks || '';
}

/**
 * Once an ask stops accepting answers, insert the Unblocks fact before its outcome in both the
 * feed and the open post. Imported asks follow the same rule.
 */
function withUnblocks(p: PostView, blocks: StoredBlock[]): StoredBlock[] {
  const at = blocks.findIndex((b) => b.type === 'choices' || b.type === 'question');
  const u = at >= 0 && !answerable(p) ? unblocksOf(p) : '';
  return u ? [...blocks.slice(0, at), { type: 'check', what: 'Unblocks', result: u }, ...blocks.slice(at)] : blocks;
}

// For PostCard only. Leave search, copy and the actual controls on the original blocks.
// Imports put the prompt in the lead and use the title as the button group label.
// The CLI defaults the summary to the prompt. Other clients can supply a separate source line.
export function withChoicePrompt(post: FeedPost, variant: 'row' | 'open'): FeedPost {
  const { title, blocks } = post;
  const choice = blocks.find((b) => b.type === 'choices');
  if (!choice?.question) return post;
  const words = (s: string) => s.trim().replace(/\s+/g, ' ');
  const prompt = words(choice.question);
  const firstText = blocks.find((b) => b.type === 'text');
  if (words(title) === prompt) {
    // Remove a repeated title without promoting a later paragraph into the row.
    if (!firstText || words(firstText.text) !== prompt) return post;
    return { ...post, blocks: blocks.filter((b) => b.type !== 'text' || (variant === 'open' && b !== firstText)) };
  }
  // PostCard draws just the first text block in the feed. An open post may join summary and body.
  const shown = blocks.some((b) => {
    if (b.type === 'text' && (variant === 'open' || b === firstText)) {
      return words(b.text) === prompt || b.text.split(/\n{2,}/).some((p) => words(p) === prompt);
    }
    return (b.type === 'question' || b.type === 'review' || b.type === 'blocker') && words(b.text) === prompt;
  });
  if (shown) return post;
  const at = blocks.indexOf(choice);
  return { ...post, blocks: [...blocks.slice(0, at), { type: 'question', text: choice.question }, ...blocks.slice(at)] };
}

/** Build a feed row or open post using the text appropriate to that view. */
export function feedPostOf(p: PostView, now: Date = new Date(), variant: 'row' | 'open' = 'row'): FeedPost {
  const { title, text } = wordsOf(p, variant);
  const lead: Block[] = text ? [{ type: 'text', text }] : [];
  const blocks = [...lead, ...withUnblocks(p, p.blocks.filter((b) => drawn(p, b, variant))).flatMap((b) => (b.type === 'media' ? mediaBlocks(p, b) : [blockOf(p, b)]).filter((x): x is Block => x !== null))];
  const settled = settledOf(p);
  // A snoozed post stays folded and excluded from Needs you until it wakes.
  const asleep = Boolean(p.snoozedUntil && Date.parse(p.snoozedUntil) > now.getTime());
  // Show "Back from snooze" for 12 hours after waking.
  const awake = Boolean(p.snoozedUntil && !asleep && now.getTime() - Date.parse(p.snoozedUntil) < WOKE_SHOWN_MS);
  return {
    id: p.key,
    ...(p.questionVersion ? { questionVersion: p.questionVersion } : {}),
    title,
    blocks,
    author: authorOf(p),
    time: { label: when(p.createdAt, now), iso: p.createdAt },
    needsYou: p.needsYou && !p.answer && !asleep,
    // Show a dot for unread posts and posts needing attention, except while snoozed.
    unread: unreadOf(p) && !asleep,
    ...(p.pinnedAt ? { pinned: true } : {}),
    ...(p.savedAt ? { saved: true } : {}),
    ...(asleep ? { snoozedUntil: untilWords(p.snoozedUntil!, now) } : {}),
    ...(awake ? { woke: true } : {}),
    replies: p.replies.length,
    reactions: p.reactions ?? [],
    ...(settled ? { settled } : {}),
    ...(p.hidden ? { hidden: true } : {}),
  };
}

/** A wake time as the folded line says it: a clock today, "tomorrow 9:00 AM", "Mon 9:00 AM", a date (untilLabel). */
function untilWords(ts: string, now: Date): string {
  const d = new Date(ts);
  const n = Math.floor((d.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (n <= 0) return clock(d);
  if (n === 1) return `tomorrow ${clock(d)}`;
  if (n < 7) return `${DAYS[d.getDay()]!.slice(0, 3)} ${clock(d)}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${clock(d)}`;
}

/** How long to display the tag after a snooze ends. */
export const WOKE_SHOWN_MS = 12 * 3600 * 1000;

const frontAt = (p: PostView, now: number): string => (p.snoozedUntil && Date.parse(p.snoozedUntil) <= now && p.snoozedUntil > p.createdAt ? p.snoozedUntil : p.createdAt);

/**
 * Show pinned posts first, newest pin first. Sort the rest by recency. As in Gmail and Apple Mail,
 * a post returning from snooze counts from its wake time.
 */
export function feedOrder(list: PostView[], now = Date.now()): PostView[] {
  return [...list].sort((a, b) => {
    if (a.pinnedAt || b.pinnedAt) {
      if (!a.pinnedAt) return 1;
      if (!b.pinnedAt) return -1;
      return b.pinnedAt.localeCompare(a.pinnedAt);
    }
    return frontAt(b, now).localeCompare(frontAt(a, now));
  });
}

// Infer the Mac model or cloud provider from the host name for Details.
const MAC_MODELS: Array<[RegExp, string]> = [[/macbook-?pro/, 'MacBook Pro'], [/macbook-?air/, 'MacBook Air'], [/macbook/, 'MacBook'], [/mac-?mini/, 'Mac mini'], [/mac-?studio/, 'Mac Studio'], [/imac/, 'iMac'], [/mac-?pro/, 'Mac Pro']];
const CLOUDS: Array<[RegExp, string]> = [[/^az|azure/, 'Azure VM'], [/ec2|^aws/, 'AWS VM'], [/gcp|gce/, 'Google Cloud VM'], [/codespace/, 'Codespace']];
const kindOf = (host: string): string => MAC_MODELS.find(([re]) => re.test(host.toLowerCase()))?.[1] ?? CLOUDS.find(([re]) => re.test(host.toLowerCase()))?.[1] ?? '';

/** Show ask details first, followed by machine, model, repository, session, folder and harness. */
export function detailsOf(p: PostView): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const d = p.details;
  // Read ask fields from the choices block (--unblocks, --why-now, --if-ignored, --reason) or imported
  // details. Unblocks uses the same rule as the fact row. Other fields prefer imported values.
  // Each field stands alone, so why can appear without a recommended choice.
  const ask = p.blocks.find((b) => b.type === 'choices');
  const field = (k: 'whyNow' | 'ifIgnored' | 'why'): string => {
    const v: unknown = ask?.[k];
    return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  };
  const unblocks = unblocksOf(p);
  if (unblocks) rows.push(['Unblocks', unblocks]);
  const whyNow = d?.whyNow || field('whyNow');
  if (whyNow) rows.push(['Why now', whyNow]);
  const ifIgnored = d?.ifIgnored || field('ifIgnored');
  if (ifIgnored) rows.push(['If ignored', ifIgnored]);
  const reason = d?.reason || field('why');
  if (reason) rows.push(['Why the default', reason]);
  const o = p.origin;
  if (p.host && p.host !== 'hub' && p.host !== 'github' && o.harness !== 'github') {
    rows.push(['Machine', p.machine?.name ? `${p.machine.name} (${p.host})` : p.host]);
    const kind = kindOf(p.host);
    if (kind) rows.push(['Kind', kind]);
  }
  const repo = o.repo ?? null;
  const cwd = o.cwd ?? '';
  if (o.project && repo && o.project !== repo && repo !== 'fleet' && !cwd.endsWith(`/${repo}`)) rows.push(['Repository', repo]);
  if (o.session) rows.push(['Session', o.session]);
  if (cwd) rows.push(['Folder', cwd.replace(/^\/(Users|home)\/[^/]+/, '~')]);
  if (o.harness && o.harness !== 'unknown' && o.harness !== 'github') rows.push(['Agent', HARNESS[o.harness] ?? o.harness]);
  return rows;
}

/** Recognize imported asks and posts with a choices or question block. */
export const isAsk = (p: PostView): boolean => p.kind === 'ask' || p.blocks.some((b) => b.type === 'choices' || b.type === 'question');

/** Seen acknowledges posts that need attention and have no question to answer. */
export const seeable = (p: PostView): boolean => !isAsk(p) && p.needsYou && !p.answer;

/** Use Ask or Post in the title bar. The post itself shows whether it needs attention. */
export const barTitle = (p: PostView): string => (isAsk(p) ? 'Ask' : 'Post');

/**
 * Use the attachment title or filename without its extension. For generic names such as index,
 * media, image and page, use the post title.
 */
export function pictureName(p: PostView, fp: FeedPost, path: string): string {
  const raw = p.media.find((m) => m.id === path)?.title ?? path.slice(path.lastIndexOf('/') + 1);
  const bare = raw.replace(/[.](html?|md|png|jpe?g|gif|webp)$/i, '');
  return !bare || /^(index|media|image|page)$/i.test(bare) ? fp.title : bare;
}

/** The viewer's pictures for a tap on `url`: its whole set when it is in one, else that picture alone. */
export function picturesAt(p: PostView, fp: FeedPost, url: string): { items: ViewerItem[]; index: number } | null {
  for (const b of fp.blocks) {
    if (b.type === 'image' && b.url === url) return { items: [{ kind: 'image', url, title: pictureName(p, fp, b.path) }], index: 0 };
    if (b.type === 'images' && b.urls.includes(url)) {
      return { items: b.urls.map((u, i) => ({ kind: 'image' as const, url: u, title: pictureName(p, fp, b.paths[i] ?? u) })), index: b.urls.indexOf(url) };
    }
  }
  return null;
}
