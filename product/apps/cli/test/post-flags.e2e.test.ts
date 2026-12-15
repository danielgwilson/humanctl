// Today's post flags through real processes: the commands today's skill tells agents to run
// (.agents/skills/humanctl/SKILL.md), sent by the CLI to a server on an ephemeral loopback port with a
// temp data folder. The folder starts from a small copy of today's store, imported, so posts update is checked on a
// post that came from today: its summary column, and a picture whose artifact id has no file extension, which the
// updated post keeps by that id.
// HOME is a temp folder for every process; nothing reads or writes ~/.humanctl or contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import readline from 'node:readline';

import { PNG as Png } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { workspaceFor } from '../src/origin.ts';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const DIFF = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-flags-e2e-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer.
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
const ws = workspaceFor(home);

let srv: ChildProcessWithoutNullStreams;
let url = '';

const cli = (args: string[], input = '') => spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, input, encoding: 'utf8', timeout: 30_000 });
type View = { title: string; summary: string | null; status: string; needsYou: boolean; blocks: Record<string, unknown>[]; origin?: Record<string, unknown> };
async function get(id: string, workspace = ws): Promise<View> {
  const r = await fetch(`${url}/api/posts/flag-box/${workspace}/${id}?hidden=1`, { headers: person });
  expect(r.status, id).toBe(200);
  return (await r.json()) as View;
}

/** A small copy of today's store: one picture artifact and one review post that shows it, on host flag-box. */
function todaysStore(dir: string): string {
  const store = path.join(dir, 'store');
  const origin = { host: 'flag-box', workspace: 'imp', harness: 'claude', session: 's1' };
  const at = (m: number): string => new Date(Date.UTC(2026, 11, 1, 10, m)).toISOString();
  const lines = [
    { kind: 'artifact.put', id: 'old-1', ts: at(1), origin, payload: { manifest: { id: 'old-1', title: 'shot.png', kind: 'image', render: { type: 'image', entry: 'media.png', w: 1, h: 1 } } } },
    { kind: 'post', id: 'old-post', ts: at(2), origin, payload: { id: 'old-post', title: 'Imported post', summary: 'Old words', status: 'review', media: [{ artifact: 'old-1' }], link: { url: 'https://example.test/pr/1', label: 'PR' } } },
    { kind: 'ask.upsert', id: 'old-ask', ts: at(3), origin, payload: { id: 'old-ask', title: 'Pick one', prompt: 'Which?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] } },
  ];
  fs.mkdirSync(path.join(store, 'artifacts', 'flag-box', 'imp', 'old-1'), { recursive: true });
  fs.writeFileSync(path.join(store, 'ingest.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  fs.writeFileSync(path.join(store, 'artifacts', 'flag-box', 'imp', 'old-1', 'media.png'), PNG);
  return store;
}

beforeAll(async () => {
  const owner = ['--owner-email', 'owner@example.test', '--owner-name', 'Robin'];
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, ...owner], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  const imp = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'import', '--data', data, '--from', todaysStore(home), ...owner], { env, encoding: 'utf8' });
  expect(imp.status, `${imp.stdout}\n${imp.stderr}`).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  const first = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 20_000);
    readline.createInterface({ input: srv.stdout }).once('line', (l) => { clearTimeout(t); resolve(l); });
    srv.once('exit', (code) => reject(new Error(`server exited ${String(code)}`)));
  });
  url = (JSON.parse(first) as { listening: string }).listening;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'flag-box', scopes: ['post', 'board.put', 'answers.read', 'feed.read'] }) });
  const { token } = (await issued.json()) as { token: string };
  expect(cli(['config', '--server', url, '--token-stdin'], token).status).toBe(0);
  fs.writeFileSync(path.join(home, 'shot-390px.png'), PNG);
}, 60_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) {
    const done = new Promise((r) => srv.once('exit', r));
    srv.kill('SIGTERM');
    await done;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

/** The CLI run without blocking this process, for a test that serves the CLI a web address from here. */
function cliAsync(args: string[], more: Record<string, string> = {}): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env: { ...env, ...(process.env.HUMANCTL_CHROME ? { HUMANCTL_CHROME: process.env.HUMANCTL_CHROME } : {}), ...more }, cwd: home });
    let stdout = ''; let stderr = '';
    p.stdout.on('data', (b: Buffer) => { stdout += b.toString(); });
    p.stderr.on('data', (b: Buffer) => { stderr += b.toString(); });
    p.on('exit', (status) => resolve({ status, stdout, stderr }));
  });
}

