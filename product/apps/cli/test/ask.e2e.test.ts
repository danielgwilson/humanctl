// Today's ask commands on the new CLI, end to end with real processes: the lines today's skill teaches (section 4 of
// .agents/skills/humanctl/SKILL.md), run as written against a throwaway server on an ephemeral loopback port
// with a temp HOME, and the person answering through the page's route. Nothing reads ~/.humanctl or a live server.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

import { CLIENT_HEADER, clientHeader } from '@humanctl/api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-ask-'));
const asks = path.join(home, 'asks');
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
let srv: ChildProcessWithoutNullStreams;
let url = '';

interface AskOut { id: string; status: string; reason?: string; origin: { workspace: string }; response: { recommendedBy: string; options: unknown[] } }
type Run = { status: number | null; out: Record<string, unknown> & { ask?: AskOut }; err: string };
interface ViewOut { needsYou: boolean; title: string; blocks: Array<Record<string, unknown> & { type: string }> }
function cli(args: string[], cwd = home): Run {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd, encoding: 'utf8', timeout: 60_000 });
  let out: Run['out'] = {};
  try { out = JSON.parse(r.stdout) as Run['out']; } catch { /* not JSON */ }
  return { status: r.status, out, err: r.stderr };
}
function cliAsync(args: string[]): Promise<Run> {
  return new Promise((resolve) => {
    const p = spawn(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home });
    let o = ''; let e = '';
    p.stdout.on('data', (b: Buffer) => { o += b.toString(); });
    p.stderr.on('data', (b: Buffer) => { e += b.toString(); });
    p.on('exit', (code) => { let out: Run['out'] = {}; try { out = JSON.parse(o) as Run['out']; } catch { /* */ } resolve({ status: code, out, err: e }); });
  });
}
const view = async (ws: string, id: string): Promise<ViewOut> => (await (await fetch(`${url}/api/posts/agent-box/${ws}/${id}`, { headers: person })).json()) as ViewOut;

beforeAll(async () => {
  fs.mkdirSync(asks);
  fs.writeFileSync(path.join(home, 'report.html'), '<!doctype html><h1>Live updates</h1><p>SSE against the 15 s poll.</p>');
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  const first = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 20_000);
    readline.createInterface({ input: srv.stdout }).once('line', (l) => { clearTimeout(t); resolve(l); });
    srv.once('exit', (code) => reject(new Error(`server exited ${String(code)}`)));
  });
  url = (JSON.parse(first) as { listening: string }).listening;
  expect(url).not.toMatch(/:(4746|4748|4747)$/);
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'agent-box', scopes: ['post', 'answers.read', 'feed.read'] }) });
  env.HUMANCTL_SERVER = url;
  env.HUMANCTL_TOKEN = ((await issued.json()) as { token: string }).token;
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) { const done = new Promise((r) => srv.once('exit', r)); srv.kill('SIGTERM'); await done; }
  fs.rmSync(home, { recursive: true, force: true });
});

// The skill's ask, word for word (SKILL.md:152-158).
const SKILL_ASK = ['ask', 'create', '--workspace', asks,
  '--title', 'Build live updates as a server-sent stream?',
  '--prompt', 'Recommendation: SSE from the server. Updates in about a second; the 15 s poll stays as fallback.',
  '--option', 'build|Build it|I test it headless first', '--option', 'wait|Not yet|Keep the 15 s poll',
  '--recommended', 'build', '--reason', 'no new dependency or vendor',
  '--unblocks', 'live feed and live Discuss', '--attach', 'report.html', '--json'];
const ID = 'build-live-updates-as-a-server-sent-stream';

