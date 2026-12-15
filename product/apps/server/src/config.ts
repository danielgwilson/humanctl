// Server settings from flags and env. Secrets come only from env (the env
// file the service loads); they are never printed or written to the database.

import os from 'node:os';
import path from 'node:path';
import type { LocalSession } from './local.ts';


export interface ServerConfig {
  dataDir: string;
  host: string;
  port: number;
  /** The shared secret the sign-in proxy adds to every request. Proxy sign-in is off without it. */
  proxySecret: string | null;
  /** apps/web's built files; a placeholder page is served when the folder has no index.html. */
  webDist: string;
  /** Maximum simultaneous /api/stream connections per listener. Further requests get 503. */
  maxStreams: number;
  /**
   * Each pending answer, vote or reply stream holds a socket open. Limit these waits per listener to protect the
   * process's file descriptors. Defaults to MAX_WAITS and returns 503 at capacity.
   */
  maxWaits?: number;
  /**
   * Optional listener for remote agents (--ingest-port and --ingest-bind). It serves the API and /healthz, with no
   * browser page or proxy sign-in. Set to null to disable it.
   */
  ingest?: { host: string; port: number } | null;
  /** Binding the main listener beyond loopback requires --trust-network. */
  trustNetwork?: boolean;
  /** Extra host names allowed by --allow-host, in addition to addresses, localhost. */
  allowHosts?: string[];
  /** Redirect page loads from other allowed names to --canonical-host with HTTP 308. */
  canonicalHost?: string | null;
  /**
   * Only serve --throwaway on loopback with the placeholder owner can enable this. A local browser request with no
   * agent token or proxy secret then acts as that owner.
   */
  localOwner?: boolean;
  /** A persistent local feed requires browser sign-in, even on loopback. */
  localSession?: LocalSession;
}

export const MAX_STREAMS = 32;
/** Two listeners at 256 held waits plus 32 streams each stay well under 1024 file descriptors. */
export const MAX_WAITS = 256;

/** Default data folder for the server. Keep it separate from the legacy store at ~/.humanctl/hub. */
export const defaultDataDir = (home: string = process.env.HOME || os.homedir()): string => path.join(home, '.humanctl', 'public', 'server');
// Use a port allowed by the Fetch standard. Node's fetch and browsers reject blocked ports such as 4190
// (ManageSieve).
export const DEFAULT_PORT = 4747;

const portOf = (flag: string, raw: string): number => {
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`--${flag} ${raw} is not a port number`);
  return n;
};

export interface ServeFlags {
  data?: string | undefined; host?: string | undefined; port?: string | undefined; 'ingest-port'?: string | undefined; 'ingest-bind'?: string | undefined;
  'trust-network'?: boolean | undefined; 'allow-host'?: string | string[] | undefined; 'canonical-host'?: string | undefined;
}

const HOST_NAME = /^[a-z0-9.-]{1,253}$/;
const hostList = (flag: string, raw: string[]): string[] => raw.map((h) => {
  const v = h.trim().toLowerCase();
  if (!HOST_NAME.test(v)) throw new Error(`--${flag} ${h} is not a host name`);
  return v;
});

export function configFrom(flags: ServeFlags, env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = portOf('port', String(flags.port ?? DEFAULT_PORT));
  if (flags['ingest-bind'] !== undefined && flags['ingest-port'] === undefined) throw new Error('--ingest-bind goes with --ingest-port');
  const canonical = flags['canonical-host'] !== undefined ? hostList('canonical-host', [flags['canonical-host']])[0]! : null;
  const ingest = flags['ingest-port'] !== undefined ? { host: flags['ingest-bind'] ?? '127.0.0.1', port: portOf('ingest-port', flags['ingest-port']) } : null;
  const secret = String(env.HUMANCTL_PROXY_SECRET ?? '').trim();
  if (secret && secret.length < 32) throw new Error('HUMANCTL_PROXY_SECRET is set but shorter than 32 characters; use a long random value');
  return {
    dataDir: path.resolve(flags.data ?? env.HUMANCTL_DATA_DIR ?? defaultDataDir()),
    host: flags.host ?? '127.0.0.1',
    port,
    proxySecret: secret || null,
    webDist: import.meta.filename.endsWith('.mjs') ? path.resolve(import.meta.dirname, '../web') : path.resolve(import.meta.dirname, '..', '..', 'web', 'dist'),
    maxStreams: MAX_STREAMS,
    maxWaits: MAX_WAITS,
    ingest,
    trustNetwork: flags['trust-network'] === true,
    allowHosts: [...hostList('allow-host', ([] as string[]).concat(flags['allow-host'] ?? [])), ...(canonical ? [canonical] : [])],
    canonicalHost: canonical,
  };
}

/** A loopback bind: 127.0.0.0/8, ::1 or localhost. A throwaway opens its page without sign-in only on one (main.ts). */
export const loopbackBind = (host: string): boolean => host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
