// GET lists hidden items, boards and sources. POST changes one of them with a single hide.set event. The owner can
// manage all hosts. An agent token can manage only its own host.

import { CLI_NAME, routes, type HideRequest } from '@humanctl/api';
import { decideHidden, hisMark, type HiddenMark, parseJson, Statements, type J, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { artifactRow } from '../files/lookup.ts';
import { LOCKED, lockedFor } from '../lock/gate.ts';
import { getBoardRow } from '../reads/boards.ts';
import { hiddenList, hiddenSummary } from '../reads/hidden-list.ts';
import { boardHidden, boardOfPost, hideMatchFrom, hideMatches, hideState, itemHidden, originOf, type Origin } from '../reads/hidden.ts';
import { getItemRow, itemKey } from '../reads/posts.ts';
import { write } from '../write.ts';

/** A rule's key, as the import writes it (packages/db/src/import/feed.ts): one rule per exact match. */
export const sourceKey = (m: { harness?: string | undefined; repo?: string | undefined; host?: string | undefined }): string =>
  `harness=${m.harness ?? ''}|repo=${m.repo ?? ''}|host=${m.host ?? ''}`;

export type Payload = { scope: 'source' | 'item' | 'board'; key: string; hidden: boolean; match?: J };

const markOf = (r: Row | undefined): HiddenMark => (r ? { hidden: r.hidden === 1, setBy: r.set_by === 'agent' || r.set_by === 'person' ? r.set_by : null } : null);

/**
 * An agent cannot hide something the owner explicitly chose to show. Use the same rule as the projector.
 */
export function tokenHideRefusal(db: DatabaseSync, ownerId: string, p: Payload, what: string): { status: 403; error: string } | null {
  const row = new Statements(db).get('SELECT hidden, set_by FROM hidden WHERE owner_id = ? AND scope = ? AND key = ?', ownerId, p.scope, p.key);
  return decideHidden(markOf(row), 'agent', true).refusal === 'his-show' ? { status: 403, error: `only the owner can hide ${what} again because they chose to show it` } : null;
}

/**
 * Agents cannot override the owner's marks or rules, including source rules that hide individual items or boards.
 * Treat marks that predate set_by as choices made by the owner. Report a request that would change nothing.
 */
export function tokenShowRefusal(db: DatabaseSync, ownerId: string, p: Payload, what: string, origin: Origin | undefined, boardId?: string): { status: 403 | 404; error: string } | null {
  const q = new Statements(db);
  const row = q.get('SELECT hidden, set_by FROM hidden WHERE owner_id = ? AND scope = ? AND key = ?', ownerId, p.scope, p.key);
  const his = (r: Row | undefined): boolean => hisMark(markOf(r));
  if (p.scope === 'source') {
    if (!row) return { status: 404, error: `no rule on this machine to lift for ${what}` };
    return his(row) ? { status: 403, error: `only the owner can remove the rule they set for ${what}` } : null;
  }
  const h = hideState(db, ownerId);
  const hidden = p.scope === 'board' ? boardHidden(h, { id: p.key, origin }) : itemHidden(h, p.key, origin, boardId);
  if (!hidden) return { status: 404, error: `${what} is not hidden` };
  if (decideHidden(markOf(row), 'agent', false).refusal === 'his-hide') return { status: 403, error: `only the owner can unhide ${what} because they hid it` };
  // The projector deletes an agent's mark without adding a visible mark. The owner's board mark or source rule still
  // takes precedence.
  if (boardId && h.boards.get(boardId) === true) {
    const b = q.get(`SELECT set_by FROM hidden WHERE owner_id = ? AND scope = 'board' AND key = ?`, ownerId, boardId);
    if (his(b)) return { status: 403, error: `the owner hid board ${boardId}. Only the owner can unhide ${what}` };
  }
  const rules = q.all(`SELECT match, set_by FROM hidden WHERE owner_id = ? AND scope = 'source' AND hidden = 1`, ownerId)
    .filter((r) => { const m = hideMatchFrom(parseJson<unknown>(r.match, null)); return !!m && hideMatches(m, origin); });
  return rules.some(his) ? { status: 403, error: `only the owner can unhide ${what} because their rule hides it` } : null;
}

/**
 * An agent's show that its own rule still blocks: the line saying which rule and how to lift it, or null. The show
 * takes off the agent's own mark only (the projector), so a rule an agent set keeps the item or board hidden.
 */
export function ownRuleNote(db: DatabaseSync, ownerId: string, what: string, origin: Origin | undefined): string | null {
  const m = new Statements(db).all(`SELECT match FROM hidden WHERE owner_id = ? AND scope = 'source' AND hidden = 1 AND set_by = 'agent'`, ownerId)
    .map((r) => hideMatchFrom(parseJson<unknown>(r.match, null)))
    .find((x): x is NonNullable<typeof x> => !!x && hideMatches(x, origin));
  if (!m) return null;
  const lift = ['unhide --source', ...(m.harness ? [`--harness ${m.harness}`] : []), ...(m.repo ? [`--repo ${m.repo}`] : [])].join(' ');
  return `stays hidden: your rule ${Object.entries(m).map(([k, v]) => `${k}=${v}`).join(' ')} hides ${what}; lift it with ${CLI_NAME} ${lift}`;
}

export function hiddenRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;

  // The owner can list hidden content across hosts. An agent sees only its own host's content.
  app.openapi(routes.hiddenGet, (c) => {
    const a = c.get('actor');
    const d = can(a, 'hidden.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const host = a.kind === 'token' ? a.host : null;
    return c.json({ ok: true as const, hidden: hiddenSummary(db, a.ownerId, true, undefined, host), list: hiddenList(db, a.ownerId, host) }, 200);
  });

  // For agent tokens, can() checks the host before allowing a change.
  app.openapi(routes.hiddenSet, (c) => {
    const a = c.get('actor');
    const body: HideRequest = c.req.valid('json');
    // The lock applies only when making content visible.
    if (!body.hidden && lockedFor(c, deps)) return c.json(LOCKED, 401);
    let payload: Payload;
    let host: string | null;
    let refusal: (() => { status: 403 | 404; error: string } | null) | null;
    let stillHidden: (() => string | null) | null = null;
    if (body.scope === 'source') {
      // A token's rule is on its own machine: with no host named, the token's.
      const match = hideMatchFrom(a.kind === 'token' && body.match.host === undefined ? { ...body.match, host: a.host } : body.match);
      if (!match) return c.json({ ok: false as const, error: 'a source rule needs match.harness, match.repo or match.host' }, 400);
      host = match.host ?? null;
      payload = { scope: 'source', key: sourceKey(match), match: { ...match }, hidden: body.hidden };
      const srcWhat = `source ${Object.entries(match).map(([k, v]) => `${k}=${v}`).join(' ')}`;
      refusal = a.kind === 'token' ? () => (body.hidden ? tokenHideRefusal(db, a.ownerId, payload, srcWhat) : tokenShowRefusal(db, a.ownerId, payload, srcWhat, undefined)) : null;
    } else if (body.scope === 'item') {
      const found = body.type === 'artifact' ? artifactRow(db, a.ownerId, body.host, body.workspace, body.id) : getItemRow(db, a.ownerId, body.type, body.host, body.workspace, body.id);
      host = body.host;
      const d = can(a, 'hide.set', host);
      if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
      if (!found) return c.json({ ok: false as const, error: `no such ${body.type}` }, 404);
      payload = { scope: 'item', key: body.type === 'artifact' ? `artifact:${body.host}/${body.workspace}/${body.id}` : itemKey(body.type, body.host, body.workspace, body.id), hidden: body.hidden };
      const it = found;
      refusal = a.kind === 'token' ? () => (body.hidden ? tokenHideRefusal(db, a.ownerId, payload, `${body.type} ${body.id}`) : tokenShowRefusal(db, a.ownerId, payload, `${body.type} ${body.id}`, originOf(it), body.type === 'post' ? boardOfPost(it) ?? undefined : undefined)) : null;
      if (a.kind === 'token' && !body.hidden) stillHidden = () => ownRuleNote(db, a.ownerId, `${body.type} ${body.id}`, originOf(it));
    } else {
      const row = getBoardRow(db, a.ownerId, body.boardId);
      host = row && typeof row.host === 'string' ? row.host : null;
      const d = can(a, 'hide.set', row ? host : undefined);
      if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
      if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
      payload = { scope: 'board', key: body.boardId, hidden: body.hidden };
      refusal = a.kind === 'token' ? () => (body.hidden ? tokenHideRefusal(db, a.ownerId, payload, `board ${body.boardId}`) : tokenShowRefusal(db, a.ownerId, payload, `board ${body.boardId}`, originOf(row))) : null;
      if (a.kind === 'token' && !body.hidden) stillHidden = () => ownRuleNote(db, a.ownerId, `board ${body.boardId}`, originOf(row));
    }
    const d = can(a, 'hide.set', a.kind === 'token' ? host : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const no = refusal?.();
    if (no) return c.json({ ok: false as const, error: no.error }, no.status);
    write(deps, a, a.kind === 'user' ? 'page' : 'api', [{ type: 'hide.set', payload }]);
    const note = stillHidden?.() ?? null;
    return c.json({ ok: true as const, hidden: hiddenSummary(db, a.ownerId, true, undefined, a.kind === 'token' ? a.host : null), ...(note ? { note } : {}) }, 200);
  });
}
