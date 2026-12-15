// The owner's item state includes archive, Not interested and read marks. The feed, post and write routes return
// them to the person. Agent replies have separate marks in withReplyReads below.

import { Statements } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

export interface ItemStateView { archivedAt: string | null; notInterestedAt: string | null; readAt: string | null; unread: boolean }

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/**
 * Show a dot for an item that still needs an answer, even after the owner reads it. An unmarked item from before
 * read_since counts as read so switching on read tracking does not add dots to the entire feed. Newer unmarked items
 * count as unread.
 */
export function itemStates(db: DatabaseSync, ownerId: string): (key: string, createdAt: string, waits: boolean) => ItemStateView {
  const rows = new Map(new Statements(db).all('SELECT item_key, archived_at, not_interested_at, read, read_at FROM item_states WHERE owner_id = ?', ownerId).map((r) => [String(r.item_key), r] as const));
  // The time read state began (@humanctl/db src/migrate.ts step 5, and schema.sql for a new data folder). Not one of
  // DEFAULT_SETTINGS, so install never writes it blank over the step's time.
  const since = String(new Statements(db).get("SELECT value FROM settings WHERE key = 'read_since'")?.value ?? '');
  return (key, createdAt, waits) => {
    const r = rows.get(key);
    const read = r?.read === 1 ? true : r?.read === 0 ? false : !since || createdAt <= since;
    return { archivedAt: str(r?.archived_at), notInterestedAt: str(r?.not_interested_at), readAt: r?.read === 1 ? str(r.read_at) : null, unread: waits || !read };
  };
}

/** Whether an item is archived, for the feed's filter. */
export function archivedKeys(db: DatabaseSync, ownerId: string): Set<string> {
  return new Set(new Statements(db).all('SELECT item_key FROM item_states WHERE owner_id = ? AND archived_at IS NOT NULL', ownerId).map((r) => String(r.item_key)));
}

/**
 * On an agent's single-post read, each agent reply gets the post's acknowledgment and latest read mark
 * at or after that reply, or null for a missing match. Neither mark records which replies were on screen.
 */
export function withReplyReads<T extends { seenAt: string | null; replies: { from: string; at: string }[] }>(db: DatabaseSync, ownerId: string, key: string, view: T): T {
  const q = new Statements(db);
  // item_states.read_at keeps the first mark while the post stays marked read. Use the latest read.set
  // with read true. Opening an already marked post can leave that time unchanged.
  const read = q.get('SELECT read FROM item_states WHERE owner_id = ? AND item_key = ?', ownerId, key)?.read === 1
    ? str(q.get(`SELECT MAX(created_at) AS at FROM events WHERE owner_id = ? AND type = 'read.set' AND json_extract(payload, '$.read') = 1
                 AND json_extract(payload, '$.item.type') || ':' || json_extract(payload, '$.item.host') || '/' || json_extract(payload, '$.item.workspace') || '/' || json_extract(payload, '$.item.id') = ?`, ownerId, key)?.at)
    : null;
  const seen = view.seenAt;
  const after = (t: string | null, at: string): string | null => (t !== null && t >= at ? t : null);
  return { ...view, replies: view.replies.map((r) => (r.from === 'agent' ? { ...r, seenAt: after(seen, r.at), readAt: after(read, r.at) } : r)) };
}
