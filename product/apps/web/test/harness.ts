// A throwaway humanctl for the page's tests and the device walk: the server on an ephemeral loopback port with a
// temp data folder and a temp HOME, the built page from dist/, a person signed in through the proxy headers, an
// agent token in the CLI's config, and Chrome. Nothing here reads or writes ~/.humanctl or contacts a live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const WEB = path.resolve(HERE, '..');
const SERVER = path.resolve(WEB, '..', 'server', 'src', 'main.ts');
const CLI = path.resolve(WEB, '..', 'cli', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
export const OWNER_EMAIL = 'owner@example.test';

/** Touch viewports at two phone heights and two desktop window sizes. */
export const SIZES = {
  'phone-956': { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  'phone-800': { viewport: { width: 440, height: 800 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  'laptop-797': { viewport: { width: 1512, height: 797 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false },
  'laptop-669': { viewport: { width: 1288, height: 669 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false },
} as const;
export type SizeName = keyof typeof SIZES;

export interface Slice {
  url: string;
  home: string;
  data: string;
  secret: string;
  token: string;
  /** The proxy's headers for the signed-in person, as the browser sends them (signedIn's extraHTTPHeaders). */
  person: Record<string, string>;
  /**
   * Use a fresh socket for each Node fetch. A synchronous CLI call can block fetch's idle timer
   * past the server's six-second keep-alive, causing UND_ERR_SOCKET on reuse. Browser requests
   * cannot set Connection, so keep it out of person.
   */
  api: Record<string, string>;
  cli: (args: string[], stdin?: string) => { status: number | null; out: string; err: string };
  /** Starts `humanctl wait` and resolves once it says its line is open. */
  wait: (args: string[]) => Promise<{ line: () => Promise<string>; exited: Promise<number | null> }>;
  close: () => Promise<void>;
}

/** Start empty or import a fixture store. The owner option supplies the display name and voter slug. */
export async function startSlice(opts: { seed?: (dataDir: string) => void; importFrom?: string; owner?: { name: string; voter: string }; env?: Record<string, string> } = {}): Promise<Slice> {
  if (!fs.existsSync(path.join(WEB, 'dist', 'index.html'))) throw new Error('apps/web/dist is not built: run npm run build -w @humanctl/web first');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-web-'));
  const data = path.join(home, 'data');
  const secret = crypto.randomBytes(32).toString('hex');
  const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json'), ...opts.env };
  const owner = opts.owner ?? { name: 'Robin', voter: 'robin' };
  let make = ['init', '--data', data, '--owner-email', OWNER_EMAIL, '--owner-name', owner.name, '--owner-voter', owner.voter];
  if (opts.importFrom) {
    const copy = path.join(home, 'store');
    fs.cpSync(opts.importFrom, copy, { recursive: true });
    make = ['import', '--from', copy, '--data', data, '--owner-email', OWNER_EMAIL, '--owner-name', owner.name, '--owner-voter', owner.voter];
  }
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, ...make], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (init.status !== 0) throw new Error(`${make[0]}: ${init.stderr}`);
  opts.seed?.(data);
  const srv: ChildProcessWithoutNullStreams = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  let serverErr = '';
  srv.stderr.on('data', (b: Buffer) => { serverErr += b.toString(); });
  const first = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`server did not start: ${serverErr}`)), 20_000);
    readline.createInterface({ input: srv.stdout }).once('line', (l) => { clearTimeout(t); resolve(l); });
    srv.once('exit', (code) => reject(new Error(`server exited ${String(code)}: ${serverErr}`)));
  });
  const url = (JSON.parse(first) as { listening: string }).listening;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) || /:(4746|4748|4190|4747)$/.test(url)) throw new Error(`unexpected server address ${url}`);
  const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': OWNER_EMAIL };
  const api = { ...person, connection: 'close' };
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: { ...api, 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify({ host: 'agent-box', scopes: ['post', 'board.put', 'answers.read'] }) });
  if (issued.status !== 201) throw new Error(`token: ${issued.status} ${await issued.text()}`);
  const { token } = (await issued.json()) as { token: string };
  const cli = (args: string[], stdin = ''): { status: number | null; out: string; err: string } => {
    const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, input: stdin, encoding: 'utf8', timeout: 30_000 });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  const cfg = cli(['config', '--server', url, '--token-stdin'], token);
  if (cfg.status !== 0) throw new Error(`cli config: ${cfg.err}`);
  const wait = async (args: string[]) => {
    const proc = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'wait', ...args], { env, cwd: home });
    const exited = new Promise<number | null>((r) => proc.on('exit', (code) => r(code)));
    await new Promise<void>((resolve, reject) => {
      let err = '';
      const t = setTimeout(() => reject(new Error(`wait never opened its line: ${err}`)), 15_000);
      proc.stderr.on('data', (b: Buffer) => { err += b.toString(); if (/waiting on/.test(err)) { clearTimeout(t); resolve(); } });
    });
    const lines = readline.createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
    return { line: async () => String((await lines.next()).value ?? ''), exited };
  };
  const close = async (): Promise<void> => {
    if (srv.exitCode === null) {
      const done = new Promise((r) => srv.once('exit', r));
      srv.kill('SIGTERM');
      await done;
    }
    fs.rmSync(home, { recursive: true, force: true });
  };
  return { url, home, data, secret, token, person, api, cli, wait, close };
}

/** System Chrome as the brief names it (HUMANCTL_CHROME overrides); where it is missing (CI), Playwright's pinned headless shell. */
export function launch(): Promise<Browser> {
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  return chromium.launch({ ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}), args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'] });
}

export function signedIn(browser: Browser, s: Slice, size: SizeName, theme: 'light' | 'dark' = 'light'): Promise<BrowserContext> {
  return browser.newContext({ ...SIZES[size], colorScheme: theme, extraHTTPHeaders: s.person, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
}

/**
 * Use Chrome touch events for a drag with the requested number of steps. Hold before lifting to avoid
 * a fling that consumes the next tap, such as tapping Undo immediately after a full swipe.
 */
export async function swipe(ctx: BrowserContext, page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12, ms = 160, hold = 0): Promise<void> {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= steps; i += 1) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await page.waitForTimeout(ms / steps);
  }
  if (hold) await page.waitForTimeout(hold);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Open the More menu on Feed or Boards and select a row by name. */
export async function moreItem(page: Page, name: string | RegExp, how: 'click' | 'tap' = 'click'): Promise<void> {
  await page.getByRole('button', { name: 'More', exact: true }).first()[how]();
  await page.getByRole('menu', { name: 'More' }).getByRole('menuitem', { name }).first()[how]();
}
