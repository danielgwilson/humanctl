// Preserve the original character rules for host and workspace because they identify items.
// During import, retain full names and origin fields even beyond the older 64 and 80 character
// limits. Keep the original record alongside each event in import_records.raw.

import crypto from 'node:crypto';

import { obj, type J } from '../sql.ts';

const SAFE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const BOARD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
export const DB_SEGMENT_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
export const THREAD_TYPES = ['post', 'ask', 'note', 'artifact'];

export const isSafeName = (v: unknown): v is string => typeof v === 'string' && SAFE_NAME_RE.test(v) && v !== '.' && v !== '..';
export const safeHost = (raw: unknown): string => String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+|[._-]+$/g, '') || 'unknown-host';
export const safeWorkspace = (raw: unknown): string => String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+|[._-]+$/g, '') || 'default';
export const sha256 = (b: string | Uint8Array): string => crypto.createHash('sha256').update(b).digest('hex');

export function normalizeOrigin(raw: unknown): J | null {
  const o = obj(raw);
  if (!o || typeof o.host !== 'string' || !o.host) return null;
  const out: J = { host: safeHost(o.host), workspace: safeWorkspace(o.workspace) };
  for (const k of ['harness', 'session', 'cwd', 'repo', 'project', 'agent']) {
    const v = o[k];
    if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

export const voterSlug = (name: string): string => String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** Drops keys whose value is undefined, so payloads hash the same however they were built. */
export function strip<T extends J>(o: T): T {
  const out: J = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as T;
}
