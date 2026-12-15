// `humanctl login`, as gh auth login's device flow: the machine starts a link with no credential and polls; the person
// opens /link/<code> on the page and allows or denies it. linkOpenRoutes (start, poll) are mounted ahead of sign-in on
// both listeners, since the machine has no token yet; linkRoutes (read, allow, deny) are the person's only: a token is
// refused (policy 'link.approve'), and the token listener serves no page.

import { LINK_POLL_S, LINK_SCOPES, LINK_TTL_S, routes, type LinkView } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { linksOf, type Link } from '../link-store.ts';
import { Statements } from '@humanctl/db';
import type { IncomingMessage } from 'node:http';

import { write } from '../write.ts';
import { issueToken, tokenLastUse } from './session.ts';

/**
 * Show the request's network address and existing tokens for this host so the owner can spot a machine using another
 * machine's host name.
 */
function view(deps: Deps, ownerId: string, l: Link): LinkView {
  const last = tokenLastUse(deps, ownerId);
  const existing = new Statements(deps.folder.db).all('SELECT token_id, label FROM agent_tokens WHERE owner_id = ? AND host = ? AND revoked_at IS NULL ORDER BY created_at', ownerId, l.host)
    .map((r) => ({ label: typeof r.label === 'string' ? r.label : null, lastUsedAt: last(String(r.token_id)) }));
  return {
    code: l.code, host: l.host, label: l.label, harness: l.harness, scopes: [...LINK_SCOPES],
    status: l.status, createdAt: new Date(l.createdAt).toISOString(), expiresAt: new Date(l.expiresAt).toISOString(), from: l.from, existing,
  };
}

/** The socket's remote address (the Node server's request; none under app.request in a test). */
function remote(env: unknown): string | null {
  const a = (env as { incoming?: IncomingMessage } | undefined)?.incoming?.socket?.remoteAddress;
  return typeof a === 'string' && a ? a.replace(/^::ffff:/, '') : null;
}

/** Where the person opens a link: the site's public name when the server has one, else its own address. */
function pageBase(deps: Deps): string {
  if (deps.cfg.localSession) return deps.cfg.localSession.site ?? `http://127.0.0.1:${deps.cfg.localSession.port}`;
  const name = deps.cfg.canonicalHost ?? deps.cfg.allowHosts?.[0];
  if (name) return `https://${name}`;
  const host = deps.cfg.host.includes(':') ? `[${deps.cfg.host}]` : deps.cfg.host;
  return `http://${host}:${deps.cfg.port}`;
}

const GONE = { ok: false as const, error: 'no such link: it expired, was used, or was never made; run humanctl login again' };

export function linkOpenRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const small = bodyLimit({ maxSize: 4096, onError: (c) => c.json({ ok: false as const, error: 'the body is over 4096 bytes' }, 413) });
  app.use('/api/link/start', small);
  app.use('/api/link/poll', small);

  app.openapi(routes.linkStart, (c) => {
    const body = c.req.valid('json');
    const started = linksOf(deps).start(body, remote(c.env));
    if (!started) return c.json({ ok: false as const, error: 'too many logins asked for; wait a minute and run humanctl login again' }, 429);
    const { link: l, poll } = started;
    return c.json({ ok: true as const, code: l.code, url: `${pageBase(deps)}/link/${l.code}`, poll, interval: LINK_POLL_S, expiresIn: LINK_TTL_S }, 200);
  });

  app.openapi(routes.linkPoll, (c) => {
    const links = linksOf(deps);
    const l = links.byPollSecret(c.req.valid('json').poll);
    if (!l) return c.json(GONE, 404);
    if (l.status !== 'allowed' || !l.by) return c.json({ ok: true as const, status: l.status === 'denied' ? 'denied' as const : 'pending' as const }, 200);
    // The machine says it stored the token: the link is spent.
    if (c.req.valid('json').ack && l.issued) {
      links.drop(l);
      return c.json({ ok: true as const, status: 'linked' as const, host: l.host }, 200);
    }
    // Issued once; a retry inside the grace window gets the same token, so a lost answer strands nothing.
    const kept = links.issuedToken(l);
    if (l.issued && kept) return c.json({ ok: true as const, status: 'linked' as const, token: kept, host: l.host, scopes: [...LINK_SCOPES] }, 200);
    // Issued, but the token is gone from memory (a restart): revoke it, so no orphan stays in Settings, and issue one.
    if (l.issued) write(deps, l.by, 'api', [{ type: 'token.revoke', payload: { tokenId: l.issued.tokenId } }]);
    const { token, view: t } = issueToken(deps, l.by, { host: l.host, label: l.label, scopes: [...LINK_SCOPES] });
    links.markIssued(l, t.tokenId, token);
    return c.json({ ok: true as const, status: 'linked' as const, token, host: t.host, scopes: t.scopes }, 200);
  });
}

export function linkRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  app.openapi(routes.linkGet, (c) => {
    const a = c.get('actor');
    const d = can(a, 'link.approve');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const l = linksOf(deps).get(c.req.valid('param').code);
    return l ? c.json(view(deps, a.ownerId, l), 200) : c.json(GONE, 404);
  });

  app.openapi(routes.linkAllow, (c) => {
    const a = c.get('actor');
    const d = can(a, 'link.approve');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const l = linksOf(deps).get(c.req.valid('param').code);
    if (!l) return c.json(GONE, 404);
    // A decided link stays as decided: a second tap, or Allow after Deny, changes nothing.
    linksOf(deps).decide(l, 'allowed', a);
    return c.json(view(deps, a.ownerId, l), 200);
  });

  app.openapi(routes.linkDeny, (c) => {
    const a = c.get('actor');
    const d = can(a, 'link.approve');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const l = linksOf(deps).get(c.req.valid('param').code);
    if (!l) return c.json(GONE, 404);
    linksOf(deps).decide(l, 'denied', a);
    return c.json(view(deps, a.ownerId, l), 200);
  });
}
