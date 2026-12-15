// humanctl sessions install | uninstall | status
//
// Opt in to periodic session summaries using a per-user timer or launch agent.
//
//   Linux  ~/.config/systemd/user/humanctl-public-sessions-push.service   a oneshot that runs `sessions push`
//          ~/.config/systemd/user/humanctl-public-sessions-push.timer     every 120 s, 1 min after boot
//          then: systemctl --user daemon-reload; systemctl --user enable --now humanctl-public-sessions-push.timer
//   macOS  ~/Library/LaunchAgents/humanctl.public.sessions-push.plist     StartInterval 120, RunAtLoad
//          then: launchctl bootstrap gui/<uid> <plist>  (bootout first when it is already loaded)
//
// Pin scheduled uploads to the saved destination and credentials without
// copying a token into the service definition. Reinstall to approve a change.
// HUMANCTL_NO_SERVICE_MANAGER=1 writes the files without starting anything.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CLI_NAME } from '@humanctl/api';

import { UsageError } from '../args.ts';
import { configPath, readConfig, type CliConfig } from '../config.ts';
import { EXIT, report, type Io } from '../io.ts';

export const sessionPin = (cfg: CliConfig): string =>
  createHash('sha256').update(JSON.stringify([cfg.server, cfg.token, cfg.localId])).digest('hex');

export const INTERVAL_S = 120;
const UNIT = 'humanctl-public-sessions-push';
const LABEL = 'humanctl.public.sessions-push';
const MARK = 'Written by humanctl sessions install';
export type Platform = 'linux' | 'darwin';
export interface ServiceFile { path: string; text: string }

export const CLI_BIN = CLI_NAME;

/** The installed CLI on PATH: the first executable humanctl, by the path PATH names (links are not followed). */
export function findCli(pathVar: string | undefined): string | null {
  for (const dir of (pathVar ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const file = path.join(dir, CLI_BIN);
    try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) return file; } catch { /* not here */ }
  }
  return null;
}

/** The command each run executes: the installed CLI, then sessions push. */
export const pushCommand = (cli: string): string[] => [cli, 'sessions', 'push', '--no-titles'];

