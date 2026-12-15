// Who am I, and the owner's agent tokens (issue, list, change scopes, revoke).

import crypto from 'node:crypto';

import { DEFAULT_SCOPES, routes, type TokenView } from '@humanctl/api';
import { parseJson, Statements, type Row } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { Actor, AppEnv, Deps } from '../context.ts';
import { tokenSeen } from '../link-store.ts';
import { hideMatches, hideState } from '../reads/hidden.ts';
import { showsHidden } from '../reads/hidden-list.ts';
import { write } from '../write.ts';

const tokenView = (r: Row, lastUsedAt: string | null = null): TokenView => ({
  tokenId: String(r.token_id), prefix: String(r.prefix), host: String(r.host), label: typeof r.label === 'string' ? r.label : null,
  scopes: parseJson<string[]>(r.scopes, []), createdAt: String(r.created_at), revokedAt: typeof r.revoked_at === 'string' ? r.revoked_at : null,
  lastUsedAt,
});

/** Each token's last use: the newest of its last write in the log and its last request since this server started. */
export function tokenLastUse(deps: Deps, ownerId: string): (tokenId: string) => string | null {
  const wrote = new Map(new Statements(deps.folder.db).all("SELECT actor, MAX(created_at) AS at FROM events WHERE owner_id = ? AND actor LIKE 'token:%' GROUP BY actor", ownerId).map((r) => [String(r.actor).slice(6), String(r.at)] as const));
  const seen = tokenSeen(deps);
  return (id) => [wrote.get(id), seen.get(id)].filter((x): x is string => !!x).sort().at(-1) ?? null;
}

/** Issues a token as `actor` (the person): its event, and the token itself, shown once. Shared with routes/link.ts. */
export function issueToken(deps: Deps, actor: Actor, req: { host: string; label?: string | undefined; scopes: string[] }): { token: string; view: TokenView } {
  const token = `hct_${crypto.randomBytes(24).toString('hex')}`;
  const sha = crypto.createHash('sha256').update(token).digest('hex');
  const tokenId = `tok_${crypto.createHash('sha256').update(`token\n${sha}`).digest('hex').slice(0, 20)}`;
  write(deps, actor, 'api', [{ type: 'token.issue', payload: {
    tokenId, sha256: sha, prefix: token.slice(0, 10), host: req.host, ...(req.label ? { label: req.label } : {}),
    scopes: req.scopes, ...(actor.kind === 'user' ? { createdByUserId: actor.userId } : {}),
  } }]);
  const row = new Statements(deps.folder.db).get('SELECT * FROM agent_tokens WHERE owner_id = ? AND token_id = ?', actor.ownerId, tokenId)!;
  return { token, view: tokenView(row) };
}

export function sessionRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  const q = new Statements(db);
  const tokenRow = (ownerId: string, tokenId: string): Row | undefined => q.get('SELECT * FROM agent_tokens WHERE owner_id = ? AND token_id = ?', ownerId, tokenId);

  app.openapi(routes.me, (c) => {
    const a = c.get('actor');
    if (a.kind === 'user') return c.json({ kind: 'user' as const, userId: a.userId, email: a.email, name: a.name, voterId: a.voterId, auth: a.auth }, 200);
    return c.json({ kind: 'token' as const, tokenId: a.tokenId, host: a.host, scopes: a.scopes, auth: a.auth }, 200);
  });

  app.openapi(routes.tokenIssue, (c) => {
    const a = c.get('actor');
    const d = can(a, 'token.manage');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const body = c.req.valid('json');
    const { token, view } = issueToken(deps, a, { host: body.host, label: body.label, scopes: body.scopes ?? DEFAULT_SCOPES });
    return c.json({ ...view, token }, 201);
  });

  app.openapi(routes.tokenList, (c) => {
    const a = c.get('actor');
    const d = can(a, 'token.manage');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const last = tokenLastUse(deps, a.ownerId);
    // Match GET /api/machines by omitting machines hidden by the owner's source rules unless ?hidden=1 passes the
    // Hidden lock.
    const rules = showsHidden(a, c.req.valid('query')) ? [] : hideState(db, a.ownerId).rules;
    const rows = q.all('SELECT * FROM agent_tokens WHERE owner_id = ? ORDER BY created_at, token_id', a.ownerId).filter((r) => !rules.some((m) => hideMatches(m, { host: String(r.host) })));
    return c.json({ tokens: rows.map((r) => tokenView(r, last(String(r.token_id)))) }, 200);
  });

  app.openapi(routes.tokenScopes, (c) => {
    const a = c.get('actor');
    const d = can(a, 'token.manage');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const { tokenId } = c.req.valid('param');
    if (!tokenRow(a.ownerId, tokenId)) return c.json({ ok: false as const, error: 'no such token' }, 404);
    write(deps, a, 'api', [{ type: 'token.scopes', payload: { tokenId, scopes: c.req.valid('json').scopes } }]);
    return c.json(tokenView(tokenRow(a.ownerId, tokenId)!), 200);
  });

  app.openapi(routes.tokenRevoke, (c) => {
    const a = c.get('actor');
    const d = can(a, 'token.manage');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const { tokenId } = c.req.valid('param');
    if (!tokenRow(a.ownerId, tokenId)) return c.json({ ok: false as const, error: 'no such token' }, 404);
    write(deps, a, 'api', [{ type: 'token.revoke', payload: { tokenId } }]);
    return c.json(tokenView(tokenRow(a.ownerId, tokenId)!), 200);
  });

  // humanctl logout: a token revokes itself, so a machine can let go of its access without the person's page.
  app.openapi(routes.meTokenRevoke, (c) => {
    const a = c.get('actor');
    if (a.kind !== 'token') return c.json({ ok: false as const, error: 'only an agent token revokes itself; the person revokes one from Settings' }, 403);
    write(deps, a, 'api', [{ type: 'token.revoke', payload: { tokenId: a.tokenId } }]);
    return c.json(tokenView(tokenRow(a.ownerId, a.tokenId)!), 200);
  });
}
