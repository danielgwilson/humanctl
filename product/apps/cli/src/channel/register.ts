// humanctl channel install | uninstall | status: registers the channel server with Claude Code.
//
// Hooks cannot do it: `hooks install` writes SessionStart hooks, and a channel is an MCP server. Claude Code reads
// user-scope MCP servers from `mcpServers` in ~/.claude.json (what `claude mcp add --scope user` writes), so
// install adds mcpServers.humanctl = { type: 'stdio', command: <humanctl on PATH>, args: ['channel', 'serve'] }.
// With `claude` on PATH, install runs `claude mcp add-json --scope user` and uninstall `claude mcp remove --scope user`,
// so Claude Code writes its own file. Without it, the entry is written directly (only that entry is touched; the file is
// copied to <file>.bak-humanctl first and replaced by a rename that keeps its mode). The output says which path ran.
// During the research preview a custom channel is not on Claude Code's allowlist, so a session must start with
//   claude --dangerously-load-development-channels server:humanctl
// (interactive sessions only; the docs say -p ignores the flag). Registration alone does not turn it on.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CLI_NAME } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { EXIT, report, type Io } from '../io.ts';
import { CHANNEL_SERVER_NAME, serveChannel } from './server.ts';

export const START_FLAG = `claude --dangerously-load-development-channels server:${CHANNEL_SERVER_NAME}`;
const SERVE_ARGS = ['channel', 'serve'];

const claudeJson = (io: Io): string => path.join(io.env.HOME || os.homedir(), '.claude.json');

interface Entry { type?: string; command?: string; args?: string[] }
type Doc = { mcpServers?: Record<string, Entry> } & Record<string, unknown>;

function readDoc(file: string): { doc: Doc } | { error: string } {
  try {
    if (!fs.lstatSync(file).isFile()) return { error: 'expected a regular settings file' };
    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as Doc;
    const object = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v);
    if (!object(doc) || (doc.mcpServers !== undefined && !object(doc.mcpServers))) return { error: 'expected a settings object' };
    const entry = doc.mcpServers?.[CHANNEL_SERVER_NAME];
    if (entry !== undefined && (!object(entry) || typeof entry.command !== 'string' || !Array.isArray(entry.args)
      || entry.args.length !== SERVE_ARGS.length || !SERVE_ARGS.every((arg, i) => entry.args?.[i] === arg)
      || Object.keys(entry).some(k => !['type', 'command', 'args'].includes(k)))) {
      return { error: 'the server name belongs to a different configuration' };
    }
    return { doc };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { doc: {} };
    return { error: 'unable to read settings JSON' };
  }
}

function binPath(io: Io): string {
  if (import.meta.filename.endsWith('.mjs')) return path.resolve(import.meta.dirname, '../../bin/humanctl.mjs');
  const r = spawnSync('sh', ['-c', `command -v ${CLI_NAME}`], { encoding: 'utf8', env: io.env });
  const p = (r.stdout || '').trim();
  return p && path.isAbsolute(p) ? p : CLI_NAME;
}

/** Whether a command path runs: absolute and executable, or found on PATH. */
function resolves(command: string, io: Io): boolean {
  const cands = path.isAbsolute(command) ? [command] : (io.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, command));
  return cands.some((f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } });
}

export interface ChannelStatus { state: 'registered' | 'not registered' | 'unreadable'; resolves: boolean; command?: string; detail?: string }

export function channelStatus(io: Io): ChannelStatus {
  const r = readDoc(claudeJson(io));
  if ('error' in r) return { state: 'unreadable', resolves: false, detail: r.error };
  const e = r.doc.mcpServers?.[CHANNEL_SERVER_NAME];
  if (!e || !e.command || !SERVE_ARGS.every((a, i) => e.args?.[i] === a)) return { state: 'not registered', resolves: false };
  return { state: 'registered', resolves: resolves(e.command, io), command: e.command };
}

