// The first working path, end to end, with real processes: the server on an
// ephemeral loopback port with a temp data folder, a person signed in through
// the proxy headers, an agent token used by the CLI, a post and a one-card
// board, a vote and an answer, and the CLI's wait hearing each within 5 s.
// HOME is a temp folder for every process; nothing reads or writes ~/.humanctl
// or contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = fileURLToPathSafe(import.meta.resolve('@humanctl/server/main'));
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

function fileURLToPathSafe(u: string): string { return new URL(u).pathname; }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-e2e-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close gives each of the test's requests its own socket. spawnSync blocks this process's event loop
// while the CLI runs, so fetch's idle-socket timer cannot fire and fetch can reuse a socket just as the server shuts
// it: the server shuts an idle socket after 6 s (Node 24's keepAliveTimeout plus keepAliveTimeoutBuffer), and a
// request sent then fails with UND_ERR_SOCKET "other side closed" between calls.
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };

let srv: ChildProcessWithoutNullStreams;
let url = '';

function cli(args: string[], stdin = ''): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, input: stdin, encoding: 'utf8', timeout: 30_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

// Both wait and posts replies --wait print this only after the server's ready event.
function waitUntilReady(proc: ChildProcessWithoutNullStreams): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let err = '';
    const t = setTimeout(() => { proc.kill(); reject(new Error(`wait never opened its line: ${err}`)); }, 15_000);
    proc.once('error', (e) => { clearTimeout(t); reject(e); });
    const earlyExit = (code: number | null) => {
      clearTimeout(t);
      reject(new Error(`wait exited ${String(code)} before ready: ${err}`));
    };
    proc.once('close', earlyExit);
    proc.stderr.on('data', (b: Buffer) => {
      err += b.toString();
      if (!err.includes('waiting on ')) return;
      clearTimeout(t);
      proc.off('close', earlyExit);
      resolve();
    });
  });
}

function readResult(proc: ChildProcessWithoutNullStreams): Promise<{ out: string; code: number | null }> {
  let out = '';
  proc.stdout.on('data', (b: Buffer) => { out += b.toString(); });
  return new Promise((resolve) => proc.once('close', (code) => resolve({ out, code })));
}

/** Starts a CLI wait and resolves once it says the line is open. */
async function startWait(args: string[]): Promise<{ proc: ChildProcessWithoutNullStreams; lines: AsyncIterableIterator<string>; exited: Promise<number | null> }> {
  const proc = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'wait', ...args], { env, cwd: home });
  const exited = new Promise<number | null>((r) => proc.on('exit', (code) => r(code)));
  await waitUntilReady(proc);
  return { proc, lines: readline.createInterface({ input: proc.stdout })[Symbol.asyncIterator](), exited };
}

