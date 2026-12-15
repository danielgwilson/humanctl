// Keep the server URL and machine token in ~/.humanctl/public/cli.json (0600).
// HUMANCTL_CONFIG picks another file. HUMANCTL_SERVER overrides the destination
// for one process and requires a separate token via HUMANCTL_TOKEN.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { refuseLiveStore } from '@humanctl/db/guard';

export interface CliConfig { server?: string; token?: string; host?: string; localProof?: string; localId?: string }

export const configEnv = (env: NodeJS.ProcessEnv = process.env): string | undefined => env.HUMANCTL_CONFIG || undefined;

export const configPath = (env: NodeJS.ProcessEnv = process.env): string =>
  configEnv(env) || path.join(env.HOME || os.homedir(), '.humanctl', 'public', 'cli.json');

/** The settings file exists and is not JSON (or not an object). */
export class CorruptConfigError extends Error {
  readonly file: string;
  constructor(file: string) {
    super(`the settings file ${file} is corrupt (not a JSON object); fix it, or run humanctl config --clear to remove it`);
    this.file = file;
  }
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): CliConfig {
  // A server named in the env (or by --server, run.ts) gets only the env's token: the file's token is for the
  // file's server, and must never go to another address.
  if (env.HUMANCTL_SERVER) return { server: env.HUMANCTL_SERVER.replace(/\/+$/, ''), ...(env.HUMANCTL_TOKEN ? { token: env.HUMANCTL_TOKEN } : {}) };
  let file: CliConfig = {};
  let raw: string | null = null;
  try { raw = fs.readFileSync(configPath(env), 'utf8'); } catch { /* no file yet */ }
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      file = parsed as CliConfig;
    } catch { throw new CorruptConfigError(configPath(env)); }
  }
  return { ...file, ...(env.HUMANCTL_TOKEN ? { token: env.HUMANCTL_TOKEN, host: undefined } : {}) };
}

export function writeConfig(next: CliConfig, env: NodeJS.ProcessEnv = process.env): string {
  const file = configPath(env);
  refuseLiveStore(file, 'CLI settings file');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
  return file;
}

/** A token as it may be shown: its first 10 characters. */
export const masked = (token: string | undefined): string | null => (token ? `${token.slice(0, 10)}...` : null);

/** Removes the settings file; nothing else under ~/.humanctl. */
export function clearConfig(env: NodeJS.ProcessEnv = process.env): string {
  const file = configPath(env);
  refuseLiveStore(file, 'CLI settings file');
  fs.rmSync(file, { force: true });
  return file;
}
