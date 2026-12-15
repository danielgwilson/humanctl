// Map GET /api/machines to SessionList at /sessions. Put the latest digest first, mark stale digests
// after three hours and show up to 25 sessions per machine. Prioritize sessions needing input
// and use the session ID when no title is available.

import { describe, expect, it } from 'vitest';

import type { DigestSession, MachineView } from '../src/lib/api';
import { parse, pathOf } from '../src/lib/route';
import { age, money, sessionsView } from '../src/lib/sessions';

const now = Date.UTC(2026, 11, 2, 19, 0);
const min = 60e3;
const s = (over: Partial<DigestSession> = {}): DigestSession => ({ harness: 'claude-code', id: '9e6e2956-f678', repo: '~/code/kiln', title: 'Fix the deploy', state: 'idle', stateReason: '', tier: 'hot', lastActiveMs: now - 30 * min, contextPct: 41.4, costUSD: 1.5, ...over });
const machine = (host: string, ts: number, sessions: DigestSession[], over: Partial<MachineView> = {}): MachineView => ({
  host, name: null, color: null, digest: { ts: new Date(ts).toISOString(), needsYou: sessions.filter((x) => x.state === 'need').length, working: sessions.filter((x) => x.state === 'work').length, titles: true, sessions }, ...over,
});

describe('the sessions list', () => {
  it('lists machines that pushed, newest digest first, with the summary line', () => {
    const v = sessionsView([
      machine('studio', now - 5 * 3600e3, [s({ state: 'work' })]),
      { host: 'desk', name: 'Office', color: null, digest: null },
      machine('studio-macbook-pro', now - 2 * min, [s({ state: 'work' }), s({ id: 'b', state: 'need' })], { name: 'Mac', color: 'indigo' }),
    ], now);
    expect(v.summary).toBe('2 working across 2 machines');
    expect(v.machines.map((m) => [m.name, m.kind, m.hue, m.when, m.stale, m.counts])).toEqual([
      ['Mac', 'laptop', 'indigo', 'digest 2m', false, '1 need · 1 working · 2 sessions'],
      ['studio', 'cloud', expect.any(String), 'digest 5h ago, stale', true, '0 need · 1 working · 1 session'],
    ]);
  });

  it('puts needs-input first, then the newest, 25 at most', () => {
    const many = Array.from({ length: 30 }, (_, i) => s({ id: `s${i}`, lastActiveMs: now - i * min }));
    many.push(s({ id: 'asks', state: 'need', lastActiveMs: now - 600 * min }));
    const rows = sessionsView([machine('studio', now, many)], now).machines[0]!.sessions;
    expect(rows).toHaveLength(25);
    expect(rows.slice(0, 3).map((r) => r.key)).toEqual(['claude-code:asks', 'claude-code:s0', 'claude-code:s1']);
  });

  it("shows state, repository, age, context usage and cost when available", () => {
    // Needs input first, then the newest: a, then c (30 minutes), then b (3 days).
    const [a, c, b] = sessionsView([machine('studio', now, [
      s({ state: 'need', lastActiveMs: now - 4 * min }),
      s({ id: 'x', state: 'block', contextPct: null, costUSD: 18.4, lastActiveMs: now - 3 * 86400e3 }),
      s({ id: 'y', state: 'strange', contextPct: null, costUSD: null, repo: '' }),
    ])], now).machines[0]!.sessions;
    expect(a).toMatchObject({ state: 'need', title: 'Fix the deploy', facts: 'needs input · ~/code/kiln · 4m · 41% · $1.50' });
    expect(b).toMatchObject({ state: 'block', facts: 'blocked · ~/code/kiln · 3d · $18' });
    expect(c).toMatchObject({ state: 'idle', facts: 'idle · 30m' });
  });

  it('names an untitled session by its harness and short id when the machine sent no titles', () => {
    const m = machine('studio', now, [s({ title: '' })]);
    m.digest!.titles = false;
    expect(sessionsView([m], now).machines[0]!.sessions[0]!.title).toBe('claude-code 9e6e2956');
    m.digest!.titles = true;
    expect(sessionsView([m], now).machines[0]!.sessions[0]!.title).toBe('9e6e2956-f678');
  });

  it('is empty with no summary when no machine pushed', () => {
    expect(sessionsView([{ host: 'mac', name: 'Mac', color: null, digest: null }], now)).toEqual({ summary: '', machines: [] });
  });

  it('formats age by elapsed time and rounds costs starting at ten dollars', () => {
    expect([age(now - 30e3, now), age(now - 5 * min, now), age(now - 3 * 3600e3, now), age(now - 2 * 86400e3, now), age(Number.NaN, now)]).toEqual(['now', '5m', '3h', '2d', '?']);
    expect([money(0.384), money(9.999), money(10), money(18.5)]).toEqual(['$0.38', '$10.00', '$10', '$19']);
  });

  it('opens at /sessions', () => {
    expect(parse('/sessions')).toEqual({ screen: 'sessions' });
    expect(pathOf({ screen: 'sessions' })).toBe('/sessions');
    expect(parse('/sessions/x')).toEqual({ screen: 'feed' });
  });
});
