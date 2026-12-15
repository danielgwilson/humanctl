// GET /api/taste-export: the raw reactions across boards (reads/taste-export.ts). The same reach as the taste profile:
// a person reads their own boards, a token its own host's, hidden boards only with ?hidden=1.

import { routes } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { seesHiddenBoards } from '../reads/board-access.ts';
import { ownerVoter } from '../reads/boards.ts';
import { readTasteExport } from '../reads/taste-export.ts';

export function tasteExportRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  app.openapi(routes.tasteExport, (c) => {
    const a = c.get('actor');
    const d = can(a, 'board.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const q = c.req.valid('query');
    let since: number | undefined;
    if (q.since !== undefined) {
      since = Date.parse(q.since);
      if (!Number.isFinite(since)) return c.json({ ok: false as const, error: `since "${q.since}" is not a date: use 2026-12-01 or 2026-12-01T09:00:00Z` }, 400);
    }
    const viewer = a.kind === 'user' ? a.voterId ?? null : ownerVoter(db, a.ownerId);
    const r = readTasteExport(db, a.ownerId, a.kind === 'token' ? a.host : null, viewer, seesHiddenBoards(a, q, 'list'), { project: q.project, agent: q.agent, since });
    return c.json({ ok: true as const, filters: { project: q.project ?? null, agent: q.agent ?? null, since: since === undefined ? null : new Date(since).toISOString() }, ...r }, 200);
  });
}
