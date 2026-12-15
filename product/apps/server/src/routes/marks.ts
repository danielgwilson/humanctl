// Set or clear a saved, pinned or snoozed mark on the item's own path. The legacy /api/marks route returns 426
// (middleware.ts TODAYS_ROUTES). A snooze must end in the future within a year. `until` accepts durations such as
// 2h, tonight, tomorrow, day names and ISO times.

import { routes } from '@humanctl/api';
import { Statements } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { getItemRow, isHiddenRow, itemKey } from '../reads/posts.ts';
import { write } from '../write.ts';
import { showsHidden } from '../reads/hidden-list.ts';

const SNOOZE_MAX_MS = 365 * 86_400_000;
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const UNIT_MS: Record<string, number> = { m: 60e3, min: 60e3, h: 3600e3, hr: 3600e3, d: 86400e3, w: 7 * 86400e3 };

/** Return the wake time in ISO format or null unless it falls within the next year. */
export function parseUntil(raw: unknown, now: number = Date.now()): string | null {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!s) return null;
  let t: number;
  const len = /^(\d+(?:\.\d+)?)\s*(m|min|h|hr|d|w)$/.exec(s);
  if (len?.[1] && len[2]) t = now + Number(len[1]) * (UNIT_MS[len[2]] ?? 0);
  else if (s === 'tonight' || s === 'tomorrow' || DAY_NAMES.includes(s)) {
    const d = new Date(now);
    if (s === 'tonight') {
      d.setHours(18, 0, 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    } else if (s === 'tomorrow') {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    } else {
      const ahead = (DAY_NAMES.indexOf(s) - d.getDay() + 7) % 7 || 7;
      d.setDate(d.getDate() + ahead);
      d.setHours(9, 0, 0, 0);
    }
    t = d.getTime();
  } else t = Date.parse(String(raw).trim());
  if (!Number.isFinite(t) || t <= now || t - now > SNOOZE_MAX_MS) return null;
  return new Date(t).toISOString();
}

export function markRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  app.openapi(routes.markSet, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId: id } = c.req.valid('param');
    const query = c.req.valid('query');
    const { kind: type } = query;
    const { mark, on, until } = c.req.valid('json');
    // A person can mark any item. Tokens can mark items only on their own host.
    const d = can(a, 'mark.set', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const row = getItemRow(db, a.ownerId, type, host, workspace, id);
    if (!row) return c.json({ ok: false as const, error: 'no such item' }, 404);
    if (a.kind === 'user' && isHiddenRow(db, a.ownerId, row) && !showsHidden(a, query)) return c.json({ ok: false as const, error: `this ${type} is hidden`, hidden: true }, 403);
    let wake: string | undefined;
    if (mark === 'snoozed' && on) {
      const t = parseUntil(until);
      if (!t) return c.json({ ok: false as const, error: 'a snooze needs until: a time ahead of now, within a year ("2h", "tomorrow", an ISO time)' }, 400);
      wake = t;
    }
    write(deps, a, a.kind === 'user' ? 'page' : 'api', [{ type: 'mark.set', payload: { item: { type, host, workspace, id }, mark, on, ...(wake ? { until: wake } : {}) } }]);
    const m = new Statements(db).get('SELECT saved_at, pinned_at, snoozed_until FROM marks WHERE owner_id = ? AND item_key = ?', a.ownerId, itemKey(type, host, workspace, id));
    const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    return c.json({ ok: true as const, marks: { savedAt: s(m?.saved_at), pinnedAt: s(m?.pinned_at), snoozedUntil: s(m?.snoozed_until) } }, 200);
  });
}
