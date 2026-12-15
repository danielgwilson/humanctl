// A person can add or remove an emoji on a post, note or imported ask under their own voter id. Agents react through
// their replies.

import { routes } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { getItemRow, isHiddenRow, itemKey, reactionsOf } from '../reads/posts.ts';
import { write } from '../write.ts';
import { showsHidden } from '../reads/hidden-list.ts';

export function reactionRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  app.openapi(routes.postReaction, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const query = c.req.valid('query');
    const { kind } = query;
    const d = can(a, 'reaction.set', host);
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person reacts here' : d.error }, 403);
    if (!a.voterId) return c.json({ ok: false as const, error: 'this account has no voter id yet; run the install' }, 403);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    if (isHiddenRow(db, a.ownerId, row) && !showsHidden(a, query)) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    const { emoji, on } = c.req.valid('json');
    write(deps, a, 'page', [{ type: 'reaction.set', payload: { item: { type: kind, host, workspace, id: postId }, emoji, on, by: a.voterId } }]);
    return c.json({ ok: true as const, reactions: reactionsOf(db, a.ownerId, itemKey(kind, host, workspace, postId)) }, 200);
  });
}
