// Optional skill links, session-start inbox hooks and installation checks.
// Keep the first backup of each settings file. Replace only exact humanctl
// hook commands. A running agent can listen with feed follow --here.

import { agentFetch } from '../transport.ts';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CLI_NAME, clientHeader, CLIENT_HEADER, createClient, SERVER_NAME } from '@humanctl/api';

import { checkoutCommit } from '@humanctl/api/checkout-commit';
import { parse, UsageError } from '../args.ts';
import { configPath, readConfig } from '../config.ts';
import { EXIT, json, report, RESULT_EXIT, resultKeys, worst, type Io, type Result } from '../io.ts';
import { channelStatus, START_FLAG } from '../channel/register.ts';
import { CLI_BIN, INTERVAL_S, pushCommand, serviceFiles } from './sessions-service.ts';

const SKILL = 'humanctl';
const home = (io: Io): string => io.env.HOME || os.homedir();

/** The package root holds .agents/skills/humanctl. */
export function checkoutRoot(from: string = import.meta.dirname): string | null {
  if (import.meta.filename.endsWith('.mjs') && from === import.meta.dirname) {
    const root = path.resolve(from, '../../..');
    return fs.existsSync(path.join(root, '.agents', 'skills', SKILL, 'SKILL.md')) ? root : null;
  }
  let dir = from;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, '.agents', 'skills', SKILL, 'SKILL.md'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function skillTargets(io: Io): { agent: string; dir: string; required: boolean }[] {
  const h = home(io);
  return [
    { agent: 'claude-code', dir: path.join(h, '.claude', 'skills'), required: true },
    { agent: 'agents', dir: path.join(h, '.agents', 'skills'), required: true },
    { agent: 'codex', dir: path.join(h, '.codex', 'skills'), required: fs.existsSync(path.join(h, '.codex')) },
  ];
}

interface SkillState { agent: string; path: string; state: 'linked' | 'other' | 'copy' | 'missing' | 'skipped'; points?: string }

/** --force replaces a copy only when it is a plain file, an empty folder or a folder that holds a SKILL.md; any other folder is someone's. */
function removableCopy(p: string): boolean {
  try {
    if (!fs.lstatSync(p).isDirectory()) return true;
    return fs.existsSync(path.join(p, 'SKILL.md')) || fs.readdirSync(p).length === 0;
  } catch { return false; }
}

function skillStatus(io: Io, source: string): SkillState[] {
  return skillTargets(io).map((t) => {
    const p = path.join(t.dir, SKILL);
    if (!t.required && !fs.existsSync(t.dir)) return { agent: t.agent, path: p, state: 'skipped' as const };
    let st: fs.Stats;
    try { st = fs.lstatSync(p); } catch { return { agent: t.agent, path: p, state: 'missing' as const }; }
    if (!st.isSymbolicLink()) return { agent: t.agent, path: p, state: 'copy' as const };
    const points = path.resolve(t.dir, fs.readlinkSync(p));
    return { agent: t.agent, path: p, state: points === source ? 'linked' as const : 'other' as const, points };
  });
}

const skillLines = (states: SkillState[]): string[] => states.map((s) => `${s.agent}: ${s.state}${s.state === 'linked' || s.state === 'other' ? ` ${s.points ?? ''}`.trimEnd() : ''} (${s.path})`);

export async function skillCommand(argv: string[], io: Io, root: string | null = checkoutRoot()): Promise<number> {
  const [sub = 'status', ...rest] = argv;
  const { values: f } = parse(rest, { force: { type: 'boolean' } });
  if (!root) throw new UsageError('this CLI is not running from a humanctl checkout (no .agents/skills/humanctl)');
  const source = path.join(root, '.agents', 'skills', SKILL);
  if (sub === 'status') {
    const states = skillStatus(io, source);
    report(io, { ok: states.every((s) => s.state === 'linked' || s.state === 'skipped'), source, targets: states }, () => skillLines(states));
    return EXIT.ok;
  }
  if (sub !== 'install') throw new UsageError('skill takes install or status');
  const done: SkillState[] = [];
  const refused: string[] = [];
  for (const s of skillStatus(io, source)) {
    if (s.state === 'linked' || s.state === 'skipped' || ((s.state === 'copy' || s.state === 'other') && !f.force)) { done.push(s); continue; }
    fs.mkdirSync(path.dirname(s.path), { recursive: true });
    if (s.state === 'copy' && !removableCopy(s.path)) { done.push(s); refused.push(s.path); continue; }
    const backup = s.state === 'missing' ? undefined : fs.mkdtempSync(path.join(path.dirname(s.path), '.humanctl-before-'));
    const previous = backup && path.join(backup, SKILL);
    if (previous) fs.renameSync(s.path, previous);
    try { fs.symlinkSync(source, s.path, 'dir'); }
    catch (error) { if (previous) fs.renameSync(previous, s.path); throw error; }
    if (previous) io.err(`${CLI_NAME}: kept the previous skill at ${previous}`);
    done.push({ ...s, state: 'linked', points: source });
  }
  const blocked = done.filter((s) => s.state === 'copy' || s.state === 'other');
  report(io, { ok: !blocked.length, source, targets: done, ...(refused.length ? { refused } : {}) }, () => skillLines(done));
  for (const p of refused) io.err(`${CLI_NAME}: ${p} is a folder with files and no SKILL.md, so it is not a skill copy; --force will not delete it. Remove it by hand.`);
  if (blocked.length > refused.length) io.err(`${CLI_NAME}: ${blocked.length - refused.length} target(s) hold another copy or link; rerun with --force to point them at ${source}`);
  return blocked.length ? EXIT.failed : EXIT.ok;
}

// ---- hooks ----------------------------------------------------------------------

type HookEntry = { matcher?: string; hooks?: { type?: string; command?: string; timeout?: number }[] };
// A matcher can contain commands from several tools. Only edit exact inbox
// commands. Keep custom wrappers and every other command in its original group.
const OURS_RE = /^(?:\/[\w./@+-]*\/|'.*\/)?humanctl(?:\.mjs)?'? inbox (?:--json )?--hook (?:claude|codex)$/;
const isOurs = (h: { command?: string }): boolean => typeof h?.command === 'string' && OURS_RE.test(h.command);
const OURS = (e: HookEntry): boolean => Array.isArray(e?.hooks) && e.hooks.some(isOurs);
function withoutInbox(e: HookEntry): HookEntry[] {
  if (!OURS(e)) return [e];
  const hooks = e.hooks!.filter((h) => !isOurs(h));
  return hooks.length ? [{ ...e, hooks }] : [];
}
const commandPath = (bin: string): string => /^[\w./@+-]+$/.test(bin) ? bin : `'${bin.replaceAll("'", "'\\''")}'`;

function hookFiles(io: Io): { name: 'claude-code' | 'codex'; file: string }[] {
  return [{ name: 'claude-code', file: path.join(home(io), '.claude', 'settings.json') }, { name: 'codex', file: path.join(home(io), '.codex', 'hooks.json') }];
}

function binPath(io: Io): string {
  if (import.meta.filename.endsWith('.mjs')) return path.resolve(import.meta.dirname, '../../bin/humanctl.mjs');
  const r = spawnSync('sh', ['-c', `command -v ${CLI_NAME}`], { encoding: 'utf8', env: io.env });
  const p = (r.stdout || '').trim();
  return p && path.isAbsolute(p) ? p : CLI_NAME;
}

export async function hooksCommand(argv: string[], io: Io): Promise<number> {
  const [sub = 'status', ...rest] = argv;
  parse(rest, {});
  if (!['install', 'uninstall', 'status'].includes(sub)) throw new UsageError('hooks takes install, uninstall or status');
  const bin = binPath(io);
  const results: { agent: string; file: string; state: string; failed?: true }[] = [];
  for (const h of hookFiles(io)) {
    if (h.name === 'codex' && !fs.existsSync(path.dirname(h.file))) { results.push({ agent: h.name, file: h.file, state: 'skipped (no ~/.codex)' }); continue; }
    let doc: { hooks?: Record<string, HookEntry[]> } & Record<string, unknown> = {};
    try { doc = JSON.parse(fs.readFileSync(h.file, 'utf8')) as typeof doc; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { results.push({ agent: h.name, file: h.file, state: 'not touched: unable to read settings JSON', failed: true }); continue; }
    }
    const object = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v);
    if (!object(doc) || (doc.hooks !== undefined && (!object(doc.hooks) || (doc.hooks.SessionStart !== undefined && !Array.isArray(doc.hooks.SessionStart)))) || fs.lstatSync(h.file, { throwIfNoEntry: false })?.isSymbolicLink()) {
      results.push({ agent: h.name, file: h.file, state: 'not touched: expected a regular settings file with SessionStart groups', failed: true });
      continue;
    }
    const list = doc.hooks?.SessionStart ?? [];
    const present = list.some(OURS);
    if (sub === 'status') { results.push({ agent: h.name, file: h.file, state: present ? 'installed' : 'not installed' }); continue; }
    const command = `${commandPath(bin)} inbox --json --hook ${h.name === 'codex' ? 'codex' : 'claude'}`;
    if (sub === 'install' && present && list.filter(OURS).every((e) => e.hooks?.some((x) => x.command === command))) { results.push({ agent: h.name, file: h.file, state: 'already installed' }); continue; }
    if (sub === 'uninstall' && !present) { results.push({ agent: h.name, file: h.file, state: 'not installed' }); continue; }
    const next = list.flatMap(withoutInbox);
    if (sub === 'install') next.push({ matcher: 'startup|resume', hooks: [{ type: 'command', command, timeout: 10 }] });
    // The first backup is the file as it was before humanctl touched it; a later run keeps it.
    if (fs.existsSync(h.file) && !fs.existsSync(`${h.file}.bak-humanctl`)) {
      fs.writeFileSync(`${h.file}.bak-humanctl`, fs.readFileSync(h.file), { flag: 'wx', mode: 0o600 });
    }
    doc.hooks = { ...(doc.hooks ?? {}), SessionStart: next };
    if (!next.length) delete doc.hooks.SessionStart;
    fs.mkdirSync(path.dirname(h.file), { recursive: true });
    // A temp file then a rename, so a crash mid-write never leaves the agent's settings half written.
    const tmp = `${h.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, h.file);
    results.push({ agent: h.name, file: h.file, state: sub === 'install' ? `installed: ${command}` : 'removed' });
  }
  const note = 'Codex asks once to trust a new hook; Claude Code runs it from the next session.';
  // The hook only speaks at session start. A session that keeps running needs the follow below to hear a reply.
  const running = `A running session hears replies with ${CLI_NAME} feed follow --here under its background monitor (Claude Code Monitor, a Codex background job); --here keeps this folder's items only.`;
  const result: Result = results.some((r) => r.failed) ? 'failed' : 'ok';
  report(io, { ...resultKeys(result), results: results.map((r) => ({ agent: r.agent, file: r.file, state: r.state })), ...(sub === 'install' ? { note, running } : {}) }, () => [
    ...results.map((r) => `${r.agent}: ${r.state} (${r.file})`),
    ...(sub === 'install' ? [note, running] : []),
  ]);
  if (result === 'failed') io.err(`${CLI_NAME}: a settings file could not be read, so it was not touched; fix it by hand, then rerun`);
  return RESULT_EXIT[result];
}

// ---- doctor -------------------------------------------------------------------

interface Check { name: string; ok: boolean; warn?: boolean; detail: string; fix?: string }

export async function doctorCommand(argv: string[], io: Io, root: string | null = checkoutRoot()): Promise<number> {
  parse(argv, {});
  const checks: Check[] = [];
  const level = (c: Check): Result => (c.warn ? 'warn' : c.ok ? 'ok' : 'failed');
  /** Every early return goes through here, with the checks it did not reach: one result shape. */
  const done = (skipped: string[] = []): number => {
    const result = worst(checks.map(level));
    report(io, { ...resultKeys(result), checks, skipped }, () => checks.flatMap((c) => [
      `${{ ok: 'ok  ', warn: 'warn', failed: 'FAIL' }[level(c)]}  ${c.name}: ${c.detail}`,
      ...(c.fix && level(c) !== 'ok' ? [`      fix: ${c.fix}`] : []),
    ]));
    return RESULT_EXIT[result];
  };
  if (root) {
    const states = skillStatus(io, path.join(root, '.agents', 'skills', SKILL));
    const linked = states.filter((s) => s.state === 'linked').map((s) => s.agent);
    const off = states.filter((s) => s.state !== 'linked' && s.state !== 'skipped');
    checks.push({ name: 'skill', ok: true, warn: linked.length > 0 && off.length > 0, detail: linked.length ? `linked for ${linked.join(', ')}${off.length ? `; not for ${off.map((s) => `${s.agent} (${s.state})`).join(', ')}` : ''}` : 'optional agent instructions available with humanctl skill install', ...(off.length ? { fix: `${CLI_NAME} skill install` } : {}) });
  } else {
    checks.push({ name: 'skill', ok: false, warn: true, detail: 'this CLI does not run from a humanctl checkout, so it cannot check the skill', fix: 'reinstall humanctl to restore the bundled skill' });
  }
  {
    const have = (f: string): boolean => {
      try {
        const settings = JSON.parse(fs.readFileSync(f, 'utf8')) as { hooks?: Record<string, HookEntry[]> };
        return settings.hooks?.SessionStart?.some(OURS) ?? false;
      } catch { return false; }
    };
    const claude = have(path.join(home(io), '.claude', 'settings.json'));
    const codexDir = fs.existsSync(path.join(home(io), '.codex'));
    const codex = codexDir && have(path.join(home(io), '.codex', 'hooks.json'));
    const missing = [!claude ? 'claude-code' : '', codexDir && !codex ? 'codex' : ''].filter(Boolean);
    checks.push({ name: 'hooks', ok: true, warn: missing.length > 0 && (claude || !!codex), detail: !claude && !codex ? 'optional session-start hooks off' : missing.length ? `no session-start inbox hook for ${missing.join(', ')}` : 'a new session reads the unread inbox first', ...(missing.length ? { fix: `${CLI_NAME} hooks install` } : {}) });
  }
  {
    const ch = channelStatus(io);
    const ok = ch.state === 'registered' && ch.resolves;
    const bad = ch.state === 'registered' ? !ch.resolves : ch.state === 'unreadable';
    const detail = ok ? `registered with Claude Code (${ch.command}); start a session with ${START_FLAG}`
      : ch.state === 'registered' ? `registered, but ${ch.command} does not resolve`
      : ch.state === 'unreadable' ? `~/.claude.json is unreadable: ${ch.detail}`
      : 'optional Claude Code channel off. Use humanctl feed follow --here with any agent.';
    checks.push({ name: 'channel', ok: true, warn: bad, detail, ...(bad ? { fix: `${CLI_NAME} channel install` } : {}) });
  }
  // Session reporting requires a separate opt-in.
  if (process.platform === 'linux' || process.platform === 'darwin') {
    const files = serviceFiles(process.platform, home(io), pushCommand(CLI_BIN));
    const there = files.every((f) => fs.existsSync(f.path));
    checks.push({ name: 'sessions', ok: true, detail: there ? `session sharing enabled every ${INTERVAL_S} s` : 'optional session sharing off' });
  }
  const cfg = readConfig(io.env);
  if (!cfg.server || !cfg.token) {
    checks.push({ name: 'config', ok: false, detail: `no ${cfg.server ? 'token' : 'server'} is set on this machine`, fix: `${CLI_NAME} start for this computer, or humanctl login --server URL` });
    return done(['titles', 'reach', 'token', 'stream']);
  }
  const via = io.env.HUMANCTL_SERVER ? 'HUMANCTL_SERVER' : configPath(io.env);
  checks.push({ name: 'config', ok: true, detail: `${cfg.server} with a token (from ${via})` });
  if (process.platform === 'linux' || process.platform === 'darwin') {
    checks.push({ name: 'titles', ok: true, detail: 'session uploads omit titles and folder names by default. --titles shares up to 120 characters of each first prompt.' });
  }
  const f = io.fetch ?? fetch;
  try {
    const r = await f(`${cfg.server}/healthz`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`the server responded ${r.status}`);
    checks.push({ name: 'reach', ok: true, detail: 'the server answers /healthz' });
    // An older server sends no build, a body that does not parse is not a finding, and a checkout with no .git has no commit.
    const body = (await r.json().catch(() => null)) as { build?: unknown } | null;
    const theirs = typeof body?.build === 'string' && /^[0-9a-f]{7,40}$/.test(body.build) ? body.build.slice(0, 7) : null;
    const ours = root && !import.meta.filename.endsWith('.mjs') ? checkoutCommit(root) : null;
    if (theirs && ours && theirs !== ours) {
      checks.push({ name: 'build', ok: true, warn: true, detail: `this checkout is at ${ours}, the server runs ${theirs}`, fix: 'git pull --ff-only, then npm ci in product/' });
    }
  } catch (e) {
    checks.push({ name: 'reach', ok: false, detail: (e as Error).message, fix: `check the URL, that ${SERVER_NAME} serve is running, and that this machine is on the network it listens on (the tailnet for the token listener)` });
    return done(['token', 'stream']);
  }
  const client = createClient({ server: cfg.server, token: cfg.token, fetch: agentFetch(cfg, io) });
  try {
    const me = await client.me();
    const host = me.kind === 'token' ? me.host : null;
    checks.push({ name: 'token', ok: me.kind === 'token', detail: host ? `the server knows this machine as ${host}; scopes ${me.kind === 'token' ? me.scopes.join(', ') : ''}` : 'the credential is not an agent token' });
  } catch (e) {
    checks.push({ name: 'token', ok: false, detail: (e as Error).message, fix: `${CLI_NAME} login --server URL, then open the printed link and tap Allow` });
    return done(['stream']);
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  let hello = false;
  try {
    for await (const m of client.stream(undefined, ctl.signal)) { if (m.event === 'hello') { hello = true; break; } }
  } catch { /* an abort or a refusal: hello stays false */ }
  clearTimeout(timer);
  ctl.abort();
  checks.push({ name: 'stream', ok: hello, detail: hello ? `GET /api/stream answers, so ${CLI_NAME} feed follow will hear the person` : 'no hello from /api/stream in 5 s', ...(hello ? {} : { fix: `give the token feed.read (${SERVER_NAME} token scopes), or check a proxy that buffers responses` }) });
  return done();
}

/** posts voice <audio id> [--out FILE]: the recording behind a voice reply, as today's posts voice. */
export async function voiceCommand(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { out: { type: 'string' } }, 1);
  const id = positionals[0];
  if (!id || !/^[a-f0-9]{24}$/.test(id)) throw new UsageError('posts voice <audio id> [--out FILE]');
  const cfg = readConfig(io.env);
  if (!cfg.server || !cfg.token) throw new UsageError(`no server or token set: ${CLI_NAME} config --server <url> --token-stdin`);
  const res = await agentFetch(cfg, io)(`${cfg.server}/api/voice/${id}`, { redirect: 'error', headers: { authorization: `Bearer ${cfg.token}`, [CLIENT_HEADER]: clientHeader() }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) { io.err(`${CLI_NAME}: ${res.status === 404 ? 'no such voice note' : `the server responded ${res.status}`}`); return EXIT.failed; }
  const ext = ({ 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/aac': 'aac', 'audio/mpeg': 'mp3' } as Record<string, string>)[res.headers.get('content-type') ?? ''] ?? 'bin';
  const out = path.resolve(io.cwd, f.out ?? `voice-${id}.${ext}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(out, bytes);
  json(io, { ok: true, id, path: out, bytes: bytes.length });
  return EXIT.ok;
}