/** The unit's PATH: the CLI's own bin folder first (its `env node` finds the node installed beside it), then the system's. */
export const servicePath = (cli: string): string => [path.dirname(cli), ...(import.meta.filename.endsWith('.mjs') ? [path.dirname(process.execPath)] : []), '/usr/local/bin', '/usr/bin', '/bin'].join(':');

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const quote = (s: string): string => (/^[A-Za-z0-9_./=:@-]+$/.test(s) ? s : `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

/** The files install writes for a platform. `env` carries HUMANCTL_CONFIG when it is set, so a run reads the same settings. */
export function serviceFiles(platform: Platform, home: string, cmd: string[], env: Record<string, string> = {}): ServiceFile[] {
  const mark = `${MARK}; command: ${cmd[0] ?? ''}; remove with: ${CLI_NAME} sessions uninstall`;
  if (platform === 'linux') {
    const dir = path.join(home, '.config', 'systemd', 'user');
    const envLines = Object.entries(env).map(([k, v]) => `Environment=${quote(`${k}=${v}`)}\n`).join('');
    return [
      { path: path.join(dir, `${UNIT}.service`), text: `# ${mark}\n[Unit]\nDescription=humanctl: push this machine's sessions list\nAfter=network-online.target\n\n[Service]\nType=oneshot\nExecStart=${cmd.map(quote).join(' ')}\n${envLines}TimeoutStartSec=100\n` },
      { path: path.join(dir, `${UNIT}.timer`), text: `# ${mark}\n[Unit]\nDescription=humanctl: push this machine's sessions list every ${INTERVAL_S} s\n\n[Timer]\nOnBootSec=1min\nOnUnitActiveSec=${INTERVAL_S}s\nAccuracySec=10s\n\n[Install]\nWantedBy=timers.target\n` },
    ];
  }
  const logs = path.join(home, 'Library', 'Logs', `${UNIT}.log`);
  const envXml = Object.keys(env).length ? `  <key>EnvironmentVariables</key>\n  <dict>\n${Object.entries(env).map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>\n`).join('')}  </dict>\n` : '';
  return [{
    path: path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    text: `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${xml(mark)} -->\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>Label</key><string>${LABEL}</string>\n  <key>ProgramArguments</key>\n  <array>\n${cmd.map((a) => `    <string>${xml(a)}</string>\n`).join('')}  </array>\n${envXml}  <key>StartInterval</key><integer>${INTERVAL_S}</integer>\n  <key>RunAtLoad</key><true/>\n  <key>StandardOutPath</key><string>${xml(logs)}</string>\n  <key>StandardErrorPath</key><string>${xml(logs)}</string>\n</dict>\n</plist>\n`,
  }];
}

const ours = (file: string): boolean => { try { return fs.lstatSync(file).isFile() && fs.readFileSync(file, 'utf8').includes(MARK); } catch { return false; } };
/** The command an installed file runs, from its marker line. */
const commandOf = (file: string): string | null => { try { return /command: ([^;]+);/.exec(fs.readFileSync(file, 'utf8'))?.[1]?.replace(/&amp;/g, '&') ?? null; } catch { return null; } };
const runnable = (file: string): boolean => { try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; } };

function manager(io: Io, platform: Platform, args: string[][]): { ran: string[]; error?: string } {
  if (io.env.HUMANCTL_NO_SERVICE_MANAGER) return { ran: [] };
  const ran: string[] = [];
  for (const a of args) {
    const [cmd, ...rest] = a;
    const r = spawnSync(cmd!, rest, { encoding: 'utf8', timeout: 20_000 });
    ran.push(a.join(' '));
    // launchctl bootout of an agent that is not loaded fails; that is fine.
    if (r.status !== 0 && !(platform === 'darwin' && rest[0] === 'bootout')) return { ran, error: `${a.join(' ')}: ${(r.stderr || r.error?.message || `exit ${String(r.status)}`).trim().split('\n').pop()}` };
  }
  return { ran };
}

/** The lines that name what install wrote: one agent file on macOS, two units on Linux. */
function installedLines(platform: Platform, paths: string[]): string[] {
  if (platform === 'darwin') return [`Installed launch agent: ${paths[0]}`];
  return ['Installed systemd user timer:', ...paths.map((p) => `  ${p}`)];
}

export async function sessionsServiceCommand(verb: 'install' | 'uninstall' | 'status', io: Io, platform: string = process.platform): Promise<number> {
  if (platform !== 'linux' && platform !== 'darwin') throw new UsageError(`sessions ${verb} knows systemd (Linux) and launchd (macOS), not ${platform}; run sessions push --every ${INTERVAL_S} from this machine's own scheduler`);
  const home = io.env.HOME || os.homedir();
  const uid = String(process.getuid?.() ?? '');

  if (verb === 'status') {
    const files = serviceFiles(platform, home, pushCommand(CLI_BIN));
    const rows = files.map((f) => ({ path: f.path, state: !fs.existsSync(f.path) ? 'missing' : ours(f.path) ? 'installed' : 'not ours' }));
    const cmd = rows.some((r) => r.state === 'installed') ? commandOf(files[0]!.path) : null;
    const lost = cmd !== null && !runnable(cmd);
    const fix = lost ? `${cmd} is gone: put ${CLI_BIN} on PATH again, then run ${CLI_BIN} sessions install` : undefined;
    report(io, { ok: !lost, platform, every: INTERVAL_S, files: rows, ...(cmd !== null ? { command: { path: cmd, found: !lost } } : {}), ...(fix ? { fix } : {}) }, () => [
      ...rows.map((r) => `${r.state === 'installed' ? 'Installed' : r.state === 'missing' ? 'Missing' : 'Not ours'}: ${r.path}`),
      ...(cmd !== null ? [`Runs: ${cmd} every ${INTERVAL_S} s${lost ? ' (not found)' : ''}`] : []),
      ...(fix ? [`Fix: ${fix}`] : []),
    ]);
    return lost ? EXIT.failed : EXIT.ok;
  }

  const executable = import.meta.filename.endsWith('.mjs') ? path.resolve(import.meta.dirname, '../../bin/humanctl.mjs') : findCli(io.env.PATH);
  const cli = verb === 'install' ? executable : CLI_BIN;
  if (!cli) throw new UsageError(`${CLI_BIN} is not on PATH; the timer runs the installed CLI, so put it on PATH first, then run ${CLI_BIN} sessions install`);
  const env: Record<string, string> = { PATH: servicePath(cli), HUMANCTL_CONFIG: path.resolve(io.cwd, configPath(io.env)) };
  let destination = '';
  if (verb === 'install') {
    if (io.env.HUMANCTL_SERVER || io.env.HUMANCTL_TOKEN) throw new UsageError('sessions install needs saved settings. Remove HUMANCTL_SERVER and HUMANCTL_TOKEN, then check humanctl config.');
    const cfg = readConfig(io.env);
    if (!cfg.server || !cfg.token) throw new UsageError('Run humanctl start or login first. Check humanctl config before sharing sessions.');
    destination = cfg.server;
    env.HUMANCTL_SESSIONS_PIN = sessionPin(cfg);
    if ([cli, ...Object.values(env)].some((v) => /[\r\n%$]/.test(v))) throw new UsageError('Choose a service path without line breaks, % or $.');
  }
  const files = serviceFiles(platform, home, pushCommand(cli), env);
  const plist = files[0]!.path;

  const foreign = files.filter((f) => fs.lstatSync(f.path, { throwIfNoEntry: false }) && !ours(f.path));
  if (foreign.length) throw new UsageError(`not touched: ${foreign.map((f) => f.path).join(', ')} exists and was not written by sessions install`);

  if (verb === 'install') {
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.path), { recursive: true });
      const tmp = `${f.path}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, f.text, { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, f.path);
    }
    const m = manager(io, platform, platform === 'linux'
      ? [['systemctl', '--user', 'daemon-reload'], ['systemctl', '--user', 'enable', '--now', `${UNIT}.timer`]]
      : [['launchctl', 'bootout', `gui/${uid}/${LABEL}`], ['launchctl', 'bootstrap', `gui/${uid}`, plist]]);
    report(io, { ok: !m.error, destination, titles: false, installed: files.map((f) => f.path), command: pushCommand(cli).join(' '), every: INTERVAL_S, ran: m.ran, ...(m.error ? { error: m.error } : {}) }, () => [
      ...installedLines(platform, files.map((f) => f.path)),
      `Shares session activity across projects with ${destination}. No prompt excerpts or folder names.`,
      `Runs: ${pushCommand(cli).join(' ')} every ${INTERVAL_S} s`,
      ...m.ran.map((c) => `Ran: ${c}`),
      ...(m.error ? [`Failed: ${m.error}`] : []),
    ]);
    return m.error ? EXIT.failed : EXIT.ok;
  }

  const present = files.filter((f) => fs.existsSync(f.path));
  const m = present.length ? manager(io, platform, platform === 'linux'
    ? [['systemctl', '--user', 'disable', '--now', `${UNIT}.timer`]]
    : [['launchctl', 'bootout', `gui/${uid}/${LABEL}`]]) : { ran: [] as string[] };
  for (const f of present) fs.rmSync(f.path, { force: true });
  const reload = present.length && platform === 'linux' ? manager(io, platform, [['systemctl', '--user', 'daemon-reload']]) : { ran: [] as string[] };
  const ran = [...m.ran, ...reload.ran];
  report(io, { ok: !m.error, removed: present.map((f) => f.path), ran, ...(m.error ? { error: m.error } : {}) }, () => [
    ...(present.length ? present.map((f) => `Removed: ${f.path}`) : ['Nothing to remove: no sessions push timer is installed.']),
    ...ran.map((c) => `Ran: ${c}`),
    ...(m.error ? [`Failed: ${m.error}`] : []),
  ]);
  return m.error ? EXIT.failed : EXIT.ok;
}
