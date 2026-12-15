// Translate shell flags into the same ordered blocks as a JSON post.
// Text blocks keep their summary and body roles for feed rows and edits.
// A blocker or review block holds its own summary. Check all flags, paths
// and size limits before posting, and keep related pictures together.

import { agentFetch } from './transport.ts';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { CLI_NAME, CLIENT_HEADER, clientHeader, extOf, MEDIA_TYPES, pageTitle } from '@humanctl/api';

import { checkFlagValues, looksLikeLongOption, UsageError } from './args.ts';
import type { CliConfig } from './config.ts';
import type { Io } from './io.ts';
import { attached, settleAttached } from './attach.ts';

/** Today's POST_FLAGS (--server and --json are taken by run.ts), and this CLI's --workspace and --dry-run. */
export const TODAYS_FLAGS = [
  'id', 'title', 'summary', 'body', 'status', 'attach', 'artifact', 'shots', 'check', 'link', 'progress', 'chart', 'stat', 'diff',
  'hidden', 'shown', 'agent', 'repo', 'project', 'session', 'server', 'no-server', 'require-server', 'json', 'workspace', 'dry-run',
  // Keep the post and report each attachment that could not be included.
  'skip-missing',
] as const;
/** posts update also reads --close (the explicit form of --status done). */
const UPDATE_ONLY = ['close'] as const;

/** Today's renamed flags on post and posts update (RENAMED_FLAGS in lib/cli-names.ts). */
const RENAMED: Record<string, string> = { hub: '--server', 'no-hub': '--no-server', 'require-hub': '--require-server', deck: '--board', level: '--status', image: '--attach' };

/** The flags that only today's form reads; a post file carries these as blocks. */
export const TODAYS_ONLY = ['title', 'summary', 'body', 'artifact', 'check', 'link', 'progress', 'chart', 'stat', 'diff', 'hidden', 'shown', 'repo', 'no-server', 'require-server'];

const S = { type: 'string' } as const;
const M = { type: 'string', multiple: true } as const;
const B = { type: 'boolean' } as const;
const OPTIONS = {
  id: S, title: S, summary: S, body: S, status: S, attach: M, artifact: M, shots: S, check: M, link: M, progress: S, chart: S, stat: M, diff: M,
  hidden: B, shown: B, agent: S, repo: S, project: S, session: S, 'no-server': B, 'require-server': B, workspace: S, 'dry-run': B,
  'skip-missing': B, close: B,
};

export interface TodaysFlags {
  id?: string; title?: string; summary?: string; body?: string; status?: string; attach?: string[]; artifact?: string[]; shots?: string;
  check?: string[]; link?: string[]; progress?: string; chart?: string; stat?: string[]; diff?: string[];
  hidden?: boolean; shown?: boolean; agent?: string; repo?: string; project?: string; session?: string;
  'no-server'?: boolean; 'require-server'?: boolean; workspace?: string; 'dry-run'?: boolean; 'skip-missing'?: boolean; close?: boolean;
}

/** Parses today's flags as today does: last one wins, and an unknown or renamed flag stops with today's line. */
export function parseTodays(argv: string[], cmd: 'post' | 'posts update'): { f: TodaysFlags; positionals: string[] } {
  // Non-strict parseArgs consumes even --dry-run as text.
  checkFlagValues(argv, OPTIONS, looksLikeLongOption);
  const r = parseArgs({ args: argv, options: OPTIONS, strict: false, allowPositionals: true });
  const keys = Object.keys(r.values);
  const renamed = keys.find((k) => RENAMED[k]);
  if (renamed) throw new UsageError(`--${renamed} is now ${RENAMED[renamed]}.`);
  const known: readonly string[] = cmd === 'post' ? TODAYS_FLAGS : [...TODAYS_FLAGS.filter((k) => k !== 'id'), ...UPDATE_ONLY];
  const bad = keys.filter((k) => !known.includes(k));
  if (bad.length) throw new UsageError(`${cmd}: ${bad.map((k) => `--${k}`).join(', ')} ${bad.length === 1 ? 'is not a flag' : 'are not flags'} it reads; nothing was sent. Its flags: ${known.map((k) => `--${k}`).join(' ')}.`);
  for (const [k, v] of Object.entries(r.values)) {
    const want = OPTIONS[k as keyof typeof OPTIONS].type;
    const vals = Array.isArray(v) ? v : [v];
    if (want === 'string' && vals.some((x) => typeof x !== 'string')) throw new UsageError(`--${k} takes a value`);
    if (want === 'boolean' && vals.some((x) => typeof x !== 'boolean')) throw new UsageError(`--${k} takes no value`);
  }
  return { f: r.values as TodaysFlags, positionals: r.positionals };
}

