// Show machines with digests, newest digest first. Flag digests older than three hours as stale.
// List up to 25 sessions per machine, prioritizing sessions needing input and then recent activity.
// Show per-machine counts and a total of working sessions across machines.

import type { SessionListMachine, SessionListRow, SessionState } from '@humanctl/ui/blocks/session-list';

import type { DigestSession, MachineView } from './api';
import { machineLook } from './posts';
import { plural } from './time';

const STALE_MS = 3 * 3600e3;
const ROWS = 25;
const WORDS: Record<SessionState, string> = { need: 'needs input', work: 'running', block: 'blocked', done: 'complete', idle: 'idle' };
const stateOf = (s: string): SessionState => (s === 'need' || s === 'work' || s === 'block' || s === 'done' ? s : 'idle');

/** Format elapsed time as "now", "5m", "3h" or "2d". */
export function age(t: number, now: number): string {
  if (!Number.isFinite(t)) return '?';
  const ms = Math.max(0, now - t);
  if (ms < 60e3) return 'now';
  if (ms < 3600e3) return `${Math.floor(ms / 60e3)}m`;
  if (ms < 86400e3) return `${Math.floor(ms / 3600e3)}h`;
  return `${Math.floor(ms / 86400e3)}d`;
}

/** Show cents below ten dollars and whole dollars from ten onward. */
export const money = (v: number): string => `$${v < 10 ? v.toFixed(2) : Math.round(v)}`;

/**
 * Sessions and Taste use the same title. For a missing title, use the ID if the machine sends
 * titles, otherwise use the harness and the first eight characters of the ID.
 */
export const sessionName = (s: Pick<DigestSession, 'title' | 'id' | 'harness'>, titles: boolean): string => s.title || (titles ? s.id : `${s.harness} ${s.id.slice(0, 8)}`);

/**
 * Name Taste groups using the machine digests. For an unknown session, show Session and the first
 * eight characters of its ID.
 */
export function sessionNamer(machines: readonly MachineView[]): (id: string) => string {
  const named = new Map<string, string>();
  for (const m of machines) for (const s of m.digest?.sessions ?? []) if (s.id && !named.has(s.id)) named.set(s.id, sessionName(s, m.digest!.titles));
  return (id) => named.get(id) ?? `Session ${id.slice(0, 8)}`;
}

function row(s: DigestSession, titles: boolean, now: number): SessionListRow {
  const state = stateOf(s.state);
  const facts = [WORDS[state], s.repo, age(s.lastActiveMs, now)];
  if (s.contextPct !== null) facts.push(`${Math.round(s.contextPct)}%`);
  if (s.costUSD !== null) facts.push(money(s.costUSD));
  return {
    key: `${s.harness}:${s.id}`,
    state,
    title: sessionName(s, titles),
    facts: facts.filter(Boolean).join(' · '),
  };
}

export interface SessionsView { summary: string; machines: SessionListMachine[] }

export function sessionsView(list: MachineView[], now: number = Date.now()): SessionsView {
  const fleet = list.filter((m) => m.digest).sort((a, b) => b.digest!.ts.localeCompare(a.digest!.ts));
  const working = fleet.reduce((n, m) => n + m.digest!.working, 0);
  return {
    summary: fleet.length ? `${working} working across ${plural(fleet.length, 'machine')}` : '',
    machines: fleet.map((m) => {
      const d = m.digest!;
      const look = machineLook(m.host, m);
      const stale = now - Date.parse(d.ts) > STALE_MS;
      const rows = d.sessions.slice().sort((a, b) => (a.state === 'need' ? -1 : 0) - (b.state === 'need' ? -1 : 0) || b.lastActiveMs - a.lastActiveMs).slice(0, ROWS);
      return {
        host: m.host, name: look.name, kind: look.kind, hue: look.hue,
        // Flag stale digests inline, for example "digest 4h ago, stale".
        when: `digest ${age(Date.parse(d.ts), now)}${stale ? ' ago, stale' : ''}`,
        stale,
        counts: `${d.needsYou} need · ${d.working} working · ${plural(d.sessions.length, 'session')}`,
        sessions: rows.map((s) => row(s, d.titles, now)),
      };
    }),
  };
}
