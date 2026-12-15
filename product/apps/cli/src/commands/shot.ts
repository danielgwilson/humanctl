// humanctl shot <url | page.html> [--out FILE] [--width 390] [--height 844] [--full] [--dark] [--wait MS]
//
// Capture a 390 px wide view of a page to attach to a post. Use playwright-core
// with a browser already installed. Try HUMANCTL_CHROME, Google Chrome, Microsoft
// Edge, Playwright's Chromium and then the system Chromium in that order.
// The picture is a PNG at twice the CSS pixels. One over a post's 4 MB is taken again as a JPEG (quality 80, then
// at one pixel per CSS pixel), so `post --attach` always takes it. --full takes the whole page, up to 8000 CSS
// pixels tall. Prints one JSON line with the file; look at it before attaching it.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { ARTIFACT_MAX_BYTES, CLI_NAME } from '@humanctl/api';
import type { Browser, BrowserType, LaunchOptions } from 'playwright-core';

import { parse, UsageError } from '../args.ts';
import { EXIT, json, type Io } from '../io.ts';

const FULL_MAX_CSS_PX = 8000;
const SYSTEM_CHROMIUM = ['/usr/bin/chromium-browser', '/usr/bin/chromium', '/snap/bin/chromium', '/Applications/Chromium.app/Contents/MacOS/Chromium'];

/** The page to load: a web address as given, or a local .html file as a file: URL. */
export function shotTarget(given: string, cwd: string): { url: string; name: string } {
  if (/^https?:\/\//i.test(given)) {
    const u = new URL(given);
    const name = `${u.hostname}${u.pathname}`.replace(/\/+$/, '').replace(/\.html?$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page';
    return { url: u.href, name };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(given)) throw new UsageError(`shot takes an http(s) address or a local .html file, not ${given}`);
  const file = path.resolve(cwd, given);
  if (!fs.existsSync(file)) throw new UsageError(`shot: ${file} does not exist`);
  if (!/\.html?$/i.test(file)) throw new UsageError('shot takes an http(s) address or a local .html file; for a picture you already have, attach it as it is');
  return { url: pathToFileURL(file).href, name: path.basename(file).replace(/\.html?$/i, '') };
}

/** A whole number flag within bounds, or the default. */
function px(raw: string | undefined, fallback: number, name: string, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`--${name} is a whole number from ${min} to ${max}`);
  return n;
}

/** The first browser that starts, in the order the header gives; every failure is kept for the message. post uses it
 *  too, to fit a picture over 4 MB (fit.ts). */
export async function launchBrowser(io: Io): Promise<Browser> {
  let chromium: BrowserType;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw new Error('shot needs playwright-core. Reinstall humanctl to restore it.');
  }
  const tried: string[] = [];
  const attempt = async (label: string, opts: LaunchOptions): Promise<Browser | null> => {
    try { return await chromium.launch({ headless: true, timeout: 30_000, ...opts }); } catch (e) { tried.push(`${label}: ${String((e as Error).message).split('\n')[0]}`); return null; }
  };
  const env = io.env.HUMANCTL_CHROME;
  const found = (env ? await attempt(`HUMANCTL_CHROME=${env}`, { executablePath: env }) : null)
    ?? await attempt('Google Chrome', { channel: 'chrome' })
    ?? await attempt('Microsoft Edge', { channel: 'msedge' })
    ?? await attempt("Playwright's Chromium", {});
  if (found) return found;
  for (const p of SYSTEM_CHROMIUM) {
    if (!fs.existsSync(p)) continue;
    const b = await attempt(p, { executablePath: p });
    if (b) return b;
  }
  throw new Error(`no browser started. Install Google Chrome, or set HUMANCTL_CHROME to a Chrome or Chromium binary. Tried:\n  ${tried.join('\n  ')}`);
}

export async function shotCommand(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, {
    out: { type: 'string' }, width: { type: 'string' }, height: { type: 'string' },
    full: { type: 'boolean' }, dark: { type: 'boolean' }, wait: { type: 'string' },
  }, 1);
  const given = positionals[0];
  if (!given) throw new UsageError('shot <url | page.html> [--out FILE] [--width 390] [--height 844] [--full] [--dark] [--wait MS]');
  const target = shotTarget(given, io.cwd);
  const width = px(f.width, 390, 'width', 200, 2000);
  const height = px(f.height, 844, 'height', 200, 4000);
  const waitMs = px(f.wait, 800, 'wait', 0, 30_000);
  const out = path.resolve(io.cwd, f.out ?? `shot-${target.name}-${width}${f.dark ? '-dark' : ''}.png`);
  if (!/\.png$/i.test(out)) throw new UsageError('--out names a .png file (a picture over 4 MB is written beside it as .jpg)');

  let browser: Browser;
  try { browser = await launchBrowser(io); } catch (e) { io.err(`${CLI_NAME}: ${(e as Error).message}`); return EXIT.failed; }
  try {
    const take = async (scale: number, type: 'png' | 'jpeg'): Promise<{ file: string; bytes: number; status: number | null; cssHeight: number }> => {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: width <= 500, hasTouch: width <= 500, colorScheme: f.dark ? 'dark' : 'light' });
      try {
        const page = await context.newPage();
        const res = await page.goto(target.url, { waitUntil: 'load', timeout: 30_000 });
        if (waitMs) await page.waitForTimeout(waitMs);
        const full = f.full ? Math.min(await page.evaluate('document.documentElement.scrollHeight') as number, FULL_MAX_CSS_PX) : height;
        const file = type === 'png' ? out : out.replace(/\.png$/i, '.jpg');
        await page.screenshot({ path: file, type, ...(type === 'jpeg' ? { quality: 80 } : {}), ...(f.full ? { fullPage: true, clip: { x: 0, y: 0, width, height: full } } : {}) });
        return { file, bytes: fs.statSync(file).size, status: res?.status() ?? null, cssHeight: full };
      } finally {
        await context.close();
      }
    };
    let shot = await take(2, 'png');
    let scale = 2;
    if (shot.bytes > ARTIFACT_MAX_BYTES) { fs.rmSync(shot.file, { force: true }); shot = await take(2, 'jpeg'); }
    if (shot.bytes > ARTIFACT_MAX_BYTES) { scale = 1; shot = await take(1, 'jpeg'); }
    if (shot.bytes > ARTIFACT_MAX_BYTES) { io.err(`${CLI_NAME}: the picture is ${shot.bytes} bytes even as a small JPEG; take less of the page (drop --full)`); return EXIT.failed; }
    if (shot.status !== null && shot.status >= 400) io.err(`${CLI_NAME}: the page answered ${shot.status}; look at the picture before you attach it`);
    json(io, { ok: true, file: shot.file, bytes: shot.bytes, width, height: shot.cssHeight, scale, url: target.url, status: shot.status, attach: `--attach ${shot.file}` });
    return EXIT.ok;
  } catch (e) {
    io.err(`${CLI_NAME}: shot of ${target.url} failed: ${String((e as Error).message).split('\n')[0]}`);
    return EXIT.failed;
  } finally {
    await browser.close();
  }
}
