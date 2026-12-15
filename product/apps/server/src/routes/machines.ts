// `humanctl sessions push` replaces a machine's cached digest without recording an event. `machines set` records the
// machine name in a machine.set event. The sessions page and `machines list` read both.

import type { DatabaseSync } from 'node:sqlite';

import { foldDigest, MACHINE_COLORS, machineRoutes, type DigestSession, type MachineDigest, type MachineView } from '@humanctl/api';
import { parseJson, Statements } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { hideMatches, hideState, type HideMatch, type Origin } from '../reads/hidden.ts';
import { showsHidden } from '../reads/hidden-list.ts';
import { write } from '../write.ts';

/** Omit the person's own writes and the GitHub reporter from the machine list. */
const NOT_MACHINES = new Set(['hub', 'github', 'unknown-host']);

const colorOf = (v: unknown): MachineView['color'] => ((MACHINE_COLORS as readonly unknown[]).includes(v) ? (v as MachineView['color']) : null);

function digestOf(row: Record<string, unknown> | undefined): MachineDigest | null {
  if (!row) return null;
  return {
    ts: String(row.ts),
    needsYou: Number(row.needs_you),
    working: Number(row.working),
    titles: row.titles === 1,
    sessions: parseJson(row.sessions, []),
  };
}

/** A session's source for the hide rules: its harness, its machine, and its repo as sent (`~/code/kiln`) or by its
 * folder's name (`kiln`), so a rule from hiding a post's project matches the sessions in that repo. */
const sessionOrigin = (s: DigestSession, host: string): Origin => {
  const folder = s.repo.replace(/\/+$/, '').split('/').pop() ?? '';
  return { harness: s.harness, host, ...(s.repo ? { repo: s.repo } : {}), ...(folder ? { project: folder } : {}) };
};

/** The session reader identifies Claude Code as claude-code. CLI posts use claude. */
const CLAUDE = new Set(['claude', 'claude-code']);
/** A rule as it applies to a session: a harness naming Claude Code in either form matches the session's. */
const forSession = (m: HideMatch, s: DigestSession): HideMatch => (m.harness && CLAUDE.has(m.harness) && CLAUDE.has(s.harness) ? { ...m, harness: s.harness } : m);

/** The digest with sessions from hidden sources left out and its counts taken again, or marked when shown. */
function visibleDigest(d: MachineDigest, host: string, rules: HideMatch[], show: boolean): MachineDigest {
  if (!rules.length) return d;
  const hidden = (s: DigestSession): boolean => rules.some((m) => hideMatches(forSession(m, s), sessionOrigin(s, host)));
  if (show) return { ...d, sessions: d.sessions.map((s) => (hidden(s) ? { ...s, hidden: true } : s)) };
  const sessions = d.sessions.filter((s) => !hidden(s));
  if (sessions.length === d.sessions.length) return d;
  const live = (s: DigestSession): boolean => s.tier !== 'archived';
  return { ...d, sessions, needsYou: sessions.filter((s) => s.state === 'need' && live(s)).length, working: sessions.filter((s) => s.state === 'work' && live(s)).length };
}

/** Every machine that posted, pushed a digest or has a name; one host when `only` is set (a token). Hidden sources
 * stay out unless `showHidden` (reads/hidden.ts: a rule names harness, repo and host, and every field it names must match). */
export function machineList(db: DatabaseSync, ownerId: string, only?: string, showHidden = false): MachineView[] {
  const rules = hideState(db, ownerId).rules;
  const q = new Statements(db);
  const hosts = new Set<string>();
  const add = (rows: Record<string, unknown>[]): void => { for (const r of rows) hosts.add(String(r.host)); };
  for (const table of ['posts', 'asks', 'artifacts', 'machines', 'machine_digests']) add(q.all(`SELECT DISTINCT host FROM ${table} WHERE owner_id = ?`, ownerId));
  return [...hosts]
    .filter((h) => !NOT_MACHINES.has(h) && (only === undefined || h === only))
    // A rule on the machine alone hides all of it, as it hides every post from there.
    .filter((h) => showHidden || !rules.some((r) => hideMatches(r, { host: h })))
    .sort()
    .map((host) => {
      const m = q.get('SELECT name, color FROM machines WHERE owner_id = ? AND host = ?', ownerId, host);
      const d = digestOf(q.get('SELECT * FROM machine_digests WHERE owner_id = ? AND host = ?', ownerId, host));
      return { host, name: typeof m?.name === 'string' ? m.name : null, color: colorOf(m?.color), digest: d ? visibleDigest(d, host, rules, showHidden) : null };
    });
}

export function machineRoutesOn(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  const q = new Statements(db);

  app.openapi(machineRoutes.machineList, (c) => {
    const a = c.get('actor');
    const d = can(a, 'machines.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    return c.json({ machines: machineList(db, a.ownerId, a.kind === 'token' ? a.host : undefined, showsHidden(a, c.req.valid('query'))) }, 200);
  });

  app.openapi(machineRoutes.machineSet, (c) => {
    const a = c.get('actor');
    const { host } = c.req.valid('param');
    const d = can(a, 'machine.set', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (NOT_MACHINES.has(host)) return c.json({ ok: false as const, error: `${host} is not a machine` }, 400);
    const { name, color } = c.req.valid('json');
    write(deps, a, a.kind === 'user' ? 'page' : 'api', [{ type: 'machine.set', payload: { host, ...(name !== undefined ? { name } : {}), ...(color !== undefined ? { color } : {}) } }]);
    const m = q.get('SELECT name, color FROM machines WHERE owner_id = ? AND host = ?', a.ownerId, host);
    const dg = q.get('SELECT * FROM machine_digests WHERE owner_id = ? AND host = ?', a.ownerId, host);
    return c.json({ host, name: typeof m?.name === 'string' ? m.name : null, color: colorOf(m?.color), digest: digestOf(dg) }, 200);
  });

  app.openapi(machineRoutes.digestClear, (c) => {
    const a = c.get('actor');
    const { host } = c.req.valid('param');
    const d = can(a, 'digest.put', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    q.run('DELETE FROM machine_digests WHERE owner_id = ? AND host = ?', a.ownerId, host);
    return c.json({ ok: true as const, host }, 200);
  });

  app.openapi(machineRoutes.digestPut, (c) => {
    const a = c.get('actor');
    const { host } = c.req.valid('param');
    const d = can(a, 'digest.put', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const req = c.req.valid('json');
    const ts = new Date().toISOString();
    const dg = foldDigest(req, ts);
    // Record the host, the fleet workspace and the caller as the digest origin. Omit folder and repo.
    const origin = { host, workspace: 'fleet', ...(req.origin ?? {}) };
    q.run(`INSERT OR REPLACE INTO machine_digests (owner_id, host, ts, needs_you, working, titles, sessions, origin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      a.ownerId, host, ts, dg.needsYou, dg.working, dg.titles ? 1 : 0, JSON.stringify(dg.sessions), JSON.stringify(origin));
    return c.json({ ok: true as const, host, ts, sessions: dg.sessions.length, titles: dg.titles }, 200);
  });
}
