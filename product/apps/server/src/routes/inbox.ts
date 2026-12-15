// GET /api/inbox returns a person's activity on one host after `since`, oldest first. Include replies, reactions,
// answers, Seen, marks, board votes and notes. Tokens can read only their own host's activity.
// Read from the event log so the inbox survives restarts. Once the caller processes the results, it can pass the
// server's `now` as the next `since`.

import { INBOX_MAX, routes } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { changesAfter, HUMAN_TYPES } from '../reads/changes.ts';

export function inboxRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  app.openapi(routes.inbox, (c) => {
    const a = c.get('actor');
    const { since, host: asked } = c.req.valid('query');
    if (since && Number.isNaN(Date.parse(since))) return c.json({ ok: false as const, error: 'since must be an ISO time' }, 400);
    const host = a.kind === 'token' ? a.host : asked ?? null;
    const d = can(a, 'inbox.read', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const now = new Date().toISOString();
    const items = changesAfter(deps.folder.db, a, 0, Number.MAX_SAFE_INTEGER, { types: HUMAN_TYPES, ...(since ? { sinceTs: since } : {}), ...(host ? { host } : {}) });
    return c.json({ ok: true as const, now, host, since: since ?? null, items: items.slice(-INBOX_MAX), truncated: items.length > INBOX_MAX }, 200);
  });
}
