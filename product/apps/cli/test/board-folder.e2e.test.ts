// `boards put <build dir>` end to end, with real processes: the server on an ephemeral loopback port with a temp data
// folder, the CLI with an agent token, a build folder as the engine writes it (index.html with the board-data
// script, img/, files.json) and one without files.json, and the page reading each picture back. HOME is a temp
// folder; nothing reads or writes ~/.humanctl or contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { CLIENT_HEADER, clientHeader } from '@humanctl/api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-boardfolder-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
let srv: ChildProcessWithoutNullStreams;
let url = '';

function cli(args: string[]): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

/** A build folder as the engine's build.py writes it: the board JSON in the page, the pictures beside it. */
function build(dir: string, spec: unknown, files: Record<string, Buffer>, manifest: boolean): void {
  fs.mkdirSync(dir, { recursive: true });
  const json = JSON.stringify(spec).replace(/<\//g, '<\\/');
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${json}</script>`);
  fs.writeFileSync(path.join(dir, 'preview-mock.html'), '<!doctype html><p>local fake runtime</p>');
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), b); }
  if (manifest) fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(Object.fromEntries(Object.keys(files).map((r) => [r, r]))));
}
const spec = (title: string, items: { id: string; file: string; poster?: string }[]) => ({
  meta: { title, voterMode: 'solo' },
  sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: items.map((it, i) => ({ ...it, n: i + 1, title: it.id, kind: it.file.endsWith('.mp4') ? 'video' : 'image' })) }] }],
});
const read = async (board: string, rel: string): Promise<Buffer> => {
  const r = await fetch(`${url}/api/boards/${board}/files/${rel.split('/').map(encodeURIComponent).join('/')}`, { headers: person });
  expect(r.status, `${board}/${rel}`).toBe(200);
  return Buffer.from(await r.arrayBuffer());
};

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
  expect(url).not.toMatch(/:(4746|4748|4747)$/);
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'board-box' }) });
  const { token } = (await issued.json()) as { token: string };
  env.HUMANCTL_SERVER = url;
  env.HUMANCTL_TOKEN = token;
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) {
    const done = new Promise((r) => srv.once('exit', r));
    srv.kill('SIGTERM');
    await done;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

describe('boards put <build dir>', () => {
  it("uploads what files.json lists, puts the board, and a rebuild sends only what changed", async () => {
    const pics = { 'img/a1.jpg': crypto.randomBytes(3000), 'img/a 2.png': crypto.randomBytes(500), 'clips/c1.mp4': crypto.randomBytes(5 * 1024 * 1024) };
    const dir = path.join(home, 'packet', 'board', 'build');
    build(dir, spec('Scenes', [{ id: 'a1', file: 'img/a1.jpg' }, { id: 'a2', file: 'img/a 2.png' }, { id: 'c1', file: 'clips/c1.mp4' }]), pics, true);
    const put = cli(['boards', 'put', dir, '--id', 'scenes']);
    expect(put.status, put.err).toBe(0);
    expect(JSON.parse(put.out)).toMatchObject({ ok: true, boardId: 'scenes', cards: 3, files: { listed: 3, by: 'files.json', uploaded: 3, unchanged: 0, bytes: 3000 + 500 + 5 * 1024 * 1024 } });
    for (const [rel, b] of Object.entries(pics)) expect((await read('scenes', rel)).equals(b), rel).toBe(true);
    // The local fake runtime never leaves the machine.
    expect((await fetch(`${url}/api/boards/scenes/files/preview-mock.html`, { headers: person })).status).toBe(404);

    fs.writeFileSync(path.join(dir, 'img', 'a1.jpg'), Buffer.from('a new a1'));
    const again = cli(['boards', 'put', dir, '--id', 'scenes']);
    expect(again.status, again.err).toBe(0);
    expect(JSON.parse(again.out).files).toMatchObject({ listed: 3, uploaded: 1, unchanged: 2 });
    expect((await read('scenes', 'img/a1.jpg')).toString()).toBe('a new a1');
  }, 60_000);

  it('leaves the board as it was after an interrupted rebuild, also when a JSON put follows; the next full put serves it (DECK-04)', async () => {
    const dir = path.join(home, 'interrupted');
    build(dir, spec('Interrupted', [{ id: 'i1', file: 'img/i1.png' }]), { 'img/i1.png': Buffer.from('v1 bytes') }, true);
    expect(cli(['boards', 'put', dir, '--id', 'interrupted']).status).toBe(0);
    expect((await read('interrupted', 'img/i1.png')).toString()).toBe('v1 bytes');
    // A rebuild stopped after its upload, before its put: the page still shows v1.
    const token = env.HUMANCTL_TOKEN!;
    const up = await fetch(`${url}/api/boards/interrupted/files`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', [CLIENT_HEADER]: clientHeader(), connection: 'close' }, body: JSON.stringify({ path: 'img/i1.png', content: Buffer.from('v2 bytes').toString('base64') }) });
    expect(up.status).toBe(200);
    expect((await read('interrupted', 'img/i1.png')).toString()).toBe('v1 bytes');
    // A JSON-only put (a retitle) names no file: still v1.
    fs.writeFileSync(path.join(home, 'interrupted.json'), JSON.stringify(spec('Interrupted, retitled', [{ id: 'i1', file: 'img/i1.png' }])));
    expect(cli(['boards', 'put', 'interrupted.json', '--id', 'interrupted']).status).toBe(0);
    expect((await read('interrupted', 'img/i1.png')).toString()).toBe('v1 bytes');
    // The full put of the rebuilt folder names v2: v2.
    fs.writeFileSync(path.join(dir, 'img', 'i1.png'), Buffer.from('v2 bytes'));
    expect(cli(['boards', 'put', dir, '--id', 'interrupted']).status).toBe(0);
    expect((await read('interrupted', 'img/i1.png')).toString()).toBe('v2 bytes');
  }, 60_000);

  it("takes a copy of a board's served files (no files.json): every path the board JSON names", async () => {
    const pics = { 'img/p1.jpg': crypto.randomBytes(800), 'img/poster.jpg': crypto.randomBytes(300) };
    const dir = path.join(home, 'served-copy');
    build(dir, spec('Copy', [{ id: 'p1', file: 'img/p1.jpg', poster: 'img/poster.jpg' }]), pics, false);
    fs.writeFileSync(path.join(dir, 'img', 'unnamed.jpg'), 'not on any card');
    // A folder named relative to where the command runs (the CLI runs in HOME here).
    const put = cli(['boards', 'put', 'served-copy', '--id', 'copy']);
    expect(put.status, put.err).toBe(0);
    expect(JSON.parse(put.out).files).toMatchObject({ listed: 2, by: 'board JSON', uploaded: 2 });
    expect((await read('copy', 'img/poster.jpg')).equals(pics['img/poster.jpg'])).toBe(true);
    expect((await fetch(`${url}/api/boards/copy/files/img/unnamed.jpg`, { headers: person })).status).toBe(404);
  }, 60_000);

  it('lists included files, ignores prose and requires explicit permission for outside media', async () => {
    const dir = path.join(home, 'safe-build');
    const media = path.join(home, 'media');
    fs.mkdirSync(media);
    fs.writeFileSync(path.join(media, 'entry.jpg'), 'example outside the board');
    const rel = 'img/entry.jpg';
    const args = ['boards', 'put', dir, '--id', 'edge'];
    build(dir, spec('schedule.txt', [{ id: 'p1', file: rel }]), { [rel]: Buffer.from('picture') }, false);
    fs.writeFileSync(path.join(dir, 'schedule.txt'), 'a title should never upload this');
    const dry = cli([...args, '--dry-run']);
    expect(JSON.parse(dry.out).sources).toEqual([{ path: rel, root: 'board', source: rel, bytes: 7 }]);

    fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ [rel]: '../media/entry.jpg' }));
    for (const extra of [[], ['--dry-run'], ['--force']]) {
      const denied = cli([...args, ...extra]);
      expect(denied.status).toBe(2);
      expect(denied.err).toContain('outside the board folder');
    }
    expect((await fetch(`${url}/api/boards/edge`, { headers: person })).status).toBe(404);
    const named = [...args, '--media-root', media];
    expect(JSON.parse(cli([...named, '--dry-run']).out).sources).toMatchObject([{ path: rel, root: 'media', source: 'entry.jpg' }]);
    expect(cli(named).status).toBe(0);
    expect((await read('edge', rel)).toString()).toBe('example outside the board');
  }, 60_000);

  it('rejects linked files, directories, manifests and entry pages before sending', () => {
    const dir = path.join(home, 'links');
    build(dir, spec('Test', [{ id: 'a', file: 'img/a.png' }]), { 'img/a.png': Buffer.from('inside') }, false);
    const args = ['boards', 'put', dir, '--id', 'links', '--dry-run'];
    for (const rel of ['img/a.png', 'img', 'files.json', 'index.html']) {
      const target = path.join(dir, rel);
      const moved = path.join(home, 'outside-' + path.basename(rel));
      if (rel === 'files.json') fs.writeFileSync(target, '{}');
      fs.renameSync(target, moved);
      fs.symlinkSync(moved, target);
      const denied = cli(args);
      expect(denied.status, rel).toBe(2);
      expect(denied.err).toContain('without symbolic links');
      fs.unlinkSync(target);
      fs.renameSync(moved, target);
    }
  }, 60_000);

  it('sends nothing when the folder is not a build or files.json names a missing file', async () => {
    const empty = path.join(home, 'not-a-build');
    fs.mkdirSync(empty);
    const r = cli(['boards', 'put', empty, '--id', 'x']);
    expect(r.status).toBe(2);
    expect(r.err).toMatch(/no index.html or preview.html; use a built board folder or pass the board JSON file directly/);

    const dir = path.join(home, 'missing');
    build(dir, spec('Missing', [{ id: 'm1', file: 'img/m1.jpg' }]), {}, false);
    fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ 'img/m1.jpg': 'img/m1.jpg', '../up.jpg': 'x.jpg' }));
    const m = cli(['boards', 'put', dir, '--id', 'missing']);
    expect(m.status).toBe(2);
    expect(m.err).toMatch(/img\/m1.jpg: .* is not a file/);
    expect(m.err).toMatch(/\.\.\/up.jpg: not a relative path/);
    expect((await fetch(`${url}/api/boards/missing`, { headers: person })).status).toBe(404);
  }, 60_000);

  it('sends the CSS the agent added to the built page with the board, and its HTML cards are served with it', async () => {
    // The engine's built page as an agent leaves it: the engine's own <style>, then a block the agent appended
    // (/*mock-css*/, as the dropsheet boards' /*dsport-css*/), and HTML cards that use its classes.
    const dir = path.join(home, 'mock-build');
    fs.mkdirSync(dir, { recursive: true });
    const spec = { meta: { title: 'Mockups', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
      { id: 'h1', n: 1, kind: 'html', title: 'Hero', ratio: 1.6, html: '<div class="mk"><div class="nav">dropsheet</div></div>' },
    ] }] }] };
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head><style>:root{--ground:#F1F1EF}.dk{color:var(--label)}\n'
      + '/*mock-css*/\n.mk{background:#fff;color:#121212;font-size:1.25cqw}.mk .nav{display:flex}</style></head><body>'
      + `<script id="board-data" type="application/json">${JSON.stringify(spec).replace(/<\//g, '<\\/')}</script></body></html>`);
    const r = cli(['boards', 'put', dir, '--id', 'mocks']);
    expect(r.status, r.err).toBe(0);
    const board = (await (await fetch(`${url}/api/boards/mocks`, { headers: person })).json()) as { spec: { meta: { css?: string } } };
    expect(board.spec.meta.css).toBe('/*mock-css*/\n.mk{background:#fff;color:#121212;font-size:1.25cqw}.mk .nav{display:flex}');
    const card = await (await fetch(`${url}/api/boards/mocks/cards/h1/html`, { headers: person })).text();
    expect(card).toContain('<style>/*mock-css*/\n.mk{background:#fff;color:#121212;font-size:1.25cqw}.mk .nav{display:flex}</style>');
    expect(card).not.toContain('.dk{color');
  }, 60_000);
});