/** A picture or page on the post: a file on this machine, or an artifact already on the server. */
export interface MediaRef { kind: 'image' | 'page'; local?: string; artifact?: string; type?: string | null; title?: string | null }

/** Today's post fields (lib/hub-store.ts postFromPayload): what a post holds, field by field. */
export interface Fields {
  title: string; summary?: string; body?: string; status?: 'fyi' | 'review' | 'blocked' | 'done';
  check?: { what: string; result: string }; progress?: { done: number; total: number; label?: string };
  link?: { url: string; label?: string }; chart?: { unit: string; values: number[]; labels: string[] };
  stats?: [string, string][]; diff?: string; media?: MediaRef[]; shots?: 'row' | 'pages';
  /** A board's feed card: the board it opens (today's board field). No flag sets it; posts update keeps it. */
  board?: { boardId: string; cards: number };
}

const STATUSES = ['fyi', 'review', 'blocked', 'done'] as const;
const SUMMARY_MAX = 1000;
const BODY_MAX = 4000;
const MEDIA_MAX = 8;
const REVIEW_MAX = 500;

function splitPair(raw: string, sep: string): [string, string | undefined] {
  const i = raw.indexOf(sep);
  return i < 0 ? [raw, undefined] : [raw.slice(0, i), raw.slice(i + 1)];
}

/** Today's chartFlag: "unit|v1,v2,...|label1,label2,..." or the same fields as JSON. */
export function chartFlag(raw: string): Fields['chart'] | null {
  if (raw.trim().startsWith('{')) {
    try {
      const j = JSON.parse(raw) as { unit?: unknown; values?: unknown; labels?: unknown };
      if (!Array.isArray(j.values)) return null;
      return { unit: String(j.unit ?? ''), values: j.values.map(Number), labels: Array.isArray(j.labels) ? j.labels.map(String) : [] };
    } catch { return null; }
  }
  const [unit = '', values = '', labels = ''] = raw.split('|');
  const nums = values.split(',').map((x) => Number(x.trim()));
  // Drops can go below zero. Accept any finite number.
  if (nums.length < 2 || !nums.every((n) => Number.isFinite(n))) return null;
  return { unit: unit.trim(), values: nums, labels: labels ? labels.split(',').map((x) => x.trim()) : [] };
}

const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Today's flags as post fields, with today's checks; `given` names the fields the flags set, for an update. Throws a
 * UsageError with today's lines. An attachment that cannot be read or is not a picture or a page stops the post, and
 * a picture at a web address is fetched; --skip-missing leaves such a file out with a line, as today did (attach.ts).
 */
