// Compatibility commands for older scripts. The Feed needs no init.
// Server commands run the matching executable from this package.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLI_NAME, MEDIA_TYPES, extOf, SERVER_NAME } from '@humanctl/api';

import { looksLikeLongOption, parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, type Io } from '../io.ts';
import { workspaceFor } from '../origin.ts';
import { pushId } from '../push-id.ts';

const stop = (io: Io, line: string): number => { io.err(`${CLI_NAME}: ${line}`); return EXIT.failed; };

export function initCommand(argv: string[], io: Io): number {
  if (argv.filter((a) => !a.startsWith('-')).length > 1) throw new UsageError('init [dir]');
  json(io, { ok: true, line: 'Run humanctl start for your feed. For a 0.20 file workspace use humanctl files init.' });
  return EXIT.ok;
}

export function statusCommand(_argv: string[], io: Io): number {
  return stop(io, `status listed this folder's asks and artifacts; they live on the server now: ${CLI_NAME} feed list --needs-you`);
}

/** The server's command on this machine: its binary on PATH, or the server package beside this CLI. */
function serverMain(env: NodeJS.ProcessEnv): string[] | null {
  if (import.meta.filename.endsWith('.mjs')) return [process.execPath, path.resolve(import.meta.dirname, '../../bin/humanctl-server.mjs')];
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    for (const name of ['humanctl-server']) { const p = path.join(dir, name); if (dir && fs.existsSync(p)) return [p]; }
  }
  try {
    const main = fileURLToPath(import.meta.resolve('@humanctl/server/main'));
    return fs.existsSync(main) ? [process.execPath, '--disable-warning=ExperimentalWarning', main] : null;
  } catch { return null; }
}

/** Today's flags, renamed for the server's command; --dir named today's store and is the server's --data now. */
function serverArgs(argv: string[], names: Record<string, string>): string[] {
  return argv.map((a) => { const m = /^--([a-z-]+)(=.*)?$/.exec(a); return m && names[m[1]!] ? `--${names[m[1]!]}${m[2] ?? ''}` : a; });
}

export function tokensCommand(argv: string[], io: Io): number {
  const [sub, ...rest] = argv;
  const verb = sub === 'new' ? 'issue' : sub === 'list' || sub === 'revoke' ? sub : null;
  if (!verb) throw new UsageError('tokens new --host name [--label text] | list | revoke <prefix|host>');
  const server = serverMain(io.env);
  if (!server) return stop(io, `tokens are kept by the server: run ${SERVER_NAME} token ${verb} on its machine`);
  const r = spawnSync(server[0]!, [...server.slice(1), 'token', verb, ...serverArgs(rest, { dir: 'data' })], { env: io.env, cwd: io.cwd, encoding: 'utf8' });
  for (const l of (r.stdout ?? '').split('\n').filter(Boolean)) io.out(l);
  for (const l of (r.stderr ?? '').split('\n').filter(Boolean)) io.err(l);
  return r.status ?? EXIT.failed;
}

export async function serveCommand(argv: string[], io: Io): Promise<number> {
  if (argv[0] !== undefined && !argv[0].startsWith('-')) return stop(io, `serve <dir> served a folder as a static site; use any static file server for ${argv[0]}`);
  const server = serverMain(io.env);
  if (!server) return stop(io, `the server is its own command: run ${SERVER_NAME} serve on its machine`);
  const args = argv.filter((a) => a !== '--open');
  if (args.length !== argv.length) io.err(`${CLI_NAME}: --open is not taken; open the address it prints`);
  // --dir is today's throwaway server (the skill's `serve --port 4393 --dir "$(mktemp -d)"`): a new or empty folder
  // gets a store and a token for this machine, printed in the first line; see the server's serve --throwaway.
  const throwaway = args.some((a) => a === '--dir' || a.startsWith('--dir='));
  const child = spawn(server[0]!, [...server.slice(1), 'serve', ...serverArgs(args, { dir: 'data', bind: 'host' }), ...(throwaway ? ['--throwaway'] : [])], { env: io.env, cwd: io.cwd, stdio: 'inherit' });
  const pass = (sig: NodeJS.Signals) => (): void => { child.kill(sig); };
  process.on('SIGINT', pass('SIGINT')); process.on('SIGTERM', pass('SIGTERM'));
  return new Promise((r) => child.on('exit', (code) => r(code ?? EXIT.failed)));
}

const slug = (v: string): string => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
const titleFromId = (id: string): string => id.split(/[-_]/g).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');

/** artifact put <file> [--id ID] [--title text] [--workspace dir]: today's form (bin/humanctl.ts putArtifact). */
export async function artifactPut(argv: string[], io: Io): Promise<number> {
  // Refuse unsupported flags before opening a file. In particular, artifact put has no --dry-run.
  const { values: f, positionals } = parse(argv, {
    id: { type: 'string' }, title: { type: 'string' }, workspace: { type: 'string' },
    summary: { type: 'string' }, kind: { type: 'string' }, status: { type: 'string' }, label: { type: 'string', multiple: true }, pin: { type: 'boolean' },
  }, 1, looksLikeLongOption);
  const file = positionals[0];
  if (!file) throw new UsageError('artifact put <file> [--id ID] [--title text] [--workspace dir]');
  const src = path.resolve(io.cwd, file);
  if (!fs.existsSync(src)) return stop(io, `Artifact source not found: ${src}`);
  const name = path.basename(src);
  if (!MEDIA_TYPES[extOf(name)]) return stop(io, `${name}: an artifact is a png, jpg, gif, webp, html or md file`);
  // Today's id: the file's name without its extension, slugged, or --id.
  const id = slug(f.id ?? path.basename(src, path.extname(src))) || 'artifact';
  const dropped = (['summary', 'kind', 'status', 'label', 'pin'] as const).filter((k) => f[k] !== undefined);
  if (dropped.length) io.err(`${CLI_NAME}: ${dropped.map((k) => `--${k}`).join(', ')} ${dropped.length === 1 ? 'is' : 'are'} not kept by this server; the file goes up without ${dropped.length === 1 ? 'it' : 'them'}`);
  const { client, cfg } = clientFor(io);
  const host = await hostOf(client, cfg);
  const workspace = workspaceFor(f.workspace !== undefined ? path.resolve(io.cwd, f.workspace) : io.cwd);
  const title = f.title ?? titleFromId(id);
  const at = new Date().toISOString();
  const put = await client.putArtifact(host, workspace, id, { name, title, content: fs.readFileSync(src).toString('base64') }, pushId('artifact.put', id, at));
  json(io, {
    ok: true,
    artifact: { id: put.id, title, kind: MEDIA_TYPES[extOf(name)] === 'image' ? 'image' : 'preview', render: { type: MEDIA_TYPES[extOf(name)], entry: name }, updatedAt: at },
    hub: { pushed: true, url: cfg.server },
    use: `${CLI_NAME} post "title" --artifact ${put.id}`,
  });
  return EXIT.ok;
}
