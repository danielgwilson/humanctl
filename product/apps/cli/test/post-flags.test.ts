// Today's post flags (bin/hub-commands.ts postsCommand) built into the post document, checked with
// --dry-run, and a post on the server read back as today's fields for posts update.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { PostView } from '@humanctl/api';

import { EXIT, type Io } from '../src/io.ts';
import { documentOf } from '../src/post-flags.ts';
import { importedFields, mergeUpdate } from '../src/post-update.ts';
import { run } from '../src/run.ts';

function io(stdin = '') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-flags-'));
  const out: string[] = []; const err: string[] = [];
  const x: Io = { env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json') }, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve(stdin) };
  return { io: x, out, err, home };
}

type Dry = { document: { title: string; blocks: Record<string, unknown>[] }; origin: Record<string, unknown>; status?: string; hidden?: boolean; uploads: { artifact: string }[] };
async function dry(argv: string[], stdin = '', files: Record<string, string> = {}): Promise<Dry> {
  const t = io(stdin);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(t.home, name), body);
  const code = await run(['post', ...argv, '--dry-run'], t.io);
  expect(code, t.err.join('\n')).toBe(EXIT.ok);
  return JSON.parse(t.out[0]!) as Dry;
}

const DIFF = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n';

describe("callers' command lines, with --dry-run", () => {
  // Check the block order without sending anything.
  it('takes each form as today does', async () => {
    const files = { 'shot.png': 'png', 'report.html': '<p>r</p>' };
    const types = async (argv: string[]): Promise<unknown[]> => (await dry(argv, '', files)).document.blocks.map((b) => (b.type === 'page' ? `page:${String(b.title)}` : b.type));
    expect(await types(['Deploy is live', '--summary', 'Up on studio since 09:10.'])).toEqual(['text']);
    expect(await types(['PRs need your merge', '--status', 'review'])).toEqual(['review']);
    expect(await types(['Stuck on the token', '--status', 'blocked'])).toEqual(['blocker']);
    expect(await types(['Stuck on the token', '--status', 'blocked', '--summary', 'The deploy needs VERCEL_TOKEN.'])).toEqual(['blocker']);
    expect(await types(['New header', '--attach', 'shot.png'])).toEqual(['image']);
    expect(await types(['Weekly read', '--attach', 'report.html'])).toEqual(['page:report']);
    expect(await types(['Look at the header', '--status', 'review', '--attach', 'shot.png'])).toEqual(['review', 'image']);
    expect(await types(['Tests pass', '--check', 'npm test|50 passed'])).toEqual(['check']);
    expect(await types(['Deploy is live'])).toEqual([]);
    const o = await dry(['Ticket sales by show', '--id', 'ticket-sales', '--repo', 'film-shelf', '--agent', 'Codex'], '', files);
    expect(o.origin).toMatchObject({ repo: 'film-shelf', agent: 'Codex' });
    const none = io();
    expect(await run(['post', '--status', 'review', '--dry-run'], none.io)).toBe(EXIT.failed);
    expect(none.err.join('\n')).toMatch(/post requires a title/);
  });

  it('checks a board build folder with boards put --dry-run and sends nothing', async () => {
    const t = io();
    const dir = path.join(t.home, 'build');
    fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    const spec = { meta: { title: 'Pick a look', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'c1', kind: 'image', file: 'img/a.png' }] }] }] };
    fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(spec)}</script>`);
    fs.writeFileSync(path.join(dir, 'img', 'a.png'), 'png');
    expect(await run(['boards', 'put', 'build', '--id', 'looks', '--title', 'Looks, round 2', '--dry-run'], t.io), t.err.join('\n')).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toEqual({ ok: true, dryRun: true, boardId: 'looks', title: 'Looks, round 2', files: { listed: 1, by: 'board JSON', bytes: 3 },
      sources: [{ path: 'img/a.png', root: 'board', source: 'img/a.png', bytes: 3 }] });
  });
});

describe("today's post flags", () => {
  it.each([
    [['post', 'T', '--summary', '--dry-run'], '--summary', EXIT.failed],
    [['post', 'T', '--summary', '--no-server'], '--summary', EXIT.failed],
    [['post', 'T', '--summary', '--hidden'], '--summary', EXIT.failed],
    [['post', 'T', '--summary', '--nope'], '--summary', EXIT.failed],
    [['post', 'T', '--summary', '--long-name=literal'], '--summary', EXIT.failed],
    [['post', 'T', '--summary', '--'], '--summary', EXIT.failed],
    [['posts', 'new', 'T', '--body', '--hidden'], '--body', EXIT.failed],
    [['posts', 'update', 'p1', '--workspace', 'w', '--summary', '--dry-run'], '--summary', EXIT.failed],
    [['posts', 'update', 'p1', '--workspace', 'w', '--summary', '--no-server'], '--summary', EXIT.failed],
    [['posts', 'update', 'p1', '--workspace', 'w', '--summary', '--hidden'], '--summary', EXIT.failed],
    [['post', 'T', '--summary', '--dry-run', '--summary', 'replacement'], '--summary', EXIT.failed],
    [['post', 'T', '--stat=--hidden', '--stat', '--hidden'], '--stat', EXIT.failed],
    [['post', '-', '--project=--dry-run', '--project', '--dry-run'], '--project', EXIT.usage],
    [['post', '-', '--project', '--dry-run', '--project=--dry-run'], '--project', EXIT.usage],
    [['ask', 'create', '--title', 'T', '--prompt=--dry-run', '--prompt', '--dry-run'], '--prompt', EXIT.failed],
  ] as const)('refuses a flag in place of a value before any request (%j)', async (argv, missing, expected) => {
    const t = io(JSON.stringify({ title: 'T', blocks: [{ type: 'text', text: 'test' }] }));
    fs.writeFileSync(path.join(t.home, 'cli.json'), JSON.stringify({ server: 'https://test.invalid', token: 'fixture', host: 'desk' }));
    const requests: string[] = [];
    t.io.fetch = async (_, init) => { requests.push(init?.method ?? 'GET'); return new Response(null, { status: 404 }); };
    const code = await run([...argv], t.io);
    expect(requests).toEqual([]);
    expect(code).toBe(expected);
    expect(t.out).toEqual([]);
    expect(t.err[0]).toContain(`${missing} needs a value`);
    for (const flag of ['--dry-run', '--no-server', '--hidden']) {
      if (!(argv as readonly string[]).includes(flag)) continue;
      expect(t.err[0]).toContain(`Supply one before ${flag}`);
      expect(t.err[0]).not.toContain(`${missing}=${flag}`);
    }
    expect(t.err[0]).not.toContain('--long-name=literal');
  });

  it.each(['--server', '--server=https://fixture.invalid'])('refuses an ambiguous destination after -- (%s)', async (flag) => {
    const t = io();
    t.io.env.HUMANCTL_SERVER = 'https://first.invalid';
    t.io.env.HUMANCTL_TOKEN = 'fixture';
    const requests: string[] = [];
    t.io.fetch = async (url) => { requests.push(String(url)); return new Response(null, { status: 404 }); };
    const tail = flag === '--server' ? [flag, 'https://fixture.invalid'] : [flag];
    const code = await run(['post', 'T', '--', ...tail], t.io);
    expect(requests).toEqual([]);
    expect(code).toBe(EXIT.usage);
    expect(t.err[0]).toContain('Put --server before --');
  });

  it('keeps global options before the separator', async () => {
    const t = io();
    expect(await run(['post', '--dry-run', '--', 'Test', '--json'], t.io)).toBe(EXIT.usage);
    expect(t.err[0]).toContain('Put --json before --');
    expect(await run(['post', '--server', 'https://example.invalid', '--dry-run', '--json', '--', 'Test'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ dryRun: true, document: { title: 'Test' } });
  });

  it('keeps inline literals, leading hyphens, negative figures and words after --', async () => {
    const d = await dry(['T', '--summary=--dry-run', '--body=--long-name=literal', '--stat', '-5|net', '--hidden']);
    expect(d.hidden).toBe(true);
    expect(d.document.blocks).toEqual([
      { type: 'text', text: '--dry-run', role: 'summary' },
      { type: 'text', text: '--long-name=literal', role: 'body' },
      { type: 'stats', items: [{ value: '-5', label: 'net' }] },
    ]);
    const prose = await dry(['T', '--summary', '-draft', '--body', '--hidden keeps it private']);
    expect(prose.document.blocks.map((b) => b.text)).toEqual(['-draft', '--hidden keeps it private']);
    const t = io();
    expect(await run(['post', '--dry-run', '--', '--help', '--summary', '--hidden'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ dryRun: true, document: { title: '--help --summary --hidden' } });
  });

  it('builds the skill\'s first example into text, link and image blocks with its origin', async () => {
    const d = await dry(['Taste boards open as a swipe board on a phone', '--id', 'phone-board',
      '--summary', 'Swipe right for Love, left for No, up for Maybe.', '--attach', 'shot-390px.png',
      '--link', 'https://github.com/o/r/pull/75|#75', '--repo', 'skills', '--agent', 'Claude Code'], '', { 'shot-390px.png': 'png' });
    expect(d.document.title).toBe('Taste boards open as a swipe board on a phone');
    // Today's page order: the words, then the pictures, then check, link, diff, chart, stats, progress.
    expect(d.document.blocks.map((b) => b.type)).toEqual(['text', 'image', 'link']);
    expect(d.document.blocks[1]).toEqual({ type: 'image', path: 'phone-board-1.png' });
    expect(d.document.blocks[2]).toEqual({ type: 'link', url: 'https://github.com/o/r/pull/75', label: '#75' });
    expect(d.origin).toMatchObject({ repo: 'skills', agent: 'Claude Code' });
  });

  it('turns --status review and blocked into a review or blocker block, the summary its text', async () => {
    expect((await dry(['Three PRs are up and need your merge', '--status', 'review', '--link', 'https://github.com/o/r/pulls|PRs'])).document.blocks)
      .toEqual([{ type: 'review', text: 'Three PRs are up and need your merge' }, { type: 'link', url: 'https://github.com/o/r/pulls', label: 'PRs' }]);
    expect((await dry(['Stuck: the deploy needs the Vercel token', '--status', 'blocked'])).document.blocks)
      .toEqual([{ type: 'blocker', text: 'Stuck: the deploy needs the Vercel token' }]);
    expect((await dry(['Look at this', '--status', 'review', '--summary', 'The new header', '--body', 'Details'])).document.blocks)
      .toEqual([{ type: 'review', text: 'The new header' }, { type: 'text', text: 'Details', role: 'body' }]);
    const done = await dry(['Merged', '--status', 'done']);
    expect([done.status, done.document.blocks]).toEqual(['done', []]);
  });

  it('builds check, progress, chart, stats and a diff from stdin, and takes a title alone', async () => {
    const d = await dry(['Numbers', '--check', 'selftest|50 passed', '--progress', '4/6:pages done', '--chart', 'plays per day|980,1210,1475|Mon,Tue,Wed',
      '--stat', '0.25 s|tap to open', '--stat', '0|new requests', '--diff', '-', '--hidden'], DIFF);
    expect(d.document.blocks).toEqual([
      { type: 'check', what: 'selftest', result: '50 passed' },
      { type: 'diff', text: DIFF },
      { type: 'chart', unit: 'plays per day', values: [980, 1210, 1475], labels: ['Mon', 'Tue', 'Wed'] },
      { type: 'stats', items: [{ value: '0.25 s', label: 'tap to open' }, { value: '0', label: 'new requests' }] },
      { type: 'progress', done: 4, total: 6, label: 'pages done' },
    ]);
    expect(d.hidden).toBe(true);
    expect((await dry(['--check', 'npm test', '--title', 'Only words'])).document).toEqual({ title: 'Only words', blocks: [{ type: 'check', what: 'npm test', result: 'passed' }] });
    expect((await dry(['Deploy', 'done'])).document).toEqual({ title: 'Deploy done', blocks: [] });
  });

  it('posts a progress bar with a total over 1000', async () => {
    const d = await dry(['Import', '--progress', '312/1200:files imported']);
    expect(d.document.blocks).toEqual([{ type: 'progress', done: 312, total: 1200, label: 'files imported' }]);
  });

  it('refuses what today refuses, with today\'s lines, and sends nothing', async () => {
    const cases: [string[], RegExp][] = [
      [['x', '--summary', 'a'.repeat(1001)], /--summary is 1001 characters and the server keeps 1000/],
      [['x', '--link', 'https://a.test|a', '--link', 'https://b.test|b'], /--link was given 2 times and a post holds one link/],
      [['x', '--status', 'urgent'], /--status is one of fyi, review, blocked, done/],
      [['x', '--image', 'a.png'], /--image is now --attach\./],
      [['x', '--level', 'review'], /--level is now --status\./],
      [['x', '--shots', 'grid'], /--shots takes row/],
      [['x', '--progress', 'half'], /--progress takes done\/total/],
      [['x', '--progress', '5/0'], /--progress 5\/0: total must be a whole number of 1 or more[\s\S]*nothing was sent/],
      [['x', '--progress', '6/5:x'], /--progress 6\/5: done is more than total[\s\S]*nothing was sent/],
      [['x', '--chart', 'one|5'], /--chart takes "unit\|v1,v2/],
      [['x', '--no-server'], /a post lives only on the server; nothing was sent/],
      [[], /post requires a title/],
    ];
    for (const [argv, line] of cases) {
      const t = io();
      // Today's refusals exit 1 (process.exitCode = 1 in bin/hub-commands.ts).
      expect(await run(['post', ...argv, '--dry-run'], t.io), argv.join(' ')).toBe(EXIT.failed);
      expect(t.err.join('\n'), argv.join(' ')).toMatch(line);
      expect(t.out).toEqual([]);
    }
    // An --attach that cannot go stops the post: a missing file, one that is not a picture or a page.
    for (const given of ['notes.txt', 'missing.png']) {
      const t = io();
      expect(await run(['post', 'x', '--attach', given, '--dry-run'], t.io), given).toBe(EXIT.failed);
      expect(t.err.join('\n'), given).toMatch(/nothing was sent\. Fix the path, or add --skip-missing to post without it/);
      expect(t.out).toEqual([]);
    }
    // --skip-missing keeps today's way for a script that would rather post the words: left out with a line.
    const skip = io();
    expect(await run(['post', 'x', '--attach', 'notes.txt', '--attach', 'missing.png', '--skip-missing', '--dry-run'], skip.io)).toBe(EXIT.ok);
    expect(skip.err.join('\n')).toMatch(/skipped: .*notes\.txt is not a picture or a page[\s\S]*skipped: cannot read .*missing\.png/);
    // A chart takes values under zero: a drop from the day before.
    const drop = io();
    expect(await run(['post', 'x', '--chart', 'errors|3,-2,5|Mon,Tue,Wed', '--dry-run'], drop.io)).toBe(EXIT.ok);
    expect((JSON.parse(drop.out[0]!) as Dry).document.blocks).toEqual([{ type: 'chart', unit: 'errors', values: [3, -2, 5], labels: ['Mon', 'Tue', 'Wed'] }]);
  });

  it('leaves out what today\'s server left out, with one line each, and the post goes on', async () => {
    const t = io();
    expect(await run(['post', 'Weekly numbers', '--stat', '42', '--stat', '9 s|to open', '--link', 'example.com', '--check', 'npm test|50 passed', '--dry-run'], t.io)).toBe(EXIT.ok);
    expect((JSON.parse(t.out[0]!) as Dry).document.blocks).toEqual([
      { type: 'check', what: 'npm test', result: '50 passed' }, { type: 'stats', items: [{ value: '9 s', label: 'to open' }] },
    ]);
    expect(t.err).toEqual([
      'humanctl: left out --link "example.com": it is not an http(s) address; the post goes on without it',
      'humanctl: left out --stat "42": a stat is figure|label; the post goes on without it',
    ]);
  });
});

const view = (over: Partial<PostView>): PostView => ({
  key: 'post:mac/w/p1', kind: 'post', host: 'mac', workspace: 'w', id: 'p1', title: 'T', summary: null, body: null, agent: null, blocks: [], status: 'fyi',
  needsYou: false, seenAt: null, createdAt: '2026-12-03T00:00:00.000Z', media: [], ...over,
} as PostView);
const merged = (v: PostView, next: Record<string, unknown>) => {
  const m = mergeUpdate(v, next, new Set(Object.keys(next)) as Set<never>);
  if ('problem' in m) throw new Error(m.problem);
  return m;
};

describe('posts update changes only the fields named', () => {
  it('lays out an imported post as a new one, keeping its pictures by their ids', () => {
    const v = view({
      summary: 'Old words', body: 'More', status: 'review',
      blocks: [{ type: 'media', artifacts: ['old-1', 'old-2'], layout: 'pages' }, { type: 'check', what: 'npm test', result: '12 passed' }, { type: 'stats', items: [['3', 'files']] }],
      media: [{ id: 'old-1', type: 'image', title: 'shot.png', w: 1, h: 1 }, { id: 'old-2', type: 'html', title: 'report.html', w: null, h: null }],
    });
    expect(importedFields(v)).toEqual({ fields: {
      title: 'T', summary: 'Old words', body: 'More', status: 'review', shots: 'pages', check: { what: 'npm test', result: '12 passed' }, stats: [['3', 'files']],
      media: [{ kind: 'image', artifact: 'old-1', type: 'image', title: null }, { kind: 'page', artifact: 'old-2', type: 'html', title: 'report' }],
    } });
    const m = merged(v, { status: 'done' });
    expect(m.status).toBe('done');
    expect(m.doc.blocks).toEqual([
      { type: 'text', text: 'Old words', role: 'summary' }, { type: 'text', text: 'More', role: 'body' },
      { type: 'image', path: 'old-1' }, { type: 'page', path: 'old-2', title: 'report' },
      { type: 'check', what: 'npm test', result: '12 passed' }, { type: 'stats', items: [{ value: '3', label: 'files' }] },
    ]);
    expect([...m.kept]).toEqual(['old-1', 'old-2']);
  });

  it('keeps the body when only the summary changes, and the summary when only the body changes', () => {
    const bodyOnly = view({ blocks: documentOf({ title: 'T', body: 'The body' }).doc.blocks as PostView['blocks'] });
    expect(merged(bodyOnly, { summary: 'A summary' }).doc.blocks).toEqual([{ type: 'text', text: 'A summary', role: 'summary' }, { type: 'text', text: 'The body', role: 'body' }]);
    const summaryOnly = view({ blocks: documentOf({ title: 'T', summary: 'A summary' }).doc.blocks as PostView['blocks'] });
    expect(merged(summaryOnly, { body: 'The body' }).doc.blocks).toEqual([{ type: 'text', text: 'A summary', role: 'summary' }, { type: 'text', text: 'The body', role: 'body' }]);
    // A review post's summary rides in its review block, and comes out of it when the post is done.
    const review = view({ status: 'review', blocks: documentOf({ title: 'T', summary: 'Look', status: 'review', body: 'B' }).doc.blocks as PostView['blocks'] });
    expect(merged(review, { status: 'done' }).doc.blocks).toEqual([{ type: 'text', text: 'Look', role: 'summary' }, { type: 'text', text: 'B', role: 'body' }]);
    expect(merged(review, { body: 'C' }).doc.blocks).toEqual([{ type: 'review', text: 'Look' }, { type: 'text', text: 'C', role: 'body' }]);
  });

  it('leaves every block it was not asked to change as it was, in its place', () => {
    const blocks = [
      { type: 'link', url: 'https://x.test' }, { type: 'text', text: 'Intro' }, { type: 'image', path: 'p1-1.png', caption: 'The header' },
      { type: 'image', path: 'p1-2.png' }, { type: 'choices', question: 'Merge?', options: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] },
    ];
    const m = merged(view({ status: 'review', blocks: blocks as PostView['blocks'] }), { check: { what: 'npm test', result: 'passed' }, title: 'New title' });
    expect(m.doc).toEqual({ title: 'New title', blocks: [{ type: 'check', what: 'npm test', result: 'passed' }, ...blocks] });
    expect(m.status).toBeUndefined();
    // A done post stays done when an update does not name the status.
    expect(merged(view({ status: 'done', blocks: [{ type: 'text', text: 'x' }] }), { body: 'y' }).status).toBe('done');
  });

  it('keeps a board card\'s board block, last, as today\'s page draws it', () => {
    const v = view({ id: 'board-b1', title: 'One card', summary: 'One call', blocks: [{ type: 'board', boardId: 'b1', cards: 1 }] });
    const m = merged(v, { status: 'done' });
    expect([m.status, m.doc.blocks]).toEqual(['done', [{ type: 'text', text: 'One call', role: 'summary' }, { type: 'board', boardId: 'b1', cards: 1 }]]);
  });

  it('refuses what it cannot change without guessing, and says how to send it', () => {
    const two = view({ blocks: [{ type: 'check', what: 'a', result: 'b' }, { type: 'check', what: 'c', result: 'd' }] });
    expect(mergeUpdate(two, { check: { what: 'e', result: 'f' } }, new Set(['check']))).toEqual({ problem: 'p1 has 2 check blocks, and --check would not know which to change; send it again with humanctl post <file> --id p1' });
    expect(mergeUpdate(two, { body: 'x' }, new Set(['body']))).not.toHaveProperty('problem');
    expect(mergeUpdate(view({ kind: 'note' }), {}, new Set())).toEqual({ problem: 'p1 is a note; posts update takes a post' });
  });
});
