// Only these fields leave the machine when someone opts into session sharing.
// Never include the folder or arbitrary filenames. Preserve actual session IDs
// so an inbox can recognize a running agent on the same host.
import { createHash } from 'node:crypto';
import os from 'node:os';

import { isNeedsYou, isWorking } from './need.ts';
import { listRecent } from './scan.ts';

const sessionId = (name: string): string =>
  /^(?:rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-)?[a-f0-9]{8}(?:-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?$/i.test(name)
    ? name : createHash('sha256').update(name).digest('hex').slice(0, 24);

export interface DigestSession {
  harness: string;
  id: string;
  repo: string;
  title: string;
  state: string;
  stateReason: string;
  tier: string;
  lastActiveMs: number;
  contextPct: number | null;
  costUSD: number | null;
  model?: string;
}

export interface Digest { needsYou: number; working: number; sessions: DigestSession[]; titles: boolean; generatedAt: string }

export function buildDigest(opts: { limit?: number; maxAgeH?: number; titles: boolean; home?: string; now?: number }): Digest {
  const home = opts.home ?? (process.env.HOME || os.homedir());
  const rows = listRecent({ maxAgeH: opts.maxAgeH ?? 72, limit: opts.limit ?? 60, home, ...(opts.now !== undefined ? { now: opts.now } : {}) });
  const titles = opts.titles;
  const sessions: DigestSession[] = rows.map((r) => ({
    harness: r.harness, id: sessionId(r.id), repo: '',
    title: titles ? String(r.title || '').slice(0, 120) : '',
    state: r.state, stateReason: titles ? String(r.stateReason || '').slice(0, 120) : '', tier: r.tier,
    lastActiveMs: r.lastActiveMs, contextPct: r.contextPct ?? null, costUSD: r.costUSD ?? r.apiEquivUSD ?? null,
    ...(r.model && /^[A-Za-z0-9_.:-]{1,64}$/.test(r.model) ? { model: r.model } : {}),
  }));
  return {
    needsYou: rows.filter(isNeedsYou).length,
    working: rows.filter(isWorking).length,
    sessions, titles, generatedAt: new Date(opts.now ?? Date.now()).toISOString(),
  };
}
