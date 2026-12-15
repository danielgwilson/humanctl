// Every log line and exception includes the build identifier. Use HUMANCTL_BUILD, then the commit read directly from
// .git, then "dev".

import path from 'node:path';

import { CLI_VERSION } from '@humanctl/api';
import { checkoutCommit } from '@humanctl/api/checkout-commit';

/** The repository root: product/apps/server/src is four folders down. */
export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..');

let cached: string | null = null;

export function serverBuild(root: string = REPO_ROOT, env: NodeJS.ProcessEnv = process.env): string {
  if (env.HUMANCTL_BUILD) return String(env.HUMANCTL_BUILD).slice(0, 40);
  if (import.meta.filename.endsWith('.mjs')) return CLI_VERSION;
  if (cached !== null && root === REPO_ROOT) return cached;
  const out = checkoutCommit(root) ?? 'dev';
  if (root === REPO_ROOT) cached = out;
  return out;
}

/** Normalize this machine's name for use as an origin host. */
export function machineHost(raw: string): string {
  const v = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+|[._-]+$/g, '').slice(0, 64);
  return v || 'unknown-host';
}