describe("today's ask commands", () => {
  it('creates the skill\'s ask as a post with a choices block, and get, update, wait and replies work on it', async () => {
    const dry = cli([...SKILL_ASK, '--dry-run']);
    expect(dry.status, dry.err).toBe(0);
    expect(dry.err).toBe('');

    const made = cli(SKILL_ASK);
    expect(made.status, made.err).toBe(0);
    expect(made.err).toBe('');
    expect(made.out).toMatchObject({ ok: true, path: null, hub: { pushed: true, url } });
    expect((made.out.ask as unknown as { artifactIds: string[] }).artifactIds).toHaveLength(1);
    expect(made.out.ask).toMatchObject({
      id: ID, title: 'Build live updates as a server-sent stream?', status: 'open', escalation: 'ask',
      prompt: 'Recommendation: SSE from the server. Updates in about a second; the 15 s poll stays as fallback.',
      reason: 'no new dependency or vendor', unblocks: 'live feed and live Discuss',
      response: { type: 'single-select', recommendedBy: 'agent', options: [
        { id: 'build', label: 'Build it', description: 'I test it headless first', recommended: true },
        { id: 'wait', label: 'Not yet', description: 'Keep the 15 s poll', recommended: false },
      ] },
    });
    // On the server: the choices block (with its why and unblocks) and the report as a page, waiting on the person.
    const ws = String(made.out.ask!.origin.workspace);
    const v = await view(ws, ID);
    expect(v.needsYou).toBe(true);
    // In today's card order: the prompt as the summary, the report under the ask's title, the buttons. The reason and
    // Unblocks ride on the choices block, which the page draws under Details, as today's did.
    expect(v.blocks.map((b) => b.type)).toEqual(['text', 'page', 'choices']);
    expect(v.blocks[0]).toMatchObject({ role: 'summary', text: 'Recommendation: SSE from the server. Updates in about a second; the 15 s poll stays as fallback.' });
    expect(v.blocks[1]).toMatchObject({ title: 'Build live updates as a server-sent stream?' });
    expect(v.blocks[2]).toMatchObject({ recommended: 'build', why: 'no new dependency or vendor', unblocks: 'live feed and live Discuss' });

    // ask get reads the server (no local copy is kept); --workspace names the same ask.
    const got = cli(['ask', 'get', ID, '--workspace', asks, '--json']);
    expect(got.status).toBe(0);
    expect(got.out).toMatchObject({ id: ID, status: 'open', response: { recommendedBy: 'agent' } });

    // update --option drops the recommendation unless it comes again, as today; the report stays attached.
    const up = cli(['ask', 'update', ID, '--workspace', asks, '--option', 'build|Build it|now', '--option', 'wait|Not yet|later', '--option', 'poll|Keep polling|for good', '--json']);
    expect(up.status, up.err).toBe(0);
    // The reason stays, as the choices block's why with no recommendation; the page draws it under Details, as today's.
    expect(up.out.ask).toMatchObject({ response: { recommendedBy: 'implicit' }, reason: 'no new dependency or vendor', unblocks: 'live feed and live Discuss' });
    expect(up.err).toBe('');
    const upView = await view(ws, ID);
    expect(upView.blocks.map((b) => b.type)).toEqual(['text', 'page', 'choices']);
    expect(upView.blocks[2]).not.toHaveProperty('recommended');
    expect(upView.blocks[2]).toMatchObject({ why: 'no new dependency or vendor', unblocks: 'live feed and live Discuss' });
    expect(up.out.ask!.response.options).toHaveLength(3);
    const again = cli(['ask', 'update', ID, '--workspace', asks, '--recommended', 'build', '--reason', 'still no new vendor', '--json']);
    expect(again.out.ask).toMatchObject({ response: { recommendedBy: 'agent' }, reason: 'still no new vendor' });
    expect((await view(ws, ID)).blocks.map((b) => b.type)).toEqual(['text', 'page', 'choices']);

    // get --wait times out as today (exit 3), then hears the person's answer (exit 0).
    const late = cli(['ask', 'get', ID, '--workspace', asks, '--wait', '--timeout', '2', '--json']);
    expect(late.status).toBe(3);
    expect(late.out).toMatchObject({ ok: false, timedOut: true, askId: ID });
    const waiting = cliAsync(['ask', 'get', ID, '--workspace', asks, '--wait', '--json']);
    await new Promise((r) => setTimeout(r, 1500));
    const ans = await fetch(`${url}/api/posts/agent-box/${ws}/${ID}/answer`, { method: 'POST', headers: person, body: JSON.stringify({ choiceId: 'build', note: 'go' }) });
    expect(ans.status).toBe(200);
    const heard = await waiting;
    expect(heard.status, heard.err).toBe(0);
    expect(heard.out).toMatchObject({ ok: true, answer: { choiceId: 'build', note: 'go', via: 'hub', actor: 'human' }, ask: { status: 'answered' } });

    // Editing the post preserves the answer. Running ask create again reopens the question.
    const words = await fetch(`${url}/api/posts/agent-box/${ws}/${ID}/replies`, { method: 'POST', headers: person, body: JSON.stringify({ text: 'ship it before the demo' }) });
    expect(words.status).toBe(200);
    const edited = cli(['posts', 'update', ID, '--workspace', ws, '--summary', 'Recommendation: SSE from the server, now with numbers.', '--json']);
    expect(edited.status, edited.err).toBe(0);
    expect((await view(ws, ID) as unknown as { answer: { choiceId: string } | null }).answer).toMatchObject({ choiceId: 'build' });

    // A new ask with the same ID must wait for a new answer. Without one,
    // get --wait times out with exit code 3.
    const remade = cli(SKILL_ASK);
    expect(remade.status, remade.err).toBe(0);
    expect(remade.err).toBe('');
    expect(remade.out.ask).toMatchObject({ id: ID, status: 'open' });
    expect(remade.out.ask).not.toHaveProperty('response.answer');
    expect(cli(['ask', 'get', ID, '--workspace', asks, '--wait', '--timeout', '2', '--json']).status).toBe(3);
    const reopenedView = await view(ws, ID) as unknown as { needsYou: boolean; answer: unknown; replies: Array<{ text: string }> };
    expect(reopenedView.needsYou).toBe(true);
    expect(reopenedView.answer).toBeNull();
    // Reopening preserves the thread and the original answer in the event log.
    expect(reopenedView.replies.map((r) => r.text)).toContain('ship it before the demo');

    // The skill's replies line: --type ask finds the ask, which is a post now.
    const replies = cli(['posts', 'replies', ID, '--type', 'ask', '--workspace', ws, '--json']);
    expect(replies.status, replies.err).toBe(0);
    expect(replies.out).toMatchObject({ ok: true, id: ID });
  }, 90_000);

  it('closes an ask with the choice it went ahead with, and get --wait then exits 4; list, delete and answer', async () => {
    const base = ['--workspace', asks, '--title', 'Ship the beta on Friday?', '--prompt', 'Friday or next week?', '--option', 'fri|Friday|', '--option', 'next|Next week|'];
    expect(cli(['ask', 'create', ...base, '--recommended', 'fri', '--reason', 'tests pass']).status).toBe(0);
    const listed = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, 'ask', 'list', '--workspace', asks, '--json'], { env, cwd: home, encoding: 'utf8' });
    expect((JSON.parse(listed.stdout) as Array<{ id: string }>).map((a) => a.id)).toContain('ship-the-beta-on-friday');

    const wrong = cli(['ask', 'close', 'ship-the-beta-on-friday', '--workspace', asks, '--proceeded-with', 'monday']);
    expect(wrong.status).toBe(1);
    expect(wrong.err).toMatch(/Choice monday is not an option of ask ship-the-beta-on-friday/);
    const closed = cli(['ask', 'close', 'ship-the-beta-on-friday', '--workspace', asks, '--status', 'withdrawn', '--proceeded-with', 'fri', '--json']);
    expect(closed.status, closed.err).toBe(0);
    expect(closed.out.ask).toMatchObject({ status: 'withdrawn', close: { status: 'withdrawn', proceededWith: 'fri' } });
    const after = cli(['ask', 'get', 'ship-the-beta-on-friday', '--workspace', asks, '--wait', '--json']);
    expect(after.status).toBe(4);
    expect(after.out).toMatchObject({ ok: false, closed: true, status: 'withdrawn' });
    // Made again after the close: open again, and get --wait waits.
    const reopened = cli(['ask', 'create', ...base, '--recommended', 'fri', '--reason', 'tests pass', '--json']);
    expect(reopened.err).toBe('');
    expect(reopened.out.ask).toMatchObject({ id: 'ship-the-beta-on-friday', status: 'open' });
    expect(reopened.out.ask).not.toHaveProperty('close');
    expect(cli(['ask', 'get', 'ship-the-beta-on-friday', '--workspace', asks, '--wait', '--timeout', '2']).status).toBe(3);

    // Explain the review choices a person sees when no options were provided.
    const bare = cli(['ask', 'create', '--workspace', asks, '--title', 'Rename the repo?', '--prompt', 'New name?']);
    expect(bare.status).toBe(0);
    expect(bare.err).toBe('humanctl: ask rename-the-repo: no --option. Offering "Looks good" and "Needs revision". For words only, post a question block.\n'
      + 'humanctl: ask rename-the-repo: no artifact attached; the human will answer from the prompt alone (--attach <file>)\n');
    // A recommendation without a reason still allows a one-tap choice.
    const noWhy = cli(['ask', 'create', '--workspace', asks, '--title', 'Pick a font?', '--prompt', 'Serif or sans?', '--option', 'serif|Serif|', '--option', 'sans|Sans|', '--recommended', 'sans']);
    expect(noWhy.status, noWhy.err).toBe(0);
    expect(noWhy.err).toMatch(/^humanctl: ask pick-a-font: no --reason\. Any option still works in one tap\.\n/);
    expect(noWhy.out.ask).toMatchObject({ response: { recommendedBy: 'agent', options: [{ id: 'serif', recommended: false }, { id: 'sans', recommended: true }] } });
    expect(noWhy.out.ask).not.toHaveProperty('reason');
    // A reason with no recommendation is the choices block's why, with no text line in the body.
    const noRec = cli(['ask', 'create', '--workspace', asks, '--title', 'Pick a color?', '--prompt', 'Blue or green?', '--reason', 'matches the logo', '--unblocks', 'the new logo', '--json']);
    expect(noRec.status, noRec.err).toBe(0);
    expect(noRec.err).toBe('');
    expect(noRec.out.ask).toMatchObject({ reason: 'matches the logo', unblocks: 'the new logo', response: { recommendedBy: 'implicit' } });
    const colors = await view(String(noRec.out.ask!.origin.workspace), 'pick-a-color');
    expect(colors.blocks.map((b) => b.type)).toEqual(['text', 'choices']);
    expect(colors.blocks[1]).toMatchObject({ why: 'matches the logo', unblocks: 'the new logo' });
    expect(colors.blocks[1]).not.toHaveProperty('recommended');

    // A title longer than a page row holds: the ask keeps it, the attached page's row shows its first 120 characters.
    const longTitle = `Should the report ${'really '.repeat(30)}ship?`;
    const titled = cli(['ask', 'create', '--workspace', asks, '--title', longTitle, '--prompt', 'Ship it?', '--attach', 'report.html', '--id', 'long-title', '--json']);
    expect(titled.status, titled.err).toBe(0);
    const titledView = await view(String(titled.out.ask!.origin.workspace), 'long-title');
    expect(titledView.title).toBe(longTitle);
    expect(titledView.blocks.find((b) => b.type === 'page')).toMatchObject({ title: longTitle.slice(0, 120) });

    // Why now and If ignored are choices fields too, and each Details row is cut at today's 300 characters with a line.
    const long = 'x'.repeat(320);
    const rows = cli(['ask', 'create', '--workspace', asks, '--title', 'Pick a size?', '--prompt', 'S or M?', '--reason', long, '--why-now', 'the order closes today', '--if-ignored', 'we ship M', '--json']);
    expect(rows.status, rows.err).toBe(0);
    expect(rows.err).toBe('humanctl: --reason is cut to 300 characters, as today\n');
    expect(rows.out.ask).toMatchObject({ reason: 'x'.repeat(300), whyNow: 'the order closes today', ifIgnored: 'we ship M' });
    const sizes = await view(String(rows.out.ask!.origin.workspace), 'pick-a-size');
    expect(sizes.blocks.map((b) => b.type)).toEqual(['text', 'choices']);
    expect(sizes.blocks[1]).toMatchObject({ why: 'x'.repeat(300), whyNow: 'the order closes today', ifIgnored: 'we ship M' });

    // Deleted, the ask is not found by get, update, close or delete, as today (its local copy was gone); made again, it reopens.
    const gone = cli(['ask', 'delete', 'rename-the-repo', '--workspace', asks, '--json']);
    expect(gone.out).toEqual({ ok: true, deleted: { type: 'ask', id: 'rename-the-repo' }, hub: { configured: true, pushed: true, url } });
    for (const args of [['get', 'rename-the-repo'], ['update', 'rename-the-repo', '--prompt', 'Newer name?'], ['close', 'rename-the-repo'], ['delete', 'rename-the-repo']]) {
      const r = cli(['ask', ...args, '--workspace', asks, '--json']);
      expect(r.status, args.join(' ')).toBe(1);
      expect(r.err).toBe('humanctl: Ask rename-the-repo not found.\n');
    }
    const back = cli(['ask', 'create', '--workspace', asks, '--title', 'Rename the repo?', '--prompt', 'New name?', '--json']);
    expect(back.out.ask).toMatchObject({ id: 'rename-the-repo', status: 'open' });
    expect(cli(['ask', 'get', 'rename-the-repo', '--workspace', asks, '--wait', '--timeout', '2']).status).toBe(3);

    const answer = cli(['ask', 'answer', 'rename-the-repo', '--choice', 'looks-good']);
    expect(answer.status).toBe(2);
    expect(answer.err).toMatch(/ask answer is gone: the person answers on the page/);
  }, 60_000);

  it('reads an ask posted with its reason and Unblocks as text lines, and an update moves them onto the choices block', async () => {
    const probe = cli(['ask', 'create', '--workspace', asks, '--title', 'Find the workspace?', '--prompt', 'Any?', '--json']);
    const ws = String(probe.out.ask!.origin.workspace);
    const put = await fetch(`${url}/api/posts/agent-box/${ws}/old-shape`, {
      method: 'PUT', headers: { authorization: `Bearer ${env.HUMANCTL_TOKEN}`, 'content-type': 'application/json', [CLIENT_HEADER]: clientHeader(), connection: 'close' },
      body: JSON.stringify({ document: { title: 'Old shape?', blocks: [
        { type: 'text', text: 'Keep it?', role: 'summary' },
        { type: 'choices', question: 'Keep it?', options: [{ id: 'looks-good', label: 'Looks good' }, { id: 'revise', label: 'Needs revision' }] },
        { type: 'text', text: 'Unblocks: the old flow' },
        { type: 'text', text: 'Why the default: it was there first' },
      ] } }),
    });
    expect(put.status).toBe(200);
    expect(cli(['ask', 'get', 'old-shape', '--workspace', asks, '--json']).out).toMatchObject({ reason: 'it was there first', unblocks: 'the old flow' });
    const up = cli(['ask', 'update', 'old-shape', '--workspace', asks, '--summary', 'Keep it, still?', '--json']);
    expect(up.status, up.err).toBe(0);
    const v = await view(ws, 'old-shape');
    expect(v.blocks.map((b) => b.type)).toEqual(['text', 'choices']);
    expect(v.blocks[1]).toMatchObject({ why: 'it was there first', unblocks: 'the old flow' });
  }, 60_000);

  it('stops an ask whose --attach cannot go, as a post; --skip-missing asks without it', () => {
    const base = ['--workspace', asks, '--title', 'Which screenshot reads better?', '--prompt', 'Left or right?', '--option', 'l|Left|', '--option', 'r|Right|'];
    const stopped = cli(['ask', 'create', ...base, '--attach', 'nope.png']);
    expect(stopped.status).not.toBe(0);
    expect(stopped.err).toMatch(/cannot read .*nope\.png[\s\S]*nothing was sent\. Fix the path, or add --skip-missing/);
    expect(cli(['ask', 'get', 'which-screenshot-reads-better', '--workspace', asks]).status).not.toBe(0);
    const words = cli(['ask', 'create', ...base, '--attach', 'nope.png', '--skip-missing']);
    expect(words.status, words.err).toBe(0);
    expect(words.err).toMatch(/skipped: cannot read .*nope\.png/);
  });

  it('lists every ask in the workspace, closed ones too, less deleted, in today\'s order; --status blocked keeps escalation ask', () => {
    const dir = path.join(home, 'list-asks');
    fs.mkdirSync(dir);
    const make = (title: string, ...more: string[]): Run => cli(['ask', 'create', '--workspace', dir, '--title', title, '--prompt', `${title}?`, ...more, '--json']);
    expect(make('Open one').status).toBe(0);
    expect(make('Withdrawn one').status).toBe(0);
    expect(make('Deleted one').status).toBe(0);
    const blocked = make('Blocked one', '--status', 'blocked');
    expect(blocked.status, blocked.err).toBe(0);
    // Today set escalation block only with --escalation block (bin/humanctl.ts:393-394).
    expect(blocked.out.ask).toMatchObject({ status: 'blocked', escalation: 'ask' });
    expect(cli(['ask', 'close', 'withdrawn-one', '--workspace', dir, '--json']).status).toBe(0);
    expect(cli(['ask', 'delete', 'deleted-one', '--workspace', dir, '--json']).status).toBe(0);

    const listed = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, 'ask', 'list', '--workspace', dir, '--json'], { env, cwd: home, encoding: 'utf8' });
    expect(listed.status, listed.stderr).toBe(0);
    // Blocked first, then open, then the rest (today's askStatusRank); another workspace's asks are not listed.
    expect((JSON.parse(listed.stdout) as Array<{ id: string; status: string }>).map((a) => [a.id, a.status])).toEqual([
      ['blocked-one', 'blocked'], ['open-one', 'open'], ['withdrawn-one', 'withdrawn'],
    ]);
  }, 60_000);

  it('makes the id from a long title as today (64 characters), and the same title asked again reopens it', async () => {
    const title = 'Should we move the nightly import and the weekly export to the new queue before the December freeze lands, or wait until the January release ships fully';
    expect(title).toHaveLength(152);
    // What today's slugify (bin/cli-util.ts:153) gives for this title.
    const todayId = 'should-we-move-the-nightly-import-and-the-weekly-export-to-the-n';
    const first = cli(['ask', 'create', '--workspace', asks, '--title', title, '--prompt', 'Move it?', '--json']);
    expect(first.status, first.err).toBe(0);
    expect(first.out.ask!.id).toBe(todayId);
    const ws = String(first.out.ask!.origin.workspace);
    const ans = await fetch(`${url}/api/posts/agent-box/${ws}/${todayId}/answer`, { method: 'POST', headers: person, body: JSON.stringify({ choiceId: 'looks-good' }) });
    expect(ans.status).toBe(200);
    const again = cli(['ask', 'create', '--workspace', asks, '--title', title, '--prompt', 'Move it?', '--json']);
    expect(again.status, again.err).toBe(0);
    expect(again.out.ask).toMatchObject({ id: todayId, status: 'open' });
    expect(cli(['ask', 'get', todayId, '--workspace', asks, '--wait', '--timeout', '2']).status).toBe(3);
  }, 60_000);

  it('keeps today\'s --escalation apart from --status: block reports block, and an update without it keeps it', async () => {
    const made = cli(['ask', 'create', '--workspace', asks, '--title', 'Escalate the outage?', '--prompt', 'Page the on-call?', '--escalation', 'block', '--json']);
    expect(made.status, made.err).toBe(0);
    expect(made.out.ask).toMatchObject({ id: 'escalate-the-outage', status: 'blocked', escalation: 'block' });
    const ws = String(made.out.ask!.origin.workspace);
    const v = await view(ws, 'escalate-the-outage');
    expect(v.blocks.find((b) => b.type === 'choices')).toMatchObject({ escalation: 'block' });
    expect(v.blocks.map((b) => b.type)).toContain('blocker');
    expect(cli(['ask', 'get', 'escalate-the-outage', '--workspace', asks, '--json']).out).toMatchObject({ escalation: 'block', status: 'blocked' });
    // An update without --escalation keeps it.
    expect(cli(['ask', 'update', 'escalate-the-outage', '--workspace', asks, '--prompt', 'Page the on-call now?', '--json']).out.ask).toMatchObject({ escalation: 'block', status: 'blocked' });
    // --escalation ask alone leaves the status as it was (today's update, bin/humanctl.ts:464-465).
    const eased = cli(['ask', 'update', 'escalate-the-outage', '--workspace', asks, '--escalation', 'ask', '--json']);
    expect(eased.out.ask).toMatchObject({ escalation: 'ask', status: 'blocked' });
    expect((await view(ws, 'escalate-the-outage')).blocks.find((b) => b.type === 'choices')).not.toHaveProperty('escalation');
    // Then --status open opens it.
    expect(cli(['ask', 'update', 'escalate-the-outage', '--workspace', asks, '--status', 'open', '--json']).out.ask).toMatchObject({ escalation: 'ask', status: 'open' });
  }, 60_000);

  it('update --status open on an ask whose escalation is block opens it and drops the escalation', () => {
    const made = cli(['ask', 'create', '--workspace', asks, '--title', 'Unblock the deploy?', '--prompt', 'Resume the deploy?', '--escalation', 'block', '--json']);
    expect(made.out.ask).toMatchObject({ status: 'blocked', escalation: 'block' });
    expect(cli(['ask', 'update', 'unblock-the-deploy', '--workspace', asks, '--status', 'open', '--json']).out.ask).toMatchObject({ status: 'open', escalation: 'ask' });
  }, 60_000);

  it("prints an answered ask as today's ask in the inbox (item.type ask, \"ask <id>\"), and posts reply --type ask works on it", async () => {
    const dir = path.join(home, 'ask-item');
    fs.mkdirSync(dir, { recursive: true });
    const made = cli(['ask', 'create', '--workspace', dir, '--title', 'Ship the stream?', '--prompt', 'SSE now?', '--option', 'yes|Yes|', '--option', 'no|No|', '--recommended', 'yes', '--reason', 'tests pass', '--id', 'ship-it-now', '--json'], dir);
    expect(made.status, made.err).toBe(0);
    const ws = made.out.ask!.origin.workspace;
    const ans = await fetch(`${url}/api/posts/agent-box/${ws}/ship-it-now/answer`, { method: 'POST', headers: person, body: JSON.stringify({ choiceId: 'yes', note: 'go' }) });
    expect(ans.status).toBe(200);
    // Today's describeChange: "answer on ask <id> (...)" with item.type ask; the server's flag is not printed.
    const ib = cli(['inbox', '--since', '2000-01-01T00:00:00Z'], dir);
    expect(ib.status, ib.err).toBe(0);
    const items = (ib.out as unknown as { items: Array<{ kind: string; item: Record<string, unknown>; line: string }> }).items;
    const answered = items.find((c) => c.kind === 'ask.answer')!;
    expect(answered.item).toEqual({ type: 'ask', host: 'agent-box', workspace: ws, id: 'ship-it-now' });
    expect(answered.line).toMatch(/\bask ship-it-now\b/);
    // A reply addressed to type ask can still reach a question stored as a post.
    const reply = cli(['posts', 'reply', 'ship-it-now', 'On it.', '--type', 'ask', '--workspace', ws], dir);
    expect(reply.status, reply.err).toBe(0);
    expect(((await view(ws, 'ship-it-now')) as unknown as { replies: Array<{ text: string }> }).replies.map((r) => r.text)).toContain('On it.');
  }, 60_000);
});
