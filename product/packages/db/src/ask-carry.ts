// An imported ask and a post with the same host, workspace and ID represent one item
// (see ASK_SUPERSEDED in apps/server reads/asks.ts). Transfer hide, save, pin and snooze marks
// only where the post lacks a mark of its own. System events preserve the user’s control over
// visibility, so an agent cannot undo a hide. The server writes these events on the first post put
// in routes/posts.ts. Imports write them after projecting posts and asks that already shared an ID.

import type { DatabaseSync } from 'node:sqlite';

import { Statements, type J, type Row } from './sql.ts';

export interface Carried { type: 'hide.set' | 'mark.set'; payload: J; at: string; postKey: string; what: 'hide' | 'saved' | 'pinned' | 'snoozed' }

export interface AskPair { host: string; workspace: string; id: string }

/**
 * The carry events for one ask and the post at its id (the server's first put, before the post exists), or for every
 * ask a post already stands for (the import). A mark the post holds itself is not carried.
 */
export function askCarry(db: DatabaseSync, ownerId: string, now: string, only?: AskPair): Carried[] {
  const q = new Statements(db);
  const pairs = only
    ? q.all('SELECT host, workspace, ask_id, item_key FROM asks WHERE owner_id = ? AND host = ? AND workspace = ? AND ask_id = ?', ownerId, only.host, only.workspace, only.id)
    : q.all(`SELECT a.host, a.workspace, a.ask_id, a.item_key FROM asks a WHERE a.owner_id = ?
               AND EXISTS (SELECT 1 FROM posts p WHERE p.owner_id = a.owner_id AND p.item_key = 'post:' || a.host || '/' || a.workspace || '/' || a.ask_id)
             ORDER BY a.item_key`, ownerId);
  return pairs.flatMap((a) => carryOne(q, ownerId, now, a));
}

function carryOne(q: Statements, o: string, now: string, a: Row): Carried[] {
  const askKey = String(a.item_key);
  const item = { type: 'post', host: String(a.host), workspace: String(a.workspace), id: String(a.ask_id) };
  const postKey = `post:${item.host}/${item.workspace}/${item.id}`;
  const out: Carried[] = [];
  const hide = q.get(`SELECT hidden, set_at FROM hidden WHERE owner_id = ? AND scope = 'item' AND key = ?`, o, askKey);
  const ownHide = q.get(`SELECT 1 FROM hidden WHERE owner_id = ? AND scope = 'item' AND key = ?`, o, postKey);
  if (hide && !ownHide) out.push({ type: 'hide.set', payload: { scope: 'item', key: postKey, hidden: hide.hidden === 1 }, at: String(hide.set_at), postKey, what: 'hide' });
  const m = q.get('SELECT saved_at, pinned_at, snoozed_until FROM marks WHERE owner_id = ? AND item_key = ?', o, askKey);
  const own = q.get('SELECT saved_at, pinned_at, snoozed_until FROM marks WHERE owner_id = ? AND item_key = ?', o, postKey);
  if (m?.saved_at && !own?.saved_at) out.push({ type: 'mark.set', payload: { item, mark: 'saved', on: true }, at: String(m.saved_at), postKey, what: 'saved' });
  if (m?.pinned_at && !own?.pinned_at) out.push({ type: 'mark.set', payload: { item, mark: 'pinned', on: true }, at: String(m.pinned_at), postKey, what: 'pinned' });
  // A snooze still ahead of now; one that has woken is not carried.
  if (typeof m?.snoozed_until === 'string' && m.snoozed_until > now && !own?.snoozed_until) {
    out.push({ type: 'mark.set', payload: { item, mark: 'snoozed', on: true, until: m.snoozed_until }, at: now, postKey, what: 'snoozed' });
  }
  return out;
}