/** A phone capture's size, 1170 x 2532, of noise: well over 4 MB as a PNG, as an 8.9 MB capture was. */
function bigPng(file: string): number {
  const png = new Png({ width: 1170, height: 2532 });
  const bytes = crypto.randomBytes(png.data.length);
  for (let i = 0; i < png.data.length; i += 4) { png.data[i] = bytes[i]!; png.data[i + 1] = bytes[i + 1]!; png.data[i + 2] = bytes[i + 2]!; png.data[i + 3] = 255; }
  const out = Png.sync.write(png);
  fs.writeFileSync(file, out);
  return out.length;
}

const MB = 1024 * 1024;

/** A 2 x 2 GIF of `frames` frames, padded with a comment block of `pad` bytes (browsers skip it) to make it big. */
function gif(frames: number, pad: number): Buffer {
  const out: number[] = [...Buffer.from('GIF89a'), 2, 0, 2, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255];
  // Each pixel as clear code 4, then the colour, so the codes stay 3 bits; then end code 5.
  const codes = [4, 0, 4, 0, 4, 0, 4, 0, 5];
  for (let f = 0; f < frames; f += 1) {
    const lzw: number[] = []; let acc = 0; let n = 0;
    for (const c of codes.map((c) => (c === 0 ? f % 2 : c))) { acc |= c << n; n += 3; while (n >= 8) { lzw.push(acc & 255); acc >>= 8; n -= 8; } }
    if (n) lzw.push(acc);
    out.push(0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, lzw.length, ...lzw, 0);
  }
  const body = Buffer.from(out);
  const blocks: Buffer[] = [Buffer.from([0x21, 0xfe])];
  for (let left = pad; left > 0; left -= 255) { const k = Math.min(255, left); blocks.push(Buffer.from([k]), Buffer.alloc(k, 0x61)); }
  blocks.push(Buffer.from([0, 0x3b]));
  return Buffer.concat([body, ...blocks]);
}

/** A web server on a loopback port for --attach addresses; `sent` counts the bytes each answer wrote. */
async function site(answer: (req: http.IncomingMessage, res: http.ServerResponse, count: (n: number) => void) => void) {
  const sent: Record<string, number> = {};
  const server = http.createServer((req, res) => answer(req, res, (n) => { sent[req.url!] = (sent[req.url!] ?? 0) + n; }));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    at: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    sent,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}

