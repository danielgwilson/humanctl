// Only the person can set Archive, Not interested and Read on a feed item. Record each change with its item and
// time. The changes stream and inbox omit these events so they never reach agents.

import { routes } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { showsHidden } from '../reads/hidden-list.ts';
import { askOpen } from '../reads/asks.ts';
import { itemStates } from '../reads/item-states.ts';
import { getItemRow, isHiddenRow, itemKey, postWaits, type ItemKind } from '../reads/posts.ts';
import { write } from '../write.ts';

export function itemStateRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;

  /** Check access, write the event and return the owner's updated item state. */
  const set = (route: typeof routes.archiveSet | typeof routes.notInterestedSet | typeof routes.readSet, event: (body: Record<string, unknown>) => { type: 'archive.set' | 'not_interested.set' | 'read.set'; extra: Record<string, unknown> }) =>
    app.openapi(route as typeof routes.archiveSet, (c) => {
      const a = c.get('actor');
      const d = can(a, 'item.state');
      if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only the person sets this' : d.error }, 403);
      const { host, workspace, postId: id } = c.req.valid('param');
      const query = c.req.valid('query');
      const type: ItemKind = query.kind;
      const row = getItemRow(db, a.ownerId, type, host, workspace, id);
      if (!row) return c.json({ ok: false as const, error: `no such ${type}` }, 404);
      if (isHiddenRow(db, a.ownerId, row) && !showsHidden(a, query)) return c.json({ ok: false as const, error: `this ${type} is hidden`, hidden: true }, 403);
      const e = event(c.req.valid('json') as Record<string, unknown>);
      write(deps, a, 'page', [{ type: e.type, payload: { item: { type, host, workspace, id }, ...e.extra } }]);
      const waits = type === 'ask' ? askOpen(row) : postWaits(row);
      return c.json({ ok: true as const, state: itemStates(db, a.ownerId)(itemKey(type, host, workspace, id), String(row.created_at), waits) }, 200);
    });

  set(routes.archiveSet, (b) => ({ type: 'archive.set', extra: { on: b.on === true } }));
  set(routes.notInterestedSet, (b) => ({ type: 'not_interested.set', extra: { on: b.on === true } }));
  set(routes.readSet, (b) => ({ type: 'read.set', extra: { read: b.read === true, via: b.via === 'open' ? 'open' : 'toggle' } }));
}