export async function fieldsFromFlags(f: TodaysFlags, title: string, io: Io): Promise<{ fields: Partial<Fields>; given: Set<keyof Fields> }> {
  const out: Partial<Fields> = {};
  const given = new Set<keyof Fields>();
  const set = <K extends keyof Fields>(k: K, v: Fields[K]): void => { out[k] = v; given.add(k); };
  if (title) set('title', title);
  if (f.summary !== undefined) set('summary', f.summary);
  if (f.body !== undefined) set('body', f.body);
  if (f.status !== undefined) {
    const s = f.status.toLowerCase();
    if (!(STATUSES as readonly string[]).includes(s)) throw new UsageError(`--status is one of ${STATUSES.join(', ')}. review and blocked ask for the human; done and fyi do not.`);
    set('status', s as Fields['status']);
  }
  const problems: string[] = [];
  if ((f.summary?.length ?? 0) > SUMMARY_MAX) problems.push(`--summary is ${f.summary!.length} characters and the server keeps ${SUMMARY_MAX}. Keep the summary to a sentence or two and put the rest in --body (up to ${BODY_MAX} characters; a blank line starts a new paragraph).`);
  if ((f.body?.length ?? 0) > BODY_MAX) problems.push(`--body is ${f.body!.length} characters and the server keeps ${BODY_MAX}. Shorten it, or attach the long version as an .html file with --attach.`);
  const mediaGiven = (f.attach?.length ?? 0) + (f.artifact?.length ?? 0);
  if (mediaGiven > MEDIA_MAX) problems.push(`${mediaGiven} attachments were given and a post holds ${MEDIA_MAX}. Send the ${MEDIA_MAX} that matter, or put the full set in one .html page.`);
  for (const name of ['link', 'check'] as const) {
    const n = f[name]?.length ?? 0;
    if (n > 1) problems.push(`--${name} was given ${n} times and a post holds one ${name}. Keep the one the human needs and put the others in --body.`);
  }
  if (problems.length) throw new UsageError(`${problems.join('\n  ')}\n  nothing was sent.`);
  if (f.shots !== undefined) {
    if (f.shots !== 'row' && f.shots !== 'pages') throw new UsageError('--shots takes row (every image whole, side by side, the default) or pages (one image per page, each cut to one shape from its top).');
    set('shots', f.shots);
  }
  const check = f.check?.[0];
  if (check !== undefined) { const [what, result] = splitPair(check, '|'); set('check', { what, result: result || 'passed' }); }
  if (f.progress !== undefined) {
    const m = /^(\d+)\/(\d+)(?::(.*))?$/.exec(f.progress);
    if (!m) throw new UsageError('--progress takes done/total[:label], e.g. 4/6:page done');
    const done = Number(m[1]); const total = Number(m[2]);
    if (!Number.isSafeInteger(done) || !Number.isSafeInteger(total) || total < 1) throw new UsageError(`--progress ${f.progress.split(':')[0]}: total must be a whole number of 1 or more.\n  nothing was sent.`);
    if (done > total) throw new UsageError(`--progress ${done}/${total}: done is more than total.\n  nothing was sent.`);
    set('progress', { done, total, ...(m[3] ? { label: m[3] } : {}) });
  }
  const link = f.link?.[0];
  if (link !== undefined) { const [url, label] = splitPair(link, '|'); set('link', { url, ...(label ? { label } : {}) }); }
  if (f.chart !== undefined) {
    const c = chartFlag(f.chart);
    if (!c) throw new UsageError('--chart takes "unit|v1,v2,...|label1,label2,..." with 2 or more plain numbers, under zero too, e.g. "plays per day|980,1210,1475|Mon,Tue,Wed" or "change|3,-2,5|Mon,Tue,Wed"');
    set('chart', c);
  }
  if (f.stat?.length) set('stats', f.stat.map((v) => { const [figure, label] = splitPair(v, '|'); return [figure, label ?? ''] as [string, string]; }));
  if (f.diff?.length) {
    const src = f.diff[f.diff.length - 1]!;
    if (f.diff.length > 1) throw new UsageError(`--diff was given ${f.diff.length} times and a post holds one diff. Join them into one (git diff -- a b), or send the one that matters.\n  nothing was sent.`);
    let text: string;
    try { text = src === '-' ? await io.readStdin() : fs.readFileSync(path.resolve(io.cwd, src), 'utf8'); } catch { throw new UsageError(`--diff cannot read ${src}.\n  nothing was sent.`); }
    if (!text.trim()) throw new UsageError('--diff got no text. Give it a file that holds a unified diff, or - to read one from stdin (git diff | humanctl post "..." --diff -).\n  nothing was sent.');
    set('diff', text);
  }
  if (f.attach !== undefined || f.artifact !== undefined) {
    // Today's order: the --artifact ids first, then the --attach files.
    const media: MediaRef[] = [];
    for (const id of f.artifact ?? []) {
      if (!SAFE.test(id)) continue;
      // With no extension (today's ids), whether it is a picture or a page is asked of the server when sent.
      const t = MEDIA_TYPES[extOf(id)];
      media.push({ kind: t === 'image' ? 'image' : 'page', artifact: id, type: t ?? null });
    }
    for (const a of settleAttached(await attached(f.attach ?? [], io), Boolean(f['skip-missing']), io)) media.push({ kind: a.kind, local: a.file });
    set('media', media);
  }
  return { fields: out, given };
}