export async function channelCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  parse(rest, {});
  if (sub === 'serve') {
    const lines = (async function* (): AsyncGenerator<string> {
      let buf = '';
      for await (const chunk of process.stdin) {
        buf += (chunk as Buffer).toString('utf8');
        let at: number;
        while ((at = buf.indexOf('\n')) >= 0) { yield buf.slice(0, at); buf = buf.slice(at + 1); }
      }
      if (buf) yield buf;
    })();
    const code = await serveChannel(io, lines, (l) => io.out(l));
    process.stdin.destroy();
    return code;
  }
  if (sub !== 'install' && sub !== 'uninstall' && sub !== 'status') throw new UsageError('channel takes install, uninstall, status or serve');
  const file = claudeJson(io);
  if (sub === 'status') {
    const s = channelStatus(io);
    const ok = s.state === 'registered' && s.resolves;
    report(io, { ok, file, ...s, start: START_FLAG }, () => [`claude-code: ${s.state}${s.command ? ` ${s.command}${s.resolves ? '' : ' (not found)'}` : ''}${s.detail ? ` (${s.detail})` : ''} (${file})`]);
    return ok ? EXIT.ok : EXIT.failed;
  }
  const read = readDoc(file);
  if ('error' in read) { io.err(`${CLI_NAME}: ${file} was not touched: ${read.error}`); return EXIT.failed; }
  const doc = read.doc;
  const servers = { ...(doc.mcpServers ?? {}) };
  const bin = binPath(io);
  const next: Entry = { type: 'stdio', command: bin, args: SERVE_ARGS };
  const have = servers[CHANNEL_SERVER_NAME];
  const claude = findOnPath('claude', io);
  // With claude on PATH, its own `mcp` commands write the file, so a running session's write is not raced; the
  // direct write below is the fallback when claude is not installed here.
  const via = claude ? 'claude mcp' : 'direct write';
  let state: string;
  if (sub === 'install') {
    if (JSON.stringify(have) === JSON.stringify(next)) state = 'already registered';
    else {
      if (claude) {
        if (have) { const r = runClaude(claude, ['mcp', 'remove', '--scope', 'user', CHANNEL_SERVER_NAME], io); if (r) { io.err(`${CLI_NAME}: claude mcp remove failed: ${r}`); return EXIT.failed; } }
        const r = runClaude(claude, ['mcp', 'add-json', '--scope', 'user', CHANNEL_SERVER_NAME, JSON.stringify(next)], io);
        if (r) { io.err(`${CLI_NAME}: claude mcp add-json failed: ${r}`); return EXIT.failed; }
      } else { servers[CHANNEL_SERVER_NAME] = next; writeServers(file, doc, servers); }
      state = `registered: ${bin} ${SERVE_ARGS.join(' ')}`;
    }
  } else if (have) {
    if (claude) {
      const r = runClaude(claude, ['mcp', 'remove', '--scope', 'user', CHANNEL_SERVER_NAME], io);
      if (r) { io.err(`${CLI_NAME}: claude mcp remove failed: ${r}`); return EXIT.failed; }
    } else { Reflect.deleteProperty(servers, CHANNEL_SERVER_NAME); writeServers(file, doc, servers); }
    state = 'removed';
  } else state = 'not registered';
  const note = `A session hears it only when started with: ${START_FLAG}`;
  report(io, { ok: true, file, state, via, ...(sub === 'install' ? { note } : {}) }, () => [`claude-code: ${state} via ${via} (${file})`, ...(sub === 'install' ? [note] : [])]);
  return EXIT.ok;
}

/** An executable named `name` on the PATH io carries, or null. */
function findOnPath(name: string, io: Io): string | null {
  for (const d of (io.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const f = path.join(d, name);
    try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return f; } catch { /* not here */ }
  }
  return null;
}

/** Runs claude; returns null on success, else what it said. */
function runClaude(claude: string, args: string[], io: Io): string | null {
  const r = spawnSync(claude, args, { encoding: 'utf8', env: io.env, timeout: 30_000 });
  if (r.status === 0) return null;
  return (r.stderr || r.stdout || r.error?.message || `exit ${r.status}`).trim();
}

/** The fallback: a backup, then a temp file renamed over ~/.claude.json, keeping its mode. */
function writeServers(file: string, doc: Doc, servers: Record<string, Entry>): void {
  if (fs.existsSync(file) && !fs.existsSync(`${file}.bak-humanctl`)) {
    fs.writeFileSync(`${file}.bak-humanctl`, fs.readFileSync(file), { mode: 0o600, flag: 'wx' });
  }
  const out: Doc = { ...doc, mcpServers: servers };
  if (!Object.keys(servers).length) delete out.mcpServers;
  const tmp = `${file}.${process.pid}.tmp`;
  // Keep the file's own mode: Claude Code holds credentials in it and writes it 0600.
  const mode = 0o600;
  fs.writeFileSync(tmp, `${JSON.stringify(out, null, 2)}\n`, { encoding: 'utf8', mode, flag: 'wx' });
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, file);
}
