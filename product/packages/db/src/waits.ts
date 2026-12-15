// Keep the TypeScript and SQL tests for items needing attention in sync.
// A post or note in review or blocked status waits until seen, superseded or closed by the agent
// (`meta.close`). Answering marks it seen. Marking it unread leaves the answer in place.
// An ask waits while open or blocked. Answering or closing it changes the status.
// project.ts implements these transitions. The schema checks the allowed values.

import { parseJson, type Row } from './sql.ts';

/** The status values an ask holds. open and blocked wait; the rest do not. */
export const ASK_STATUSES = ['open', 'answered', 'blocked', 'withdrawn', 'expired', 'closed', 'deleted'] as const;
/** The statuses a close sets, and the only values of asks.close_status. */
export const CLOSE_STATUSES = ['withdrawn', 'expired', 'closed', 'deleted'] as const;
export const ASK_WAITING_STATUSES = ['open', 'blocked'] as const;

const list = (v: readonly string[]): string => v.map((s) => `'${s}'`).join(', ');

/** Does a post or note need attention? Use this expression with the posts table in scope because the columns are unqualified. */
export const POST_WAITS_SQL = `(status IN ('review', 'blocked') AND acked_at IS NULL AND superseded_at IS NULL AND json_extract(meta, '$.close') IS NULL)`;
/** Does the ask need attention? */
export const ASK_WAITS_SQL = `(status IN (${list(ASK_WAITING_STATUSES)}))`;

/** An asks row has an ask_id; a posts row (post or note) has a post_id. */
const isAsk = (r: Row): boolean => r.ask_id !== undefined;

/** Test a post, note or ask using the same criteria as POST_WAITS_SQL and ASK_WAITS_SQL. */
export function waitsOnHim(r: Row): boolean {
  if (isAsk(r)) return (ASK_WAITING_STATUSES as readonly unknown[]).includes(r.status);
  const closed = parseJson<Record<string, unknown>>(r.meta, {}).close != null;
  return (r.status === 'review' || r.status === 'blocked') && !r.acked_at && !r.superseded_at && !closed;
}