/**
 * What today's server cut or left out without a word (lib/hub-store.ts postFromPayload, chartFrom, statsFrom) is cut
 * or left out here too, with one line each, so one bad stat never costs a scheduled caller the whole post. A piece
 * the post format cannot hold (a stat or chart label left empty, an empty unit) is left out the same way.
 */
export interface Dropped { flag: string; reason: string }

export function foldLikeToday(x: Partial<Fields>, io: Io): Dropped[] {
  const dropped: Dropped[] = [];
  const say = (line: string, flag: string): void => { dropped.push({ flag, reason: line }); io.err(`${CLI_NAME}: ${line}; the post goes on without it`); };
  const cut = (s: string, n: number, what: string): string => { if (s.length <= n) return s; io.err(`${CLI_NAME}: ${what} is cut to ${n} characters, as today`); return s.slice(0, n); };
  if (x.title !== undefined) x.title = cut(x.title, 300, 'the title');
  if (x.link) {
    if (!/^https?:\/\/\S+$/.test(x.link.url)) { say(`left out --link "${x.link.url}": it is not an http(s) address`, '--link'); delete x.link; }
    else x.link = { url: cut(x.link.url, 500, '--link'), ...(x.link.label ? { label: cut(x.link.label, 80, 'the --link label') } : {}) };
  }
  if (x.check) {
    if (!x.check.what.trim() || !x.check.result.trim()) { say(`left out --check "${x.check.what}|${x.check.result}": it needs what|result`, '--check'); delete x.check; }
    else x.check = { what: cut(x.check.what, 200, '--check'), result: cut(x.check.result, 200, 'the --check result') };
  }
  if (x.progress) {
    const p = x.progress;
    x.progress = { done: p.done, total: p.total, ...(p.label ? { label: cut(p.label, 120, 'the --progress label') } : {}) };
  }
  if (x.chart) {
    const c = x.chart;
    if (c.values.length > 31) { say(`left out --chart: ${c.values.length} bars, and a chart holds 31`, '--chart'); delete x.chart; }
    else if (!c.unit.trim()) { say('left out --chart: it has no unit (unit|v1,v2,...)', '--chart'); delete x.chart; }
    else {
      let labels = c.labels.length ? c.values.map((_, i) => cut(c.labels[i] ?? '', 16, 'a --chart label')) : [];
      if (labels.some((l) => !l.trim())) { say('left out the --chart labels: give one label per value', '--chart'); labels = []; }
      x.chart = { unit: cut(c.unit, 40, 'the --chart unit'), values: c.values, labels };
    }
  }
  if (x.stats) {
    const kept: [string, string][] = [];
    for (const [figure, label] of x.stats) {
      if (!figure.trim() || !label.trim()) { say(`left out --stat "${figure}${label ? `|${label}` : ''}": a stat is figure|label`, '--stat'); continue; }
      if (kept.length === 4) { say(`left out --stat "${figure}|${label}": a post holds 4 stats`, '--stat'); continue; }
      kept.push([cut(figure, 24, 'a --stat figure'), cut(label, 60, 'a --stat label')]);
    }
    if (kept.length) x.stats = kept; else delete x.stats;
  }
  return dropped;
}

/** One block per field, in today's page order; the flag each block came from, for the error lines. */
export interface Built { blocks: Record<string, unknown>[]; flagOf: string[] }

/** The summary and the review or blocker block: the summary rides in that block when it fits (500 characters). */
export function headBlocks(title: string, summary: string | undefined, status: Fields['status']): Built {
  const out: Built = { blocks: [], flagOf: [] };
  const waits = status === 'review' || status === 'blocked';
  const s = summary?.trim() ? summary : undefined;
  const inReview = waits && s !== undefined && s.length <= REVIEW_MAX;
  if (s !== undefined && !inReview) { out.blocks.push({ type: 'text', text: s, role: 'summary' }); out.flagOf.push('--summary'); }
  if (waits) { out.blocks.push({ type: status === 'review' ? 'review' : 'blocker', text: inReview ? s : title }); out.flagOf.push('--status'); }
  return out;
}

