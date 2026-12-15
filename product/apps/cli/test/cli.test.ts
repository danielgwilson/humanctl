// The CLI in-process: strict flags, the documents flags build, local checks
// before anything is sent, and the version handshake's 426.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CLI_NAME, CLIENT_HEADER } from '@humanctl/api';

import { pushId } from '../src/push-id.ts';
import { inferHarness, originFor, repoName, workspaceFor } from '../src/origin.ts';
import { EXIT, type Io } from '../src/io.ts';
import { run } from '../src/run.ts';
import { askView } from '../src/commands/ask.ts';

function io(env: NodeJS.ProcessEnv = {}, stdin = '') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-cli-'));
  const out: string[] = []; const err: string[] = [];
  const x: Io = { env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), ...env }, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve(stdin) };
  return { io: x, out, err, home };
}

describe('flags', () => {
  it('refuses a flag a command does not read, and names it', async () => {
    const t = io();
    expect(await run(['post', 'p.json', '--colour', 'red'], t.io)).toBe(EXIT.failed);
    // Today's line for a flag post does not read, with its flags listed.
    expect(t.err.join('\n')).toMatch(/post: --colour is not a flag it reads; nothing was sent\. Its flags: --id --title --summary/);
    const s = io();
    expect(await run(['posts', 'reply', 'p1', 'hi', '--colour', 'red'], s.io)).toBe(EXIT.usage);
    expect(s.err.join('\n')).toMatch(/Unknown option '--colour'/);
    const u = io();
    expect(await run(['wait', '--board', 'b', '--post', 'p'], u.io)).toBe(EXIT.usage);
    expect(await run(['nope'], u.io)).toBe(EXIT.usage);
  });

  it('takes a post as one JSON document, and says where today\'s flags went (B2)', async () => {
    const doc = { title: 'Build passed on main', blocks: [{ type: 'text', text: 'All green' }] };
    const t = io({}, JSON.stringify(doc));
    expect(await run(['post', '-', '--dry-run', '--id', 'p1', '--workspace', 'W s'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ dryRun: true, id: 'p1', workspace: 'w-s', document: { title: 'Build passed on main' } });
    // Today's --text, --review, --question and --blocker were never post flags; today's line names them.
    for (const flag of ['--text', '--review', '--question', '--blocker']) {
      const u = io();
      expect(await run(['post', flag, 'x'], u.io), flag).toBe(EXIT.failed);
      expect(u.err.join('\n')).toMatch(new RegExp(`post: ${flag} is not a flag it reads; nothing was sent`));
    }
    // A post file carries its words as blocks: today's word flags go with post "title".
    const both = io({}, JSON.stringify(doc));
    expect(await run(['post', '-', '--summary', 'x'], both.io)).toBe(EXIT.usage);
    expect(both.err.join('\n')).toMatch(/--summary goes with post "title" \[flags\]/);
    const empty = io({}, JSON.stringify({ title: 'Only a title', blocks: [] }));
    expect(await run(['post', '-'], empty.io)).toBe(EXIT.usage);
    expect(empty.err.join('\n')).toMatch(/needs at least one block[\s\S]*nothing was sent/);
    expect(await run(['post'], io().io)).toBe(EXIT.failed);
  });

  it('takes today\'s --status done only on a post that asks nothing (A21)', async () => {
    const t = io({}, JSON.stringify({ title: 'Merged and deployed', blocks: [{ type: 'text', text: 'Live at 3f2a1c0' }] }));
    expect(await run(['post', '-', '--status', 'done', '--dry-run'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ status: 'done' });
    const asks = io({}, JSON.stringify({ title: 'Merged and deployed', blocks: [{ type: 'review', text: 'Look' }] }));
    expect(await run(['post', '-', '--status', 'done', '--dry-run'], asks.io)).toBe(EXIT.usage);
    expect(await run(['post', '-', '--status', 'review'], io().io)).toBe(EXIT.usage);
  });

  it('names the origin as today does (A20, A21, A53)', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-origin-'));
    // A main checkout and a worktree of one repo: the project is the remote's name; each folder is its own workspace.
    const main = path.join(home, 'kiln-repo', 'main');
    fs.mkdirSync(path.join(main, '.git', 'worktrees', 'fix-a'), { recursive: true });
    fs.writeFileSync(path.join(main, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    fs.writeFileSync(path.join(main, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:robingwilson/kiln.git\n');
    const wt = path.join(home, 'kiln-repo', 'worktrees', 'fix-a');
    fs.mkdirSync(wt, { recursive: true });
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'fix-a')}\n`);
    fs.writeFileSync(path.join(main, '.git', 'worktrees', 'fix-a', 'commondir'), '../..\n');
    expect(repoName(main)).toBe('kiln');
    expect(repoName(wt)).toBe('kiln');
    expect(repoName(path.join(main, 'sub'))).toBe('kiln');
    expect(repoName(home)).toBe(path.basename(home));
    expect(workspaceFor(main)).toMatch(/^main-[0-9a-f]{6}$/);
    expect(workspaceFor(main)).not.toBe(workspaceFor(path.join(home, 'other', 'main')));
    expect(inferHarness({ CLAUDECODE: '1' })).toBe('claude-code');
    expect(inferHarness({ CODEX_THREAD_ID: 't' })).toBe('codex');
    expect(inferHarness({ HUMANCTL_HARNESS: 'Cursor', CLAUDECODE: '1' })).toBe('cursor');
    expect(inferHarness({})).toBe('unknown');
    const fromClaude = originFor({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's-1', HUMANCTL_PROJECT: '  Taste  board ' }, wt);
    expect(fromClaude).toMatchObject({ repo: 'kiln', harness: 'claude-code', project: 'Taste board' });
    // No harness session id: today reads only --session and HUMANCTL_SESSION.
    expect(fromClaude.session).toBeUndefined();
    expect(originFor({ HUMANCTL_SESSION: 'h', CLAUDE_CODE_SESSION_ID: 's-1' }, wt, { session: 'flag', project: 'P', agent: 'Ann' })).toMatchObject({ session: 'flag', project: 'P', agent: 'Ann' });
    expect(originFor({ HUMANCTL_SESSION: 'h', CLAUDE_CODE_SESSION_ID: 's-1' }, wt).session).toBe('h');
  });

  it('derives today\'s push id from the push, so a retry dedupes and an edit does not (A24, C15)', () => {
    expect(pushId('post', 'p1', '2026-12-02T10:00:00.000Z')).toBe(pushId('post', 'p1', '2026-12-02T10:00:00.000Z'));
    expect(pushId('post', 'p1', '2026-12-02T10:00:00.000Z')).not.toBe(pushId('post', 'p1', '2026-12-02T10:00:01.000Z'));
    expect(pushId('post', 'p1', 't', undefined)).toBe(pushId('post', 'p1', 't'));
    expect(pushId('post', 'p1', 't')).toMatch(/^evt_[0-9a-f]{16}$/);
  });

  it('sends the settings file\'s token only to the settings file\'s server', async () => {
    const seen: (string | undefined)[] = [];
    const srv = http.createServer((req, res) => { seen.push(req.headers.authorization); res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"ok":false,"error":"no"}'); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const t = io();
    fs.writeFileSync(path.join(t.home, 'cli.json'), JSON.stringify({ server: 'http://127.0.0.1:9', token: `hct_${'1'.repeat(48)}` }));
    // --server and HUMANCTL_SERVER take no token from the file: without HUMANCTL_TOKEN nothing is sent at all.
    expect(await run(['feed', '--server', url], t.io)).toBe(EXIT.usage);
    expect(t.err[0]).toMatch(/no token set/);
    const u = io({ HUMANCTL_SERVER: url });
    fs.writeFileSync(path.join(u.home, 'cli.json'), JSON.stringify({ server: 'http://127.0.0.1:9', token: `hct_${'1'.repeat(48)}` }));
    expect(await run(['feed'], u.io)).toBe(EXIT.usage);
    const v = io({ HUMANCTL_TOKEN: `hct_${'2'.repeat(48)}` });
    await run(['feed', '--server', url], v.io);
    srv.close();
    expect(seen).toEqual([`Bearer hct_${'2'.repeat(48)}`]);
  });

  it.each([['--dry-run'], ['--hidden'], ['--no-server'], ['--title', '--dry-run'], ['--id', '--hidden'], ['--', 'other.md']])(
    'never uploads a file with ignored or misplaced options %s', async (...flags: string[]) => {
      const t = io({ HUMANCTL_SERVER: 'https://fixture.invalid', HUMANCTL_TOKEN: 'fixture' });
      fs.writeFileSync(path.join(t.home, 'sample.md'), 'Small example');
      const requests: string[] = [];
      t.io.fetch = async (_, init) => { requests.push(init?.method ?? 'GET'); return new Response(null, { status: 404 }); };
      expect(await run(['artifact', 'put', 'sample.md', ...flags], t.io)).toBe(EXIT.usage);
      expect(requests).toEqual([]);
    },
  );

  it.each(['-5% this week', '--draft notes'])('keeps an artifact title beginning with dashes (%s)', async (title) => {
    const t = io();
    expect(await run(['artifact', 'put', 'missing.md', '--title', title], t.io)).toBe(EXIT.failed);
    expect(t.err[0]).toContain('Artifact source not found');
  });

  it('takes today\'s ask commands with today\'s refusals, stops ask answer, uploads with artifact put and stops today\'s other artifact commands', async () => {
    const t = io();
    expect(await run(['ask', 'create', '--title', 'x'], t.io)).toBe(EXIT.failed);
    expect(t.err[0]).toBe('humanctl: humanctl ask create requires --title and --prompt');
    const w = io();
    expect(await run(['ask', 'create', '--title', 'x', '--prompt', 'p', '--option', 'a|A|', '--recommended', 'b', '--dry-run'], w.io)).toBe(EXIT.failed);
    expect(w.err[0]).toBe('humanctl: --recommended b is not an option of ask x: a');
    const u = io();
    // artifact put uploads, as today's skill teaches it (parity.e2e.test.ts); a missing file is today's line.
    expect(await run(['artifact', 'put', 'a.png'], u.io)).toBe(EXIT.failed);
    expect(u.err[0]).toMatch(/^humanctl: Artifact source not found: /);
    const l = io();
    expect(await run(['artifact', 'list'], l.io)).toBe(EXIT.usage);
    expect(l.err[0]).toMatch(/^humanctl: artifact list is gone: a picture or page is uploaded with the post that shows it/);
    const v = io();
    expect(await run(['ask', 'answer', 'a1', '--choice', 'yes'], v.io)).toBe(EXIT.usage);
    expect(v.err[0]).toMatch(/^humanctl: ask answer is gone: the person answers on the page/);
  });

  it('reads a post file\'s pictures from the post file\'s folder', async () => {
    const t = io();
    fs.mkdirSync(path.join(t.home, 'posts', 'shots'), { recursive: true });
    fs.writeFileSync(path.join(t.home, 'posts', 'shots', 'a.png'), 'png');
    fs.writeFileSync(path.join(t.home, 'posts', 'p.json'), JSON.stringify({ title: 'A shot of the page', blocks: [{ type: 'image', path: 'shots/a.png' }] }));
    expect(await run(['post', 'posts/p.json', '--dry-run', '--id', 'p1'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!).uploads).toEqual([{ file: path.join(t.home, 'posts', 'shots', 'a.png'), artifact: 'p1-1.png', bytes: 3 }]);
  });

  it('clears its settings with config --clear, and takes --server for one run (A54)', async () => {
    const t = io();
    const file = path.join(t.home, 'cli.json');
    fs.writeFileSync(file, JSON.stringify({ server: 'http://127.0.0.1:9', token: `hct_${'0'.repeat(48)}` }));
    expect(await run(['config', '--clear'], t.io)).toBe(EXIT.ok);
    expect(fs.existsSync(file)).toBe(false);
    expect(await run(['config', '--clear', '--check'], t.io)).toBe(EXIT.usage);
    const u = io({ HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
    expect(await run(['feed', '--server', 'not a url'], u.io)).toBe(EXIT.usage);
  });

  it('reads every picture, page and diff file before sending, and refuses a missing one', async () => {
    const t = io();
    fs.writeFileSync(path.join(t.home, 'a.png'), 'png bytes');
    fs.writeFileSync(path.join(t.home, 'notes.md'), '# Notes');
    fs.writeFileSync(path.join(t.home, 'change.diff'), 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n');
    const doc = { title: 'A shot of the page', blocks: [{ type: 'image', path: 'a.png' }, { type: 'images', paths: ['a.png', 'b.png'] }, { type: 'diff', path: 'change.diff' }] };
    const missing = io({}, JSON.stringify(doc));
    missing.io.cwd = t.home;
    expect(await run(['post', '-', '--dry-run', '--id', 'p1'], missing.io)).toBe(EXIT.usage);
    expect(missing.err.join('\n')).toMatch(/cannot read b\.png: ENOENT[\s\S]*nothing was sent/);

    const ok = io({}, JSON.stringify({ ...doc, blocks: [doc.blocks[0], { type: 'page', path: 'notes.md' }, doc.blocks[2], { type: 'review', text: 'Look at it' }] }));
    ok.io.cwd = t.home;
    // A file that is not a picture or a page stops the post; --skip-missing leaves it out with a line.
    const notPicture = io({}, JSON.stringify(doc));
    notPicture.io.cwd = t.home;
    expect(await run(['post', '-', '--dry-run', '--id', 'p1', '--attach', 'x.txt'], notPicture.io)).toBe(EXIT.usage);
    expect(notPicture.err.join('\n')).toMatch(/x\.txt is not a picture or a page[\s\S]*nothing was sent\. Fix the path, or add --skip-missing/);
    expect(notPicture.out).toEqual([]);
    expect(await run(['post', '-', '--dry-run', '--id', 'p1', '--attach', 'a.png', '--attach', 'x.txt', '--skip-missing', '--workspace', 'w'], ok.io)).toBe(EXIT.ok);
    const out = JSON.parse(ok.out[0]!);
    expect(out.document.blocks).toEqual([
      { type: 'image', path: 'p1-1.png' }, { type: 'page', path: 'p1-2.md', title: 'notes' },
      { type: 'diff', text: 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n' }, { type: 'review', text: 'Look at it' }, { type: 'image', path: 'p1-1.png' },
    ]);
    expect(out.uploads).toEqual([{ file: path.join(t.home, 'a.png'), artifact: 'p1-1.png', bytes: 9 }, { file: path.join(t.home, 'notes.md'), artifact: 'p1-2.md', bytes: 7 }]);
    expect(ok.err).toEqual([`humanctl: skipped: ${path.join(t.home, 'x.txt')} is not a picture or a page (png, jpg, gif, webp, html or md)`]);

    const notDiff = io({}, JSON.stringify({ title: 'A diff of the change', blocks: [{ type: 'diff', path: 'notes.md'.replace('.md', '.diff') }] }));
    fs.writeFileSync(path.join(t.home, 'notes.diff'), 'just words');
    notDiff.io.cwd = t.home;
    expect(await run(['post', '-', '--dry-run'], notDiff.io)).toBe(EXIT.usage);
    expect(notDiff.err.join('\n')).toMatch(/is not a unified diff/);
  });

  it('lays out attached pictures with --shots, and refuses --shots alone', async () => {
    const t = io();
    for (const n of ['a.png', 'b.jpg', 'c.html']) fs.writeFileSync(path.join(t.home, n), 'x');
    t.io.readStdin = () => Promise.resolve(JSON.stringify({ title: 'Three files attached', blocks: [{ type: 'text', text: 'See them' }] }));
    expect(await run(['post', '-', '--attach', 'a.png', '--attach', 'b.jpg', '--attach', 'c.html', '--shots', 'pages', '--dry-run', '--id', 'p2'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!).document.blocks).toEqual([{ type: 'text', text: 'See them' }, { type: 'images', paths: ['p2-1.png', 'p2-2.jpg'], layout: 'pages' }, { type: 'page', path: 'p2-3.html', title: 'c' }]);
    const u = io();
    expect(await run(['post', '-', '--shots', 'pages'], u.io)).toBe(EXIT.usage);
    // A page over 4 MB stops the post (a picture over 4 MB is drawn again to fit, post-attach.e2e); an index.html takes
    // the post's title.
    const big = io({}, JSON.stringify({ title: 'One big, one page', blocks: [{ type: 'text', text: 'x' }] }));
    fs.writeFileSync(path.join(big.home, 'huge.html'), Buffer.alloc(4 * 1024 * 1024 + 1, 'x'));
    fs.writeFileSync(path.join(big.home, 'index.html'), '<p>x</p>');
    expect(await run(['post', '-', '--attach', 'huge.html', '--attach', 'index.html', '--dry-run', '--id', 'p3'], big.io)).toBe(EXIT.usage);
    expect(big.err.join('\n')).toMatch(/huge\.html is 4194305 bytes; a page is at most 4194304[\s\S]*nothing was sent/);
    const page = io({}, JSON.stringify({ title: 'One big, one page', blocks: [{ type: 'text', text: 'x' }] }));
    fs.writeFileSync(path.join(page.home, 'index.html'), '<p>x</p>');
    expect(await run(['post', '-', '--attach', 'index.html', '--dry-run', '--id', 'p3'], page.io)).toBe(EXIT.ok);
    expect(JSON.parse(page.out[0]!).document.blocks).toEqual([{ type: 'text', text: 'x' }, { type: 'page', path: 'p3-1.html', title: 'One big, one page' }]);
  });

  it('takes today\'s --json, and waits 540 s by default', async () => {
    const t = io({}, JSON.stringify({ title: 'Build passed on main', blocks: [{ type: 'text', text: 'All green' }] }));
    expect(await run(['post', '-', '--dry-run', '--json'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ dryRun: true });
    const { timeoutSeconds, WAIT_DEFAULT_SECONDS } = await import('../src/io.ts');
    expect([timeoutSeconds(undefined), WAIT_DEFAULT_SECONDS, EXIT.timeout, EXIT.closed]).toEqual([540, 540, 3, 4]);
    const u = io();
    expect(await run(['posts', 'reply', 'p1'], u.io)).toBe(EXIT.usage);
    expect(await run(['posts', 'close', 'p1', '--type', 'note'], u.io)).toBe(EXIT.usage);
    expect(await run(['inbox', '--hook', 'vim'], u.io)).toBe(EXIT.usage);
    // A hook never fails a session start, even with no server set.
    const h = io();
    expect(await run(['inbox', '--hook', 'claude'], h.io)).toBe(EXIT.ok);
    expect(await run(['inbox', '--json', '--hook', 'claude'], h.io)).toBe(EXIT.ok);
    expect(h.out).toEqual([]);
  });

  it('checks a board before sending it', async () => {
    const t = io({}, JSON.stringify({ meta: { title: 'B' }, sections: [{ families: [{ items: [{ id: 'a' }, { id: 'a' }] }] }] }));
    expect(await run(['boards', 'put', '-', '--id', 'b'], t.io)).toBe(EXIT.usage);
    expect(t.err.join('\n')).toMatch(/card id "a" appears twice[\s\S]*nothing was sent/);
  });

  it('refuses a settings file inside today\'s store, and writes nothing there', async () => {
    const t = io();
    const store = path.join(t.home, 'elsewhere', '.humanctl', 'hub');
    fs.mkdirSync(store, { recursive: true });
    const u = io({ HUMANCTL_CONFIG: path.join(store, 'cli.json') });
    expect(await run(['config', '--server', 'http://127.0.0.1:9'], u.io)).toBe(EXIT.usage);
    expect(u.err.join('\n')).toMatch(/refusing CLI settings file .* it is inside today's store/);
    expect(fs.readdirSync(store)).toEqual([]);
  });

  it('uses only the public settings path or an explicit HUMANCTL_CONFIG', async () => {
    const t = io();
    const old = path.join(t.home, 'old-name.json');
    const u = io({ HUMANCTL_CONFIG: '', HUMANCTL_NEXT_CONFIG: old });
    expect(await run(['config', '--server', 'http://127.0.0.1:9'], u.io)).toBe(EXIT.ok);
    expect(fs.existsSync(old)).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(u.home, '.humanctl/public/cli.json'), 'utf8'))).toMatchObject({ server: 'http://127.0.0.1:9' });
    // The new name wins when both are set.
    const both = path.join(t.home, 'new-name.json');
    const w = io({ HUMANCTL_CONFIG: both, HUMANCTL_NEXT_CONFIG: old });
    expect(await run(['config', '--server', 'http://127.0.0.1:8'], w.io)).toBe(EXIT.ok);
    expect(JSON.parse(fs.readFileSync(both, 'utf8'))).toMatchObject({ server: 'http://127.0.0.1:8' });
    expect(fs.existsSync(old)).toBe(false);
  });

  it('takes a token only on stdin', async () => {
    const t = io({}, 'not-a-token');
    expect(await run(['config', '--server', 'http://127.0.0.1:1', '--token-stdin'], t.io)).toBe(EXIT.usage);
    expect(await run(['config', '--token', 'hct_x'], t.io)).toBe(EXIT.usage);
  });
});

describe('the version handshake', () => {
  it('sends its version on every request, and on 426 prints the one line and exits 3', async () => {
    const seen: (string | undefined)[] = [];
    const srv = http.createServer((req, res) => {
      seen.push(req.headers[CLIENT_HEADER] as string | undefined);
      res.writeHead(426, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'this server needs humanctl 0.2.0 or newer (wire 2); update it and run the command again' }));
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const t = io({ HUMANCTL_SERVER: url, HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` }, JSON.stringify({ title: 'Build passed on main', blocks: [{ type: 'text', text: 'ok' }] }));
    const code = await run(['post', '-', '--workspace', 'w'], t.io);
    srv.close();
    expect(code).toBe(EXIT.upgrade);
    expect(t.err).toEqual(['humanctl: this server needs humanctl 0.2.0 or newer (wire 2); update it and run the command again']);
    expect(seen[0]).toMatch(/^cli\/\d+\.\d+\.\d+ wire\/\d+$/);
  });
});

describe('ask view', () => {
  it("reads an imported ask's escalation from its details, and defaults to ask", () => {
    const imported = (escalation: string | null) => ({
      kind: 'ask', id: 'old', key: 'ask:mac/w/old', host: 'mac', workspace: 'w', title: 'Old?', summary: 'Keep it?',
      blocks: [{ type: 'choices', question: 'Old?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }, { type: 'blocker', text: 'Old?' }],
      details: { unblocks: null, whyNow: null, ifIgnored: null, reason: null, escalation },
      answer: null, closed: null, origin: {}, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    }) as unknown as Parameters<typeof askView>[0];
    expect(askView(imported('block'))).toMatchObject({ escalation: 'block', status: 'blocked' });
    expect(askView(imported(null))).toMatchObject({ escalation: 'ask' });
  });
});

describe('boards export', () => {
  it('refuses a folder that holds anything with exit 1, as today, and leaves it as it was', async () => {
    const t = io();
    const out = path.join(t.home, 'export');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'notes.md'), '# mine\n');
    expect(await run(['boards', 'export', 'b1', '--out', out], t.io)).toBe(EXIT.failed);
    expect(t.err).toEqual([`${CLI_NAME}: ${out} is not empty; export into a new folder`]);
    expect(fs.readdirSync(out)).toEqual(['notes.md']);
    expect(fs.readFileSync(path.join(out, 'notes.md'), 'utf8')).toBe('# mine\n');
  });
});