beforeAll(async () => {
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  const first = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 20_000);
    readline.createInterface({ input: srv.stdout }).once('line', (l) => { clearTimeout(t); resolve(l); });
    srv.once('exit', (code) => reject(new Error(`server exited ${String(code)}`)));
  });
  url = (JSON.parse(first) as { listening: string }).listening;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(url).not.toMatch(/:(4746|4748)$/);
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) {
    const done = new Promise((r) => srv.once('exit', r));
    srv.kill('SIGTERM');
    await done;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

describe('the slice', () => {
  it('signs in at the proxy, posts with a scoped token, and hears a vote and an answer within seconds', async () => {
    // The person, signed in through the proxy headers, issues a scoped token.
    const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'agent-box', scopes: ['post', 'board.put', 'answers.read'] }) });
    expect(issued.status).toBe(201);
    const { token } = (await issued.json()) as { token: string };

    // The CLI takes the token on stdin and learns its host from the server.
    const cfg = cli(['config', '--server', url, '--token-stdin'], token);
    expect(cfg.status, cfg.err).toBe(0);
    expect(JSON.parse(cfg.out)).toMatchObject({ ok: true, host: 'agent-box', token: `${token.slice(0, 10)}...` });
    expect(cfg.out).not.toContain(token);

    // The agent posts a JSON post document from stdin and a one-card board from a file.
    const doc = { title: 'Ship the search bar?', blocks: [{ type: 'text', text: 'It stays above the keyboard now.' }, { type: 'choices', question: 'Merge it?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }] };
    const post = cli(['post', '-', '--id', 'p1', '--workspace', 'slice'], JSON.stringify(doc));
    expect(post.status, post.err).toBe(0);
    expect(JSON.parse(post.out)).toMatchObject({ ok: true, key: 'post:agent-box/slice/p1', status: 'review', needsYou: true, wait: 'humanctl wait --post p1 --workspace slice' });
    const boardFile = path.join(home, 'board.json');
    fs.writeFileSync(boardFile, JSON.stringify({ meta: { title: 'One card', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it this week' }] }] }] }));
    const board = cli(['boards', 'put', boardFile, '--id', 'b1']);
    expect(board.status, board.err).toBe(0);
    expect(JSON.parse(board.out)).toMatchObject({ ok: true, boardId: 'b1', cards: 1 });

    // The person sees both.
    const feed = (await (await fetch(`${url}/api/feed`, { headers: person })).json()) as { items: { key: string }[] };
    // The board brings its feed card, as today's board put (A10).
    expect(feed.items.map((i) => i.key)).toEqual([`post:agent-box/${path.basename(home).toLowerCase()}-${crypto.createHash('sha1').update(path.resolve(home)).digest('hex').slice(0, 6)}/board-b1`, 'post:agent-box/slice/p1']);
    const seen = (await (await fetch(`${url}/api/boards/b1`, { headers: person })).json()) as { cardList: { id: string; answers: string[] }[] };
    expect(seen.cardList).toMatchObject([{ id: 'c1', answers: ['agree', 'partly', 'disagree'] }]);

    // The agent waits on the card; the person votes; the wait prints the vote.
    const w = await startWait(['--board', 'b1', '--card', 'c1']);
    const t0 = Date.now();
    const vote = await fetch(`${url}/api/boards/b1/votes/c1`, { method: 'PUT', headers: person, body: JSON.stringify({ v: 'agree' }) });
    expect(vote.status).toBe(200);
    const line = await w.lines.next();
    const heard = Date.now() - t0;
    expect(JSON.parse(String(line.value))).toMatchObject({ board: 'b1', card: 'c1', vote: 'agree', voter: 'robin' });
    expect(heard).toBeLessThan(5000);
    expect(await w.exited).toBe(0);

    // The same for the post's question.
    const a = await startWait(['--post', 'p1', '--workspace', 'slice']);
    const t1 = Date.now();
    const answer = await fetch(`${url}/api/posts/agent-box/slice/p1/answer`, { method: 'POST', headers: person, body: JSON.stringify({ choiceId: 'yes', note: 'go' }) });
    expect(answer.status).toBe(200);
    const aLine = await a.lines.next();
    expect(Date.now() - t1).toBeLessThan(5000);
    expect(JSON.parse(String(aLine.value))).toMatchObject({ post: 'post:agent-box/slice/p1', choice: 'yes', note: 'go', voter: 'robin' });
    expect(await a.exited).toBe(0);

    // A wait on something already answered returns at once.
    const again = cli(['wait', '--board', 'b1']);
    expect(again.status).toBe(0);
    expect(JSON.parse(again.out.trim())).toMatchObject({ card: 'c1', vote: 'agree' });

    console.log(`slice: vote heard by the CLI ${heard} ms after the person's request`);
  }, 60_000);

  it('uploads the pictures and pages a post names, and the page reads them', async () => {
    const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'shot-box' }) });
    const { token } = (await issued.json()) as { token: string };
    const env2 = { ...env, HUMANCTL_SERVER: url, HUMANCTL_TOKEN: token };
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(home, 'shot.png'), png);
    fs.writeFileSync(path.join(home, 'report.html'), '<!doctype html><p>report</p>');
    const doc = { title: 'The search bar, on the phone', blocks: [{ type: 'image', path: 'shot.png', caption: 'Phone' }, { type: 'text', text: 'Details are in the report.' }] };
    const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, 'post', '-', '--id', 'p-shot', '--workspace', 'w', '--attach', 'report.html'], { env: env2, cwd: home, input: JSON.stringify(doc), encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, uploaded: [{ artifact: 'p-shot-1.png', bytes: png.length }, { artifact: 'p-shot-2.html' }] });
    const view = (await (await fetch(`${url}/api/posts/shot-box/w/p-shot`, { headers: person })).json()) as { blocks: unknown[]; media: unknown[] };
    expect(view.blocks).toEqual([{ type: 'image', path: 'p-shot-1.png', caption: 'Phone' }, { type: 'text', text: 'Details are in the report.' }, { type: 'page', path: 'p-shot-2.html', title: 'report' }]);
    expect(view.media).toEqual([{ id: 'p-shot-1.png', type: 'image', title: 'shot.png', w: 1, h: 1 }, { id: 'p-shot-2.html', type: 'html', title: 'report.html', w: null, h: null }]);
    const file = await fetch(`${url}/api/files/shot-box/w/p-shot-1.png`, { headers: person });
    expect(Buffer.from(await file.arrayBuffer()).equals(png)).toBe(true);
    const page = await fetch(`${url}/api/files/shot-box/w/p-shot-2.html`, { headers: person });
    expect(page.headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts/);
  }, 30_000);

  it('replies, closes, follows, reads the inbox and exports a board, as today\'s commands', async () => {
    const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'loop-box', scopes: ['post', 'board.put', 'answers.read', 'feed.read'] }) });
    const { token } = (await issued.json()) as { token: string };
    const env2 = { ...env, HUMANCTL_SERVER: url, HUMANCTL_TOKEN: token };
    const run2 = (args: string[], input = '') => spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env: env2, cwd: home, input, encoding: 'utf8', timeout: 30_000 });
    const doc = { title: 'Merge the search bar change?', blocks: [{ type: 'choices', question: 'Merge it?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }] };
    expect(run2(['post', '-', '--id', 'q1', '--workspace', 'loop', '--json'], JSON.stringify(doc)).status).toBe(0);

    // The agent follows the stream; the person answers and replies; follow prints the answer with its words.
    const follow = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'feed', 'follow', '--once', '--timeout', '20'], { env: env2, cwd: home });
    const followed = new Promise<string>((resolve) => { let out = ''; follow.stdout.on('data', (b: Buffer) => { out += b.toString(); }); follow.on('exit', () => resolve(out)); });
    await new Promise((r) => setTimeout(r, 1500));
    await fetch(`${url}/api/posts/loop-box/loop/q1/answer`, { method: 'POST', headers: person, body: JSON.stringify({ choiceId: 'no', note: 'wait for the review' }) });
    const line = JSON.parse((await followed).trim()) as Record<string, unknown>;
    expect(line).toMatchObject({ event: 'change', kind: 'ask.answer', human: true, choice: 'no', text: 'wait for the review', item: { host: 'loop-box', workspace: 'loop', id: 'q1' } });

    // The agent replies in the thread and waits for the person's reply.
    const r = run2(['posts', 'reply', 'q1', 'Holding until the review is in', '--workspace', 'loop', '--agent', 'Claude']);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, reply: { from: 'agent', name: 'Claude' } });
    const waitReply = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'posts', 'replies', 'q1', '--workspace', 'loop', '--wait', '--timeout', '20'], { env: env2, cwd: home });
    const replyOut = readResult(waitReply);
    // Without --after, the wait starts at the latest reply when the stream opens.
    await waitUntilReady(waitReply);
    const written = await fetch(`${url}/api/posts/loop-box/loop/q1/replies`, { method: 'POST', headers: person, body: JSON.stringify({ text: 'review is in' }) });
    expect(written.status).toBe(200);
    const { reply } = await written.json() as { reply: { replyId: string } };
    const got = await replyOut;
    expect(got.code).toBe(0);
    expect(JSON.parse(got.out)).toMatchObject({ ok: true, replies: [{ replyId: reply.replyId, from: 'human', text: 'review is in' }] });

    // A second question, withdrawn while the agent waits: the wait ends with exit 4.
    expect(run2(['post', '-', '--id', 'q2', '--workspace', 'loop'], JSON.stringify(doc)).status).toBe(0);
    const w = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'wait', '--post', 'q2', '--workspace', 'loop'], { env: env2, cwd: home });
    const wDone = readResult(w);
    await waitUntilReady(w);
    const closed = run2(['posts', 'close', 'q2', '--workspace', 'loop', '--note', 'not needed']);
    expect(JSON.parse(closed.stdout)).toMatchObject({ ok: true, needsYou: false, closed: { status: 'withdrawn', note: 'not needed' } });
    const wr = await wDone;
    expect(wr.code).toBe(4);
    expect(JSON.parse(wr.out.trim())).toMatchObject({ closed: { status: 'withdrawn' } });
    const timedOut = run2(['wait', '--post', 'q1', '--workspace', 'nowhere', '--timeout', '1']);
    expect(timedOut.status).toBe(1); // no such post: a refusal, exit 1

    // The inbox lists the answer and the reply for this folder's items; --mark-read empties it.
    const ib = run2(['inbox', '--since', '2000-01-01T00:00:00Z']);
    const inbox = JSON.parse(ib.stdout) as { items: { kind: string }[]; elsewhereCount: number };
    expect(inbox.items).toEqual([]);
    expect(inbox.elsewhereCount).toBeGreaterThan(0);
    const all = JSON.parse(run2(['inbox', '--since', '2000-01-01T00:00:00Z', '--all']).stdout) as { elsewhere: { kind: string; line: string; item: Record<string, unknown> }[] };
    // Today's kind names (CLI parity): ask.answer and reply. q1 has a choices block, so its item is today's ask.
    expect(all.elsewhere.map((c) => c.kind)).toEqual(['ask.answer', 'reply']);
    // The line identifies the same ask in both supported formats.
    expect(all.elsewhere[0]!.line).toMatch(/^(answer on|you answered) ask q1\b.*wait for the review$/);
    expect(all.elsewhere.map((c) => c.item)).toEqual([0, 1].map(() => ({ type: 'ask', host: expect.any(String), workspace: expect.any(String), id: 'q1' })));

    // A board and its votes exported to disk.
    fs.writeFileSync(path.join(home, 'b2.json'), JSON.stringify({ meta: { title: 'Two cards', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it' }, { id: 'c2', n: 2, title: 'Wait a day' }] }] }] }));
    expect(run2(['boards', 'put', 'b2.json', '--id', 'b2', '--agent', 'Claude', '--repo', 'kiln', '--title', 'Two cards to call']).status).toBe(0);
    // The put carries where the board came from (A52): the repo gives its tile the project's color; --title takes the
    // place of the board's own; the feed card is keyed by this folder's workspace, as today's put.
    const b2 = (await (await fetch(`${url}/api/boards/b2`, { headers: person })).json()) as { project: string | null; title: string };
    expect(b2).toMatchObject({ project: 'kiln', title: 'Two cards to call' });
    const cards = ((await (await fetch(`${url}/api/feed`, { headers: person })).json()) as { items: { key: string; title: string }[] }).items.filter((p) => p.key.endsWith('/board-b2'));
    expect(cards).toHaveLength(1);
    expect(cards[0]!.key).toMatch(new RegExp(`^post:loop-box/${path.basename(home).toLowerCase()}-[0-9a-f]{6}/board-b2$`));
    expect(cards[0]!.title).toBe('Two cards to call');
    await fetch(`${url}/api/boards/b2/votes/c2`, { method: 'PUT', headers: person, body: JSON.stringify({ v: 'disagree' }) });
    const ex = run2(['boards', 'export', 'b2', '--out', 'b2-export']);
    expect(ex.status, ex.stderr).toBe(0);
    expect(JSON.parse(ex.stdout)).toMatchObject({ ok: true, voters: ['robin'] });
    const vote = JSON.parse(fs.readFileSync(path.join(home, 'b2-export', 'snap', 'robin', 'votes', 'c2.json'), 'utf8')) as { data: { v: string } };
    expect(vote.data.v).toBe('disagree');
    expect(fs.readFileSync(path.join(home, 'b2-export', 'index.html'), 'utf8')).toMatch(/<script id="board-data" type="application\/json">\{"meta":\{"title":"Two cards to call"/);
    // A folder that holds anything is refused with exit 1, as today (lib/hub.ts:451), and left as it was.
    expect(run2(['boards', 'export', 'b2', '--out', 'b2-export']).status).toBe(1);
    // The agent seals its predictions with odds (C4).
    const sealed = run2(['boards', 'predict', 'b2', '-'], JSON.stringify([{ cardId: 'c1', odds: { agree: 0.7, partly: 0.2, disagree: 0.1 }, why: 'the user requested it' }]));
    expect(JSON.parse(sealed.stdout)).toMatchObject({ ok: true, boardId: 'b2', sealed: 1 });
    expect(run2(['boards', 'predict', 'b2', '-'], JSON.stringify([{ cardId: 'c1' }])).status).toBe(2);
    expect(JSON.parse(run2(['boards', 'list']).stdout)).toMatchObject({ ok: true });
    // boards score reads the profile across this host's boards, with today's lines.
    const score = JSON.parse(run2(['boards', 'score']).stdout) as { ok: boolean; profile: { you: { voted: number } }; lines: string[] };
    expect(score.ok).toBe(true);
    expect(score.profile.you.voted).toBeGreaterThan(0);
    const you = (score.profile as unknown as { you: { voted: number; boardsVoted: number; boards: number } }).you;
    expect(score.lines[0]).toMatch(new RegExp(`^you +${you.voted} cards answered on ${you.boardsVoted} of ${you.boards} boards,`));
    expect(score.lines).toContain('boards');
    // One board's score, as today's boards score <id> [--cards] (GET /api/boards/{id}/score).
    const one = JSON.parse(run2(['boards', 'score', 'b2', '--cards']).stdout) as { ok: boolean; score: { id: string; cards: number; list: { id: string }[] }; lines: string[] };
    expect([one.ok, one.score.id, one.score.cards, one.score.list.map((c) => c.id)]).toEqual([true, 'b2', 2, ['c1', 'c2']]);
    expect(one.lines[0]).toBe('Two cards to call (b2), built by Claude');
    expect(one.lines[1]).toMatch(/^ {2}you {10}1 of 2 cards answered, /);
    expect(one.lines.at(-1)).toMatch(/^ {4}#2 {4}disagree +Wait a day$/);
    expect(run2(['boards', 'score', '--cards']).status).toBe(2);
    // Up next, as today's boards queue (apps/server test/taste-queue.test.ts): b2 has one card left.
    const queue = run2(['boards', 'queue']);
    expect(queue.status, queue.stderr).toBe(0);
    expect((JSON.parse(queue.stdout) as { queue: Array<{ id: string; waiting: number }> }).queue.find((q) => q.id === 'b2')).toMatchObject({ waiting: 1 });

    // taste export: the raw reactions across boards, filtered by project, agent and date (apps/server test/taste-export.test.ts).
    const tx = run2(['taste', 'export', '--project', 'kiln', '--since', '2000-01-01']);
    expect(tx.status, tx.stderr).toBe(0);
    const exported = JSON.parse(tx.stdout) as { ok: boolean; boards: number; reactions: Array<{ kind: string; boardId: string; cardId: string; value: unknown; card: { title: string } | null }> };
    expect([exported.ok, exported.boards]).toEqual([true, 1]);
    expect(exported.reactions.map((x) => [x.kind, x.boardId, x.cardId, x.value, x.card?.title])).toContainEqual(['vote', 'b2', 'c2', 'disagree', 'Wait a day']);
    expect(JSON.parse(run2(['taste', 'export', '--project', 'no-such-project']).stdout)).toMatchObject({ ok: true, boards: 0, reactions: [] });
    expect(run2(['taste', 'export', '--since', 'last tuesday']).status).toBe(2);
    expect(run2(['taste', 'score']).status).toBe(2);

    // The agent pins and snoozes its own post, and lists the marks, as today's humanctl pin | snooze | marks.
    expect(JSON.parse(run2(['pin', 'q1', '--workspace', 'loop']).stdout)).toMatchObject({ ok: true, pinnedAt: expect.any(String) });
    expect(JSON.parse(run2(['snooze', 'q1', '--workspace', 'loop', '--until', '2h']).stdout)).toMatchObject({ ok: true, snoozedUntil: expect.any(String) });
    expect(run2(['snooze', 'q1', '--workspace', 'loop']).status).toBe(2);
    const marks = JSON.parse(run2(['marks']).stdout) as { marks: { pinned: { id: string }[]; snoozed: { id: string }[]; saved: unknown[] } };
    expect([marks.marks.pinned.map((x) => x.id), marks.marks.snoozed.map((x) => x.id), marks.marks.saved]).toEqual([['q1'], ['q1'], []]);
    expect(JSON.parse(run2(['unpin', 'q1', '--workspace', 'loop']).stdout)).toMatchObject({ pinnedAt: null });
    // Another host's post is refused.
    expect(run2(['save', 'p1', '--workspace', 'slice']).status).toBe(1);

    // doctor reaches the server, knows the token's host, and hears the stream's hello.
    const doctor = run2(['doctor']);
    const checks = (JSON.parse(doctor.stdout) as { checks: { name: string; ok: boolean; detail: string }[] }).checks;
    expect(checks.filter((c) => ['config', 'reach', 'token', 'stream'].includes(c.name)).map((c) => [c.name, c.ok])).toEqual([['config', true], ['reach', true], ['token', true], ['stream', true]]);
    expect(checks.find((c) => c.name === 'token')!.detail).toMatch(/loop-box/);
  }, 90_000);

  it('keeps the token to its scopes and host', async () => {
    const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'reader-box', scopes: ['answers.read'] }) });
    const { token } = (await issued.json()) as { token: string };
    const env2 = { ...env, HUMANCTL_SERVER: url, HUMANCTL_TOKEN: token };
    const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, 'post', '-', '--workspace', 'w'], { env: env2, encoding: 'utf8', input: JSON.stringify({ title: 'Not allowed here', blocks: [{ type: 'text', text: 'x' }] }) });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/lacks the scope post/);
    const w = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, 'wait', '--board', 'b1', '--timeout', '2'], { env: env2, encoding: 'utf8' });
    expect(w.status).toBe(1);
    expect(w.stderr).toMatch(/writes and reads as host reader-box/);
  }, 30_000);

  it('points reviews and blockers at the thread and sends text questions to an answer wait', async () => {
    const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'club' }) });
    const { token } = (await issued.json()) as { token: string };
    const extra = { ...env, HUMANCTL_SERVER: url, HUMANCTL_TOKEN: token };
    for (const type of ['review', 'blocker', 'question']) {
      const input = JSON.stringify({ title: 'Saturday', blocks: [{ type, text: 'Who should greet visitors?' }] });
      const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, 'post', '-', '--workspace', 'event', '--id', type], { env: extra, cwd: home, input, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject(type === 'question' ? { wait: 'humanctl wait --post question --workspace event' }
        : { wait: null, read: `humanctl posts get post:club/event/${type}` });
    }
  });
});