/** The blocks for one field other than the summary, status and body. */
export function fieldBlocks(x: Partial<Fields>, field: 'media' | 'check' | 'link' | 'diff' | 'chart' | 'stats' | 'progress', title: string): Built {
  const out: Built = { blocks: [], flagOf: [] };
  const add = (flag: string, b: Record<string, unknown>): void => { out.blocks.push(b); out.flagOf.push(flag); };
  if (field === 'media') {
    const at = (m: MediaRef): string => m.local ?? m.artifact ?? '';
    const pics = (x.media ?? []).filter((m) => m.kind === 'image');
    if (pics.length === 1) add('--attach', { type: 'image', path: at(pics[0]!) });
    else if (pics.length > 1) add('--attach', { type: 'images', paths: pics.map(at), ...(x.shots ? { layout: x.shots } : {}) });
    // A page row is named as today's attachment was: its file's name, or the post's title for index.html.
    const pageName = (m: MediaRef): string | undefined => (m.title ?? (m.local ? pageTitle(path.basename(m.local), title) : '')).trim() || undefined;
    for (const p of (x.media ?? []).filter((m) => m.kind === 'page')) { const t = pageName(p); add('--attach', { type: 'page', path: at(p), ...(t ? { title: t } : {}) }); }
  }
  if (field === 'check' && x.check) add('--check', { type: 'check', what: x.check.what, result: x.check.result });
  if (field === 'link' && x.link) add('--link', { type: 'link', ...x.link });
  if (field === 'diff' && x.diff !== undefined) add('--diff', { type: 'diff', text: x.diff });
  if (field === 'chart' && x.chart) add('--chart', { type: 'chart', unit: x.chart.unit, values: x.chart.values, ...(x.chart.labels.length ? { labels: x.chart.labels } : {}) });
  if (field === 'stats' && x.stats?.length) add('--stat', { type: 'stats', items: x.stats.map(([value, label]) => ({ value, label })) });
  if (field === 'progress' && x.progress) add('--progress', { type: 'progress', ...x.progress });
  return out;
}

export const FIELD_ORDER = ['media', 'check', 'link', 'diff', 'chart', 'stats', 'progress'] as const;

/** The post document today's fields make, with the flag each block came from (for the error lines). */
export function documentOf(x: Fields): { doc: { title: string; blocks: Record<string, unknown>[] }; flagOf: string[] } {
  const parts = [headBlocks(x.title, x.summary, x.status)];
  if (x.body?.trim()) parts.push({ blocks: [{ type: 'text', text: x.body, role: 'body' }], flagOf: ['--body'] });
  for (const field of FIELD_ORDER) parts.push(fieldBlocks(x, field, x.title));
  // Today's page draws a board card's board row last (packages/db import/legacy-blocks.ts).
  if (x.board) parts.push({ blocks: [{ type: 'board', boardId: x.board.boardId, cards: x.board.cards }], flagOf: ['the board card'] });
  return { doc: { title: x.title, blocks: parts.flatMap((p) => p.blocks) }, flagOf: parts.flatMap((p) => p.flagOf) };
}

/** Whether each --artifact id with no extension is a picture or a page, from the server's copy (HEAD /api/files). */
export async function artifactKinds(refs: MediaRef[], io: Io, cfg: CliConfig, host: string, workspace: string): Promise<void> {
  const enc = encodeURIComponent;
  for (const m of refs) {
    if (m.artifact === undefined || m.type) continue;
    const r = await agentFetch(cfg, io)(`${cfg.server}/api/files/${enc(host)}/${enc(workspace)}/${enc(m.artifact)}`, {
      method: 'HEAD', headers: { [CLIENT_HEADER]: clientHeader(), authorization: `Bearer ${cfg.token ?? ''}` },
    });
    if (!r.ok) throw new UsageError(`--artifact ${m.artifact}: no upload by that id in ${workspace} on ${host} (${r.status}); nothing was sent`);
    const image = (r.headers.get('content-type') ?? '').startsWith('image/');
    m.kind = image ? 'image' : 'page';
    m.type = image ? 'image' : 'html';
  }
}