describe('a picture or chart is not lost or refused', () => {
  it('sends a picture over 4 MB as a JPEG drawn to fit', async () => {
    const size = bigPng(path.join(home, 'big.png'));
    expect(size).toBeGreaterThan(4 * 1024 * 1024);
    const r = await cliAsync(['post', 'The phone capture, full size', '--id', 'big-cap', '--attach', 'big.png']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/big\.png is \d+\.\d MB, over a post's 4 MB; it goes as a \d+\.\d MB JPEG, \d+ x \d+/);
    const out = JSON.parse(r.stdout) as { uploaded: { artifact: string; bytes: number }[] };
    expect(out.uploaded).toHaveLength(1);
    expect(out.uploaded[0]!.artifact).toBe('big-cap-1.jpg');
    expect(out.uploaded[0]!.bytes).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect((await get('big-cap')).blocks).toEqual([{ type: 'image', path: 'big-cap-1.jpg' }]);
    const f = await fetch(`${url}/api/files/flag-box/${ws}/big-cap-1.jpg`, { headers: person });
    expect(f.status).toBe(200);
    expect(f.headers.get('content-type')).toMatch(/^image\/jpeg/);
  }, 120_000);

  it('stops a post whose --attach cannot go; --skip-missing posts the words', async () => {
    const r = cli(['post', 'Screenshot attached', '--id', 'missing-shot', '--attach', 'nope.png']);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/cannot read .*nope\.png[\s\S]*nothing was sent\. Fix the path, or add --skip-missing/);
    expect((await fetch(`${url}/api/posts/flag-box/${ws}/missing-shot`, { headers: person })).status).toBe(404);
    const k = cli(['post', 'Nightly words', '--id', 'skip-shot', '--summary', 'The run finished.', '--attach', 'nope.png', '--skip-missing']);
    expect(k.status, k.stderr).toBe(0);
    expect(k.stderr).toMatch(/skipped: cannot read .*nope\.png/);
    expect((await get('skip-shot')).blocks).toEqual([{ type: 'text', text: 'The run finished.', role: 'summary' }]);
  }, 60_000);

  it('fetches a picture at a web address, and refuses a page there with the command that takes its picture', async () => {
    const site = http.createServer((req, res) => {
      if (req.url === '/after.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); return; }
      if (req.url === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<p>x</p>'); return; }
      res.writeHead(404); res.end();
    });
    await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
    const at = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
    try {
      const r = await cliAsync(['post', 'After the fix', '--id', 'from-url', '--attach', `${at}/after.png`]);
      expect(r.status, r.stderr).toBe(0);
      expect((JSON.parse(r.stdout) as { uploaded: { artifact: string }[] }).uploaded.map((u) => u.artifact)).toEqual(['from-url-1.png']);
      expect((await get('from-url')).blocks).toEqual([{ type: 'image', path: 'from-url-1.png' }]);
      const page = await cliAsync(['post', 'A page', '--attach', `${at}/page`]);
      expect(page.status).toBe(1);
      expect(page.stderr).toMatch(/is text\/html, not a picture\. For a web page, take a picture of it with humanctl shot/);
      const gone = await cliAsync(['post', 'Gone', '--attach', `${at}/gone.png`]);
      expect(gone.status).toBe(1);
      expect(gone.stderr).toMatch(/the address answered 404/);
    } finally {
      await new Promise((done) => site.close(done));
    }
  }, 60_000);

  it('says when a picture made to fit stops moving or loses its see-through parts', async () => {
    fs.writeFileSync(path.join(home, 'moving.gif'), gif(2, 5 * MB));
    const clear = new Png({ width: 1000, height: 1200 });
    crypto.randomFillSync(clear.data);
    fs.writeFileSync(path.join(home, 'clear.png'), Png.sync.write(clear));
    expect(fs.statSync(path.join(home, 'clear.png')).size).toBeGreaterThan(4 * MB);
    const r = await cliAsync(['post', 'Two pictures made to fit', '--id', 'fit-lost', '--attach', 'moving.gif', '--attach', 'clear.png']);
    expect(r.status, r.stderr).toBe(0);
    const lines = r.stderr.split('\n');
    expect(lines.find((l) => l.includes('moving.gif is'))).toMatch(/goes as a 1 KB JPEG, 2 x 2; it no longer moves \(its first frame\)$/);
    expect(lines.find((l) => l.includes('clear.png is'))).toMatch(/JPEG, \d+ x \d+( \(from 1000 x 1200\))?; its see-through parts are white$/);
    expect((await get('fit-lost')).blocks).toEqual([{ type: 'images', paths: ['fit-lost-1.jpg', 'fit-lost-2.jpg'] }]);
  }, 120_000);

  it('refuses a picture over 32 MB at a web address without reading it all, and removes what it fetched', async () => {
    const tmp = path.join(home, 'tmp-attach');
    fs.mkdirSync(tmp, { recursive: true });
    const web = await site((req, res, count) => {
      if (req.url === '/after.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); count(PNG.length); return; }
      if (req.url === '/declared.png') {
        // Says 40 MB, sends 64 KB and waits: a refusal on the length alone ends well before the 20 s limit.
        res.writeHead(200, { 'content-type': 'image/png', 'content-length': String(40 * MB) });
        res.write(Buffer.alloc(64 * 1024)); count(64 * 1024);
        return;
      }
      // No length: 1 MB at a time up to 96 MB, as fast as the reader takes it, until it hangs up.
      res.writeHead(200, { 'content-type': 'image/png' });
      const chunk = Buffer.alloc(MB);
      let left = 96;
      const more = (): void => { while (left > 0 && !res.destroyed) { left -= 1; count(MB); if (!res.write(chunk)) { res.once('drain', more); return; } } if (left === 0) res.end(); };
      res.on('close', () => { left = 0; });
      more();
    });
    try {
      const t0 = Date.now();
      const declared = await cliAsync(['post', 'Declared too big', '--attach', `${web.at}/declared.png`], { TMPDIR: tmp });
      expect(declared.status).toBe(1);
      expect(declared.stderr).toMatch(/declared\.png is 41943040 bytes; a picture to attach is at most 33554432/);
      expect(Date.now() - t0).toBeLessThan(10_000);
      const endless = await cliAsync(['post', 'Streams too much', '--attach', `${web.at}/endless.png`], { TMPDIR: tmp });
      expect(endless.status).toBe(1);
      expect(endless.stderr).toMatch(/endless\.png is over 33554432 bytes; a picture to attach is at most 33554432/);
      // The read stopped at 32 MB: what the server got out is that plus what the sockets held, far from 96 MB.
      expect(web.sent['/endless.png']).toBeLessThan(48 * MB);
      // A fetched picture's folder goes when the command ends, sent or refused.
      const sentOk = await cliAsync(['post', 'Fetched and sent', '--id', 'fetched-ok', '--attach', `${web.at}/after.png`], { TMPDIR: tmp });
      expect(sentOk.status, sentOk.stderr).toBe(0);
      const refused = await cliAsync(['post', 'Fetched then refused', '--attach', `${web.at}/after.png`, '--attach', 'nope.png'], { TMPDIR: tmp });
      expect(refused.status).toBe(1);
      expect(web.sent['/after.png']).toBe(2 * PNG.length);
      expect(fs.readdirSync(tmp).filter((d) => d.startsWith('humanctl-attach-'))).toEqual([]);
    } finally {
      await web.close();
    }
  }, 90_000);

  it('removes a fetched picture on Ctrl-C or a kill mid-download, and exits 130 or 143', async () => {
    const tmp = path.join(home, 'tmp-signal');
    fs.mkdirSync(tmp, { recursive: true });
    let hung = (): void => undefined;
    const web = await site((req, res) => {
      if (req.url === '/first.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); return; }
      // Sends a little and waits: the CLI is mid-download here, with the first picture's folder already made.
      res.writeHead(200, { 'content-type': 'image/png' });
      res.write(Buffer.alloc(1024));
      hung();
    });
    const folders = (): string[] => fs.readdirSync(tmp).filter((d) => d.startsWith('humanctl-attach-'));
    try {
      for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
        const reached = new Promise<void>((done) => { hung = done; });
        const p = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'post', 'Stopped mid-download', '--attach', `${web.at}/first.png`, '--attach', `${web.at}/hang.png`], { env: { ...env, TMPDIR: tmp }, cwd: home });
        const exited = new Promise<number | null>((done) => p.on('exit', (c) => done(c)));
        await reached;
        expect(folders()).toHaveLength(1);
        p.kill(sig);
        expect(await exited, sig).toBe(code);
        expect(folders(), sig).toEqual([]);
      }
    } finally {
      await web.close();
    }
  }, 60_000);

  it('keeps a chart that drops under zero', async () => {
    const r = cli(['post', 'Errors against the day before', '--id', 'err-change', '--chart', 'errors vs the day before|3,-2,5|Mon,Tue,Wed']);
    expect(r.status, r.stderr).toBe(0);
    expect((await get('err-change')).blocks).toEqual([{ type: 'chart', unit: 'errors vs the day before', values: [3, -2, 5], labels: ['Mon', 'Tue', 'Wed'] }]);
  }, 30_000);
});

describe("today's post flags against a real server", () => {
  it('posts the skill\'s example and updates only its summary', async () => {
    const r = cli(['post', 'Taste boards open as a swipe board on a phone', '--id', 'phone-board',
      '--summary', 'Swipe right for Love, left for No, up for Maybe. The name board runs on it now. Not tested on a real iPhone yet.',
      '--attach', 'shot-390px.png', '--link', 'https://github.com/o/r/pull/75|#75', '--repo', 'skills', '--agent', 'Claude Code']);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, id: 'phone-board', status: 'fyi', needsYou: false, uploaded: [{ artifact: 'phone-board-1.png' }] });
    const before = await get('phone-board');
    expect(before.blocks.map((b) => b.type)).toEqual(['text', 'image', 'link']);
    const u = cli(['posts', 'update', 'phone-board', '--summary', 'Merged and live.']);
    expect(u.status, u.stderr).toBe(0);
    const after = await get('phone-board');
    expect(after.title).toBe('Taste boards open as a swipe board on a phone');
    expect(after.blocks).toEqual([{ type: 'text', text: 'Merged and live.', role: 'summary' }, before.blocks[1], before.blocks[2]]);
  }, 60_000);

  it('never loses a field an update did not name', async () => {
    expect(cli(['post', 'Body first', '--id', 'body-first', '--body', 'The long part.']).status).toBe(0);
    expect(cli(['posts', 'update', 'body-first', '--summary', 'Now a summary.']).status).toBe(0);
    expect((await get('body-first')).blocks).toEqual([{ type: 'text', text: 'Now a summary.', role: 'summary' }, { type: 'text', text: 'The long part.', role: 'body' }]);
    expect(cli(['post', 'Summary first', '--id', 'summary-first', '--summary', 'The short part.']).status).toBe(0);
    expect(cli(['posts', 'update', 'summary-first', '--body', 'Now a body.']).status).toBe(0);
    expect((await get('summary-first')).blocks).toEqual([{ type: 'text', text: 'The short part.', role: 'summary' }, { type: 'text', text: 'Now a body.', role: 'body' }]);
    // A link today's server would have left out keeps the one the post had, with a line; the update goes on.
    const bad = cli(['posts', 'update', 'phone-board', '--link', 'example.com', '--check', 'npm test|50 passed']);
    expect(bad.status, bad.stderr).toBe(0);
    expect(bad.stderr).toMatch(/left out --link "example\.com": it is not an http\(s\) address; the post goes on without it/);
    expect((await get('phone-board')).blocks.map((b) => b.type)).toEqual(['text', 'image', 'check', 'link']);
  }, 60_000);

  it('takes --status done on every post today\'s update took: a board card, a question post and an ask', async () => {
    // A board's feed card: today's update changed its fields and kept its board.
    fs.writeFileSync(path.join(home, 'bx.json'), JSON.stringify({ meta: { title: 'One card', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it' }] }] }] }));
    const put = cli(['boards', 'put', 'bx.json', '--id', 'bx', '--summary', 'One call to make']);
    // The board's page, as today's put printed it (DECK-08).
    expect([put.status, JSON.parse(put.stdout).url]).toEqual([0, '/taste/bx/']);
    // An update that names no --title sends keepTitle, so a board put's rename after its read stands (server keep-title.test.ts).
    expect(JSON.parse(cli(['posts', 'update', 'board-bx', '--summary', 'x', '--dry-run']).stdout)).toMatchObject({ dryRun: true, keepTitle: true });
    expect(JSON.parse(cli(['posts', 'update', 'board-bx', '--title', 'Chosen', '--dry-run']).stdout)).not.toHaveProperty('keepTitle');
    const card = cli(['posts', 'update', 'board-bx', '--status', 'done']);
    expect(card.status, card.stderr).toBe(0);
    expect(await get('board-bx')).toMatchObject({ title: 'One card', status: 'done', blocks: [{ type: 'text', text: 'One call to make', role: 'summary' }, { type: 'board', boardId: 'bx', cards: 1 }] });
    // Marking the question done closes it and ends the wait.
    const doc = { title: 'Merge #41?', blocks: [{ type: 'choices', question: 'Merge it?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }] };
    expect(JSON.parse(cli(['post', '-', '--id', 'qp'], JSON.stringify(doc)).stdout)).toMatchObject({ needsYou: true });
    const q = cli(['posts', 'update', 'qp', '--status', 'done']);
    expect(q.status, q.stderr).toBe(0);
    expect(JSON.parse(q.stdout)).toMatchObject({ kind: 'post', closed: { status: 'withdrawn' }, needsYou: false });
    // An ask imported from today: done closes it, and no post of its id is made.
    const a = cli(['posts', 'update', 'old-ask', '--workspace', 'imp', '--status', 'done']);
    expect(a.status, a.stderr).toBe(0);
    expect(JSON.parse(a.stdout)).toMatchObject({ kind: 'ask', closed: { status: 'withdrawn' }, needsYou: false });
    expect((await fetch(`${url}/api/posts/flag-box/imp/old-ask`, { headers: person })).status).toBe(404);
  }, 60_000);

  it('puts review and blocked posts in needs you, and done takes them out', async () => {
    const review = cli(['post', 'Three PRs are up and need your merge', '--status', 'review', '--link', 'https://github.com/o/r/pulls|PRs', '--id', 'prs']);
    expect(JSON.parse(review.stdout)).toMatchObject({ status: 'review', needsYou: true });
    const blocked = cli(['post', 'Stuck: the deploy needs the Vercel token', '--status', 'blocked', '--id', 'stuck']);
    expect(JSON.parse(blocked.stdout)).toMatchObject({ status: 'blocked', needsYou: true });
    const done = cli(['posts', 'update', 'stuck', '--status', 'done']);
    expect(done.status, done.stderr).toBe(0);
    expect(JSON.parse(done.stdout)).toMatchObject({ status: 'done', needsYou: false });
    expect(await get('stuck')).toMatchObject({ title: 'Stuck: the deploy needs the Vercel token', status: 'done', needsYou: false, blocks: [] });
  }, 60_000);

  it('sends check, chart, stats, progress and a diff piped on stdin, and hides and shows a post', async () => {
    const r = cli(['post', 'Numbers for the week', '--id', 'nums', '--check', 'selftest|50 passed', '--chart', 'plays per day|980,1210,1475|Mon,Tue,Wed',
      '--stat', '0.25 s|tap to open', '--progress', '4/6:pages done', '--diff', '-', '--hidden'], DIFF);
    expect(r.status, r.stderr).toBe(0);
    expect((await get('nums')).blocks.map((b) => b.type)).toEqual(['check', 'diff', 'chart', 'stats', 'progress']);
    const hiddenRead = await fetch(`${url}/api/posts/flag-box/${ws}/nums`, { headers: person });
    expect(hiddenRead.status).toBe(403);
    expect(cli(['posts', 'update', 'nums', '--shown']).status).toBe(0);
    expect((await fetch(`${url}/api/posts/flag-box/${ws}/nums`, { headers: person })).status).toBe(200);
  }, 60_000);

  it('updates a post imported from today: its summary becomes a text block and it keeps the same picture', async () => {
    const before = await get('old-post', 'imp');
    expect(before).toMatchObject({ summary: 'Old words', status: 'review', blocks: [{ type: 'media', artifacts: ['old-1'] }, { type: 'link' }] });
    const u = cli(['posts', 'update', 'old-post', '--workspace', 'imp', '--status', 'done']);
    expect(u.status, u.stderr).toBe(0);
    const sent = JSON.parse(u.stdout) as Record<string, unknown>;
    expect(sent).toMatchObject({ status: 'done', needsYou: false });
    expect(sent.uploaded).toBeUndefined();
    const after = await get('old-post', 'imp');
    expect(after).toMatchObject({ title: 'Imported post', summary: null, status: 'done' });
    // The image block names the imported artifact by its id as stored: no second copy, the same id.
    expect(after.blocks).toEqual([{ type: 'text', text: 'Old words', role: 'summary' }, { type: 'image', path: 'old-1' }, { type: 'link', url: 'https://example.test/pr/1', label: 'PR' }]);
    const file = await fetch(`${url}/api/files/flag-box/imp/old-1`, { headers: person });
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
    // Today's --artifact names an upload by id; the server's copy says it is a picture.
    const a = cli(['post', 'Same shot again', '--id', 'again', '--workspace', 'imp', '--artifact', 'old-1']);
    expect(a.status, a.stderr).toBe(0);
    expect((await get('again', 'imp')).blocks).toEqual([{ type: 'image', path: 'old-1' }]);
    const missing = cli(['post', 'Nothing there', '--workspace', 'imp', '--artifact', 'gone-1']);
    expect([missing.status, missing.stderr]).toEqual([1, expect.stringMatching(/--artifact gone-1: no upload by that id in imp on flag-box \(404\)/)]);
  }, 60_000);

  it('runs the callers\' forms for real: a title alone, a summary, a page, a check, and review with a picture', async () => {
    fs.writeFileSync(path.join(home, 'report.html'), '<p>weekly</p>');
    const forms: [string[], string[]][] = [
      [['post', 'Deploy is live', '--id', 'f1'], []],
      [['post', 'Deploy is live', '--id', 'f2', '--summary', 'Up since 09:10.'], ['text']],
      [['post', 'Weekly read', '--id', 'f3', '--attach', 'report.html'], ['page']],
      [['post', 'Tests pass', '--id', 'f4', '--check', 'npm test|50 passed'], ['check']],
      [['post', 'Look at the header', '--id', 'f5', '--status', 'review', '--attach', 'shot-390px.png'], ['review', 'image']],
      [['post', 'Ticket sales by show', '--id', 'f6', '--repo', 'film-shelf', '--agent', 'Codex'], []],
    ];
    for (const [argv, types] of forms) {
      const r = cli(argv);
      expect(r.status, `${argv.join(' ')}\n${r.stderr}`).toBe(0);
      expect((await get(argv[3]!)).blocks.map((b) => b.type), argv.join(' ')).toEqual(types);
    }
  }, 90_000);

  it('stops on a flag it does not read, a renamed flag and a long summary, and sends nothing', async () => {
    const colour = cli(['post', 'x', '--colour', 'red']);
    expect([colour.status, colour.stderr]).toEqual([1, expect.stringMatching(/post: --colour is not a flag it reads; nothing was sent\. Its flags: /)]);
    expect(cli(['post', 'x', '--image', 'shot-390px.png']).stderr).toMatch(/--image is now --attach\./);
    expect(cli(['posts', 'update', 'phone-board', '--id', 'other']).stderr).toMatch(/posts update: --id is not a flag it reads/);
    const long = cli(['post', 'x', '--id', 'too-long', '--summary', 'a'.repeat(1001)]);
    expect(long.status).toBe(1);
    expect((await fetch(`${url}/api/posts/flag-box/${ws}/too-long`, { headers: person })).status).toBe(404);
  }, 60_000);
});
