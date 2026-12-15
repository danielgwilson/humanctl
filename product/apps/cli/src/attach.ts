// --attach on both post forms. A file that is missing, cannot be read, or is not a picture or a page
// stops the post: nothing is sent, and one line per file says what to fix. A post whose words say "screenshot
// attached" no longer reaches the feed without it. --skip-missing keeps today's way for a script that would rather
// post the words: each such file is left out with a line and the rest goes. A web address is fetched: a picture
// there is attached; anything else is refused with the command that takes a picture of a page.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CLI_NAME, extOf, MEDIA_TYPES } from '@humanctl/api';

import { UsageError } from './args.ts';
import type { Io } from './io.ts';
import { startProgress } from './progress.ts';

/** How long a picture at a web address may take, and how big it may be before it is made to fit a post. */
const FETCH_MS = 20_000;
const FETCH_MAX_BYTES = 32 * 1024 * 1024;
const PICTURE_EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };

/** One --attach as a local file to send, or the line that says why it cannot go. */
export type Attached = { given: string; file: string; kind: 'image' | 'page' } | { given: string; problem: string };

/** The folders fetched pictures went to; the command removes them when it is done, sent or not (run.ts). */
const fetchedDirs: string[] = [];

// Ctrl-C or a kill while a folder exists removes it too, and exits as a shell reports a signal (128 + its number).
// The handlers are on only while there is a folder: serve and sessions push --every answer the same signals in their
// own way (today.ts, sessions.ts), and a listener left on would keep Node from its own exit.
const SIGNAL_EXIT = { SIGINT: 130, SIGTERM: 143 } as const;
const onSignal = (sig: keyof typeof SIGNAL_EXIT) => (): void => { cleanFetched(); process.exit(SIGNAL_EXIT[sig]); };
const handlers = { SIGINT: onSignal('SIGINT'), SIGTERM: onSignal('SIGTERM') };

function keepFetched(dir: string): void {
  if (!fetchedDirs.length) for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, handlers[sig]);
  fetchedDirs.push(dir);
}

export function cleanFetched(): void {
  for (const d of fetchedDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.off(sig, handlers[sig]);
}

async function fetched(url: string, io: Io): Promise<Attached> {
  const stop = new AbortController();
  const signal = AbortSignal.any([AbortSignal.timeout(FETCH_MS), stop.signal]);
  const said = (e: unknown): string => ((e as Error).name === 'TimeoutError' ? `${FETCH_MS / 1000} s` : (e as Error).message);
  let res: Response;
  try {
    res = await (io.fetch ?? fetch)(url, { signal, redirect: 'follow' });
  } catch (e) {
    return { given: url, problem: `--attach ${url}: the address did not answer (${said(e)})` };
  }
  const refuse = (problem: string): Attached => { stop.abort(); return { given: url, problem }; };
  if (!res.ok) return refuse(`--attach ${url}: the address answered ${res.status}`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const ext = PICTURE_EXT[type];
  if (!ext) return refuse(`--attach ${url} is ${type || 'not a picture'}, not a picture. For a web page, take a picture of it with ${CLI_NAME} shot ${url} and attach that, or link it with --link`);
  // A size the address declares over the limit is refused before a byte of it is read.
  const declared = Number(res.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > FETCH_MAX_BYTES) return refuse(`--attach ${url} is ${declared} bytes; a picture to attach is at most ${FETCH_MAX_BYTES}`);
  // Read as it comes, with a running count: past the limit the read stops and the rest is never downloaded.
  const reader = res.body?.getReader();
  if (!reader) return refuse(`--attach ${url}: the address sent no picture`);
  const chunks: Buffer[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > FETCH_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        return refuse(`--attach ${url} is over ${FETCH_MAX_BYTES} bytes; a picture to attach is at most ${FETCH_MAX_BYTES}`);
      }
      chunks.push(Buffer.from(value));
    }
  } catch (e) {
    return refuse(`--attach ${url}: the picture did not arrive (${said(e)})`);
  }
  const name = (path.basename(new URL(url).pathname).replace(/\.[A-Za-z0-9]+$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'picture').slice(0, 60);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `humanctl-attach-${crypto.randomBytes(3).toString('hex')}-`));
  keepFetched(dir);
  const file = path.join(dir, `${name}${ext}`);
  fs.writeFileSync(file, Buffer.concat(chunks, n));
  return { given: url, file, kind: 'image' };
}

/** Each --attach as a file on this machine: a path from the current folder, or a picture fetched from its address. */
export async function attached(given: string[], io: Io): Promise<Attached[]> {
  const out: Attached[] = [];
  for (const g of given) {
    if (/^https?:\/\//i.test(g)) {
      const p = startProgress(io, `fetching ${g}`);
      try { out.push(await fetched(g, io)); } finally { p.stop(); }
      continue;
    }
    const file = path.resolve(io.cwd, g);
    const type = MEDIA_TYPES[extOf(file)];
    if (!type) { out.push({ given: g, problem: `${file} is not a picture or a page (png, jpg, gif, webp, html or md)` }); continue; }
    try { fs.accessSync(file, fs.constants.R_OK); } catch { out.push({ given: g, problem: `cannot read ${file}` }); continue; }
    out.push({ given: g, file, kind: type === 'image' ? 'image' : 'page' });
  }
  return out;
}

/**
 * The files that go, after the ones that cannot: without --skip-missing those stop the post (a UsageError, nothing
 * sent); with it each is left out with today's line.
 */
export function settleAttached(all: Attached[], skipMissing: boolean, io: Io): Array<{ given: string; file: string; kind: 'image' | 'page' }> {
  const bad = all.filter((a): a is { given: string; problem: string } => 'problem' in a);
  if (bad.length && !skipMissing) {
    throw new UsageError(`${bad.map((b) => b.problem).join('\n  ')}\n  nothing was sent. Fix the path, or add --skip-missing to post without ${bad.length === 1 ? 'it' : 'them'}.`);
  }
  for (const b of bad) io.err(`${CLI_NAME}: skipped: ${b.problem}`);
  return all.filter((a): a is { given: string; file: string; kind: 'image' | 'page' } => 'file' in a);
}
