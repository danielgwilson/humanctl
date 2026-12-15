// What a command reads and writes, passed in so tests can run commands in-process.

import { agentFetch } from './transport.ts';
import { ApiError, assertNever, CLI_NAME, createClient, type Client, type WaitOutcome } from '@humanctl/api';

import { readConfig, type CliConfig } from './config.ts';
import { UsageError } from './args.ts';
import { paintLine } from './style.ts';

export interface Io {
  env: NodeJS.ProcessEnv;
  cwd: string;
  out: (line: string) => void;
  err: (line: string) => void;
  readStdin: () => Promise<string>;
  fetch?: typeof fetch;
  /** Today's --json was given. run.ts takes it off the arguments (every command prints JSON); ask create and update
   *  use it to leave out today's warning lines, as today did with --json. */
  json?: boolean;
  /** stdout is a terminal. main.ts sets it; tests leave it off, so a command prints JSON unless a person is reading. */
  tty?: boolean;
  /** Which streams are terminals that take colour (style.ts). Unset in tests and when piped: no colour. */
  colour?: { out: boolean; err: boolean };
  /** Set only when stderr is a terminal: the spinner draws on it (progress.ts). Never stdout. */
  live?: { write: (s: string) => void };
}

/** Today's codes where today has one (bin/hub-commands.ts:40-42): 3 a wait timed out, 4 the question was closed. */
export const EXIT = { ok: 0, failed: 1, usage: 2, timeout: 3, closed: 4, upgrade: 5 } as const;

/**
 * What a setup command did: `ok`, `warn` (it worked, something wants a look: exit 0 and `warn:true` in the JSON) or
 * `failed` (exit 1). One map from the outcome to the exit code and the JSON keys, so `ok` and the code agree.
 */
export type Result = 'ok' | 'warn' | 'failed';
export const RESULT_EXIT: Record<Result, number> = { ok: EXIT.ok, warn: EXIT.ok, failed: EXIT.failed };
/** The `ok` and `warn` keys for a result. `warn` is present only when true. */
export const resultKeys = (r: Result): { ok: boolean; warn?: true } => (r === 'failed' ? { ok: false } : r === 'warn' ? { ok: true, warn: true } : { ok: true });
/** The worst of several results. */
export const worst = (rs: readonly Result[]): Result => (rs.includes('failed') ? 'failed' : rs.includes('warn') ? 'warn' : 'ok');

/** How long a wait holds by default: today's 540 s, under the 600 s an agent shell gives one command. */
export const WAIT_DEFAULT_SECONDS = 540;

/** A --timeout that is not a positive number. Exit 2 in every command, `ask` included (ask maps its other refusals to 1). */
export class TimeoutUsageError extends UsageError {}

/** --timeout SECONDS, or the default. */
export function timeoutSeconds(raw: string | undefined): number {
  if (raw === undefined) return WAIT_DEFAULT_SECONDS;
  const n = Number(raw);
  if (!(Number.isFinite(n) && n > 0)) throw new TimeoutUsageError('--timeout takes a number of seconds');
  return n;
}

/** One exit code per wait outcome; `wait` and `ask get --wait` both end through it. Hidden is a refusal (1). */
export function exitFor(o: WaitOutcome): number {
  switch (o.kind) {
    case 'answered': return EXIT.ok;
    case 'closed': return EXIT.closed;
    case 'timeout': return EXIT.timeout;
    case 'hidden': return EXIT.failed;
    default: return assertNever(o);
  }
}

/** The one printer for a wait's ending: the outcome as one JSON line, `kind` first, then its exit code. */
export function printOutcome(io: Io, o: WaitOutcome): number {
  const { kind, ...rest } = o;
  io.out(JSON.stringify({ kind, ...rest }));
  return exitFor(o);
}

/** A server answer a wait opens its line again after: a 5xx ("too many waits" is a 503), 408 or 429. */
export const retriable = (e: ApiError): boolean => e.status >= 500 || e.status === 408 || e.status === 429;

export const json = (io: Io, o: unknown): void => io.out(JSON.stringify(o));

/**
 * The result of a command a person runs by hand: a few plain lines on a terminal, the same compact JSON as `json`
 * when stdout is piped or --json was given (agents parse that, so its shape and bytes do not change).
 */
export function report(io: Io, o: unknown, lines: () => string[]): void {
  if (io.tty && !io.json) { for (const l of lines()) io.out(paintLine(io, l)); return; }
  json(io, o);
}

/** The configured client, or a usage error that says what to set. */
export function clientFor(io: Io): { client: Client; cfg: CliConfig } {
  const cfg = readConfig(io.env);
  if (!cfg.server) throw new UsageError(`no server set: run ${CLI_NAME} start on this computer or ${CLI_NAME} login --server <url> to connect to your own server`);
  if (!cfg.token) throw new UsageError(`no token set: ${CLI_NAME} config --server <url> --token-stdin (the token comes on stdin)`);
  return { client: createClient({ server: cfg.server, token: cfg.token, fetch: agentFetch(cfg, io) }), cfg };
}

/** The token's host: from the config, or asked of the server. */
export async function hostOf(client: Client, cfg: CliConfig): Promise<string> {
  if (cfg.host) return cfg.host;
  const me = await client.me();
  if (me.kind !== 'token') throw new UsageError('the configured credential is not an agent token');
  return me.host;
}

/** Reads a JSON document from a file path, or from stdin when the path is "-". */
export async function readJsonArg(io: Io, file: string, what: string): Promise<unknown> {
  const fs = await import('node:fs');
  const path = await import('node:path');
  let text: string;
  try { text = file === '-' ? await io.readStdin() : fs.readFileSync(path.resolve(io.cwd, file), 'utf8'); } catch (e) { throw new UsageError(`cannot read ${what} ${file}: ${(e as Error).message}`); }
  try { return JSON.parse(text) as unknown; } catch (e) { throw new UsageError(`${what} ${file} is not JSON: ${(e as Error).message}`); }
}

export function reportError(io: Io, e: unknown): number {
  if (e instanceof UsageError || (e instanceof Error && e.name === 'LiveStoreError')) { io.err(`${CLI_NAME}: ${e.message}`); return EXIT.usage; }
  if (e instanceof ApiError) {
    io.err(`${CLI_NAME}: ${e.message}`);
    for (const x of e.errors) io.err(`  ${x}`);
    // A refusal from the server is a failure (exit 1, as today); only a bad command line is usage (exit 2).
    return e.status === 426 ? EXIT.upgrade : EXIT.failed;
  }
  io.err(`${CLI_NAME}: ${(e as Error).message}`);
  return EXIT.failed;
}
