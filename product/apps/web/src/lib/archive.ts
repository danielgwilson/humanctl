// Archive removes a post from the feed without deleting it. Not interested also records feedback.
// Both offer Undo. Archived posts that still need attention stay in Needs you. The Archived menu
// offers Unarchive.
//
// Opening a post marks it read. A right swipe or the menu can mark it unread again. These actions
// do not answer, approve or close a post. As in setMark, changes appear immediately and writes
// run in order per post, so a quick Undo always follows the original write.

import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { track } from './analytics';
import { api, checkAccount, type HideBody, type ItemState, type PostView } from './api';
import { isAsk, seeable } from './posts';
import { markGlide } from './glide';
import { hiddenOn, useHidden } from './hidden';
import { currentOf, type PostChange, type UpdatePost } from './current-post';
import { optimistic } from './optimistic';
import { showToast } from './toast';

/** Show a dot for unread posts and posts needing attention. Older servers provide only needsYou. */
export const unreadOf = (p: PostView): boolean => p.unread ?? p.needsYou;
export const archivedNow = (p: PostView): boolean => Boolean(p.archivedAt);
/** Prefer readAt when available. A post can be read and still need attention. */
export const readStamped = (p: PostView): boolean => (p.readAt !== undefined ? Boolean(p.readAt) : !unreadOf(p));
/** Keep Mark as read available for posts that need acknowledgement, even if opening the post set readAt. */
export const readNow = (p: PostView): boolean => readStamped(p) && !seeable(p);

// The app's Feed read brings back an unarchived post and reconciles uncertain receipts.
let refreshFeed = async (): Promise<void> => undefined;
export function setArchiveRefresh(fn: () => Promise<void>): void { refreshFeed = fn; }

// ---- the Archived place's list ----

let list: PostView[] | null = null;
let currentFeed: readonly PostView[] = [];
let withheld = new Set<string>();
let version = 0;
const pending = new Set<(p: PostView) => boolean>();
const listeners = new Set<() => void>();
const emit = (): void => { for (const l of listeners) l(); };
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => listeners.delete(cb); };
/** An archive changed somewhere: the list is read again the next time it shows, or now if it shows. */
const changed = (): void => { version += 1; emit(); };
export function refreshAfterWrite(): void { changed(); void refreshFeed(); }

/** An archived review can be in both Archived and Needs you. Withhold the same keys in both places, even
 *  after a late reply or Save replaces one copy. A fresh read omitting an item cannot clear its other copy. */
function useArchiveMarks(items: PostView[] | null): PostView[] | null {
  const keys = useSyncExternalStore(subscribe, () => withheld, () => withheld);
  return useMemo(() => (items && keys.size
    ? items.map((p) => (keys.has(p.key) && !p.hidden ? { ...p, hidden: true } : p))
    : items), [items, keys]);
}

export function useArchiveFeed(feed: PostView[] | null): PostView[] | null {
  useEffect(() => {
    // A source rule set from Archived also applies to ordinary posts on the feed.
    currentFeed = feed ?? [];
    return () => { currentFeed = []; };
  }, [feed]);
  return useArchiveMarks(feed);
}

/** During a Hide, a pull can still update unrelated posts. It cannot refill the device copy or clear any marks. */
export const archiveRead = (): { version: number; pending: boolean; cached: boolean } => ({ version, pending: pending.size > 0, cached: list !== null });
export function acceptArchiveRead(items: PostView[], asked: number): boolean {
  if (asked !== version) return false;
  const rules = [...pending];
  const next = new Set(withheld);
  for (const p of items) {
    // A post back in Feed can still have an older, visible copy in Archived. Cover both copies,
    // including new matches seen before the server has applied a pending rule.
    if (p.hidden || rules.some((matches) => matches(p))) next.add(p.key);
    else if (!rules.length && !p.hidden) next.delete(p.key);
  }
  if (next.size !== withheld.size || [...next].some((key) => !withheld.has(key))) { withheld = next; emit(); }
  return true;
}

/** Hide the affected rows immediately. Only a read after the write can settle exceptions to a rule or an Undo. */
export function changingArchiveVisibility(body: HideBody): () => void {
  const matches = (p: PostView): boolean => {
    if (!body.hidden) return false;
    if (body.scope === 'item') return p.key === `${body.type}:${body.host}/${body.workspace}/${body.id}`;
    if (body.scope === 'board') return p.blocks.some((b) => b.type === 'board' && typeof b.boardId === 'string' && b.boardId.trim() === body.boardId);
    // Undo on Taste can restore a source rule with a host. The post view omits origin.host, so only the server
    // can narrow these candidates by host. Its source rules trim the origin fields (reads/hidden.ts).
    const harness = body.match.harness?.trim();
    const repo = body.match.repo?.trim();
    return (!harness || p.origin.harness?.trim() === harness)
      && (!repo || p.origin.repo?.trim() === repo || p.origin.project?.trim() === repo);
  };
  if (body.hidden) {
    withheld = new Set(withheld);
    for (const p of [...(list ?? []), ...currentFeed]) if (matches(p)) withheld.add(p.key);
  }
  pending.add(matches);
  changed();
  return () => { pending.delete(matches); changed(); };
}

export function replaceArchived(items: PostView[], asked: number, began: number): void {
  if (!acceptArchiveRead(items, asked)) return;
  list = keepReads(items, began);
  emit();
}

/** Refresh archived posts on display and after each change. The value is null until the first read. */
export function useArchivedList(active: boolean): PostView[] | null {
  const showing = useHidden().on;
  const v = useSyncExternalStore(subscribe, () => version, () => 0);
  const items = useArchiveMarks(useSyncExternalStore(subscribe, () => list, () => null));
  useEffect(() => {
    if (!active || pending.size) return undefined;
    let live = true;
    const began = Date.now();
    const account = checkAccount();
    void api.archived().then((r) => {
      if (!live || showing !== hiddenOn() || v !== version) return;
      if (r.ok) replaceArchived(r.data.items, v, began);
      else if (r.signedOut) account.refuse();
    });
    return () => { live = false; };
  }, [active, v, showing]);
  // The list and an open post both read this cache. Drop hidden posts in the render that turns Hidden off,
  // even if the next read fails or a write updates a cached post.
  return useMemo(() => (items && !showing ? items.filter((p) => !p.hidden) : items), [items, showing]);
}

/** One post's change in the Archived list, drawn before the read again: an unarchived post leaves it. The app's every
 *  update of a post goes through here too, so a post opened from the Archived place redraws. */
export function listPut(p: PostView, change?: PostChange): void {
  if (!list) return;
  list = list.flatMap((x) => {
    if (x.key !== p.key) return [x];
    const next = change ? change(x) : p;
    return next.archivedAt ? [next] : [];
  });
  emit();
}

type Via = 'swipe' | 'menu' | 'key' | 'undo' | 'select';

// All three operations still reach the server in order. A later Read does not supersede an
// Archive, or vice versa. Not interested and Archive share the same two fields. For a burst
// of writes to the same fields, roll back to the last success, never to another pending edit.
type Changes<T> = Map<string, { last: number; saved: T }>;
async function writeState<T>(p: PostView, changes: Changes<T>, before: T, send: () => ReturnType<typeof api.read>, pick: (state: ItemState) => T) {
  const key = JSON.stringify([p.key, p.createdAt]);
  const group = changes.get(key) ?? { last: 0, saved: before };
  changes.set(key, group);
  const mine = ++group.last;
  const { r, last: latest } = await optimistic(`state:${p.key}`, send);
  if (r.ok) group.saved = pick(r.data.state);
  const last = mine === group.last;
  if (last) changes.delete(key);
  return { r, last, latest, saved: group.saved };
}

// ---- Archive ----

type Filing = Pick<ItemState, 'archivedAt' | 'notInterestedAt'>;
const filed = (p: PostView | ItemState): Filing => ({ archivedAt: p.archivedAt ?? null, notInterestedAt: p.notInterestedAt ?? null });
const filings: Changes<Filing> = new Map();

function drawArchive(p: PostView, state: Filing, update: UpdatePost): void {
  const change = (x: PostView): PostView => x.createdAt === p.createdAt ? { ...x, ...state } : x;
  update(change(currentOf(p)), change);
}

/** Archive or unarchive: off the feed at once with a toast that can undo it; unarchived, it is back in the feed. */
export async function archivePost(p: PostView, on: boolean, onUpdate: UpdatePost, opts: { via: Via; quiet?: boolean; byKey?: boolean }): Promise<boolean> {
  const was = filed(p);
  // A tap animates moving rows. A key press moves them immediately.
  if (!opts.byKey) markGlide();
  // Unarchive clears Not interested too: back in the feed is not "not interested".
  const next: PostView = { ...p, archivedAt: on ? new Date().toISOString() : null, ...(on ? {} : { notInterestedAt: null }) };
  drawArchive(p, filed(next), onUpdate);
  track('post_archived', { on, via: opts.via, item_type: p.kind, needs_you: p.needsYou });
  if (!opts.quiet) {
    showToast(on ? 'Archived' : 'Back in the feed', 2600, { label: 'Undo', onPress: () => void archivePost(next, !on, onUpdate, { via: 'undo', quiet: true }) });
  }
  const { r, last, latest, saved } = await writeState(p, filings, was, () => api.archive(p, on), filed);
  if (!last) return r.ok;
  drawArchive(p, saved, onUpdate);
  changed();
  if (r.ok) {
    if (!on) void refreshFeed();
  } else if (latest) {
    showToast(r.signedOut ? 'Signed out, reload the page to sign in' : `Not archived: ${r.error}`, 2600);
  }
  return r.ok;
}

// ---- Not interested ----

/** Not interested: off the feed, as Archive, and kept as a signal; Undo puts the archive back as it was. */
export async function notInterested(p: PostView, on: boolean, onUpdate: UpdatePost, opts: { via: Via; quiet?: boolean; byKey?: boolean; archivedBefore?: string | null }): Promise<boolean> {
  const was = filed(p);
  if (!opts.byKey) markGlide();
  const now = new Date().toISOString();
  // Off, the archive goes back to what it was before Not interested (the server keeps it the same way).
  const next: PostView = on
    ? { ...p, notInterestedAt: now, archivedAt: p.archivedAt ?? now }
    : { ...p, notInterestedAt: null, ...(opts.archivedBefore !== undefined ? { archivedAt: opts.archivedBefore } : {}) };
  drawArchive(p, filed(next), onUpdate);
  track('post_not_interested', { on, via: opts.via, item_type: p.kind, needs_you: p.needsYou });
  if (!opts.quiet && on) {
    showToast('Marked not interested', 2600, { label: 'Undo', onPress: () => void notInterested(next, false, onUpdate, { via: 'undo', quiet: true, archivedBefore: was.archivedAt }) });
  }
  const { r, last, latest, saved } = await writeState(p, filings, was, () => api.notInterested(p, on), filed);
  if (!last) return r.ok;
  drawArchive(p, saved, onUpdate);
  changed();
  if (r.ok) {
    if (!on) void refreshFeed();
  } else if (latest) {
    showToast(r.signedOut ? 'Signed out, reload the page to sign in' : `Not saved: ${r.error}`, 2600);
  }
  return r.ok;
}

// ---- Read ----

// A read of the feed that began before a read write settled can come back with the old state (the write's own change
// event, a 15 s tick or a focus starts one while the write is on its way). Applied as it is, it would put the dot
// back. Each read write is remembered with its local result until the write settles, and for as long as a read
// that began before the settle could still be in flight; keepReads puts that result over such a feed.
interface ReadStamp { createdAt: string; readAt: string | null; read: boolean }
const reads: Changes<ReadStamp> = new Map();
interface ReadMemo extends ReadStamp { seq: number; settledAt: number | null }

// The dot also depends on whether this post still needs an answer. A reply, edit, Hide or change
// to that answer may have arrived while the Read was on its way. Only change the read mark.
function withRead(p: PostView, mark: ReadStamp): PostView {
  return p.createdAt === mark.createdAt ? { ...p, readAt: mark.readAt, unread: !mark.read || p.needsYou } : p;
}
const memos = new Map<string, ReadMemo>();
const MEMO_MS = 60_000;
let memoSeq = 0;

/** Preserve read changes made since the feed request began. */
export function keepReads(items: PostView[], since: number, now: number = Date.now()): PostView[] {
  for (const [k, m] of memos) if (m.settledAt !== null && now - m.settledAt > MEMO_MS) memos.delete(k);
  if (memos.size === 0) return items;
  return items.map((x) => {
    const m = memos.get(x.key);
    if (!m || (m.settledAt !== null && m.settledAt < since)) return x;
    return withRead(x, m);
  });
}

/** Opening a post marks it read automatically. The right swipe, menu and U shortcut toggle it manually. */
export async function setRead(p0: PostView, read: boolean, via: 'open' | 'toggle', onUpdate: UpdatePost, from?: Via): Promise<boolean> {
  let p = p0;
  let request = p0;
  // An explicit Read can also acknowledge a post via api.seen, and Unread can reopen it.
  // Opening never acknowledges a post, so it may still count toward Needs you.
  if (via === 'toggle') {
    const settle = read ? seeable(p) : !isAsk(p) && !p.needsYou && !p.answer && !p.closed && Boolean(p.seenAt);
    if (settle) {
      const s = await api.seen(p, read);
      if (!s.ok) {
        showToast(s.signedOut ? 'Signed out, reload the page to sign in' : `Not saved: ${s.error}`, 2600);
        return false;
      }
      // Seen returns a post without read or archive fields. Only apply the acknowledgement to
      // the marked revision. Keep edits, replies and marks that arrived in the meantime.
      const ack = s.data;
      const same = (x: PostView): boolean => x.key === p0.key && x.createdAt === p0.createdAt;
      const now = currentOf(p0);
      if (!same(ack) || !same(now) || list?.some((x) => x.key === p0.key && !same(x))) return false;
      const change = (x: PostView): PostView => same(x) && x.updatedAt === p0.updatedAt && x.updatedAt === ack.updatedAt
        && x.seenAt === p0.seenAt && !x.answer && !x.closed && !x.supersededAt
        ? { ...x, seenAt: ack.seenAt, needsYou: ack.needsYou } : x;
      p = change(now);
      // Keep the original request path. A display-only visibility mark is never an instruction.
      request = ack;
      onUpdate(p, change);
      track(read ? `${p.kind}_seen` : `${p.kind}_unread`, read ? { with_choice: false, with_note: false, in_detail: from === 'key', auto: false } : { in_detail: from === 'key' });
    }
  }
  const draw = (mark: ReadStamp): void => {
    const change = (x: PostView): PostView => withRead(x, mark);
    onUpdate(change(currentOf(p)), change);
  };
  const was: ReadStamp = { createdAt: p.createdAt, readAt: p.readAt ?? null, read: readStamped(p) || !unreadOf(p) };
  const memo: ReadMemo = { seq: (memoSeq += 1), createdAt: p.createdAt, read, readAt: read ? new Date().toISOString() : null, settledAt: null };
  memos.set(p.key, memo);
  draw(memo);
  if (via === 'toggle') track('post_read', { read, via: from ?? 'menu', item_type: p.kind, needs_you: p.needsYou });
  const { r, last, latest, saved } = await writeState(p, reads, was, () => api.read(request, read, via),
    (state) => ({ createdAt: p.createdAt, readAt: state.readAt, read }));
  if (!last || memos.get(p.key)?.seq !== memo.seq) return r.ok;
  draw(saved);
  if (r.ok) {
    memos.set(p.key, { ...memo, ...saved, settledAt: Date.now() });
  } else {
    memos.delete(p.key);
    // Only the newest operation can replace the toast. In particular, keep a later Archive's Undo.
    if (latest && via === 'toggle') showToast(r.signedOut ? 'Signed out, reload the page to sign in' : `Not saved: ${r.error}`, 2600);
  }
  return r.ok;
}

/** Mark a post read after three seconds on screen. */
export function readOnOpen(p: PostView, onUpdate: (p: PostView) => void): void {
  void setRead(p, true, 'open', onUpdate);
}

// ---- Several posts at once ----

export type BulkAct = 'read' | 'unread' | 'archive';
export interface BulkResult { done: number; skipped: number; failed: PostView[] }

/** A post the action would not change: already read, already unread, already archived. */
const noChange = (p: PostView, act: BulkAct): boolean => (act === 'read' ? readNow(p) : act === 'unread' ? !readNow(p) : archivedNow(p));

/**
 * One action on the chosen posts, through the one-post paths so the optimistic update, the turn per post and keepReads
 * hold. Posts it would not change are skipped with no write. Archive is quiet per post and ends in one toast with one
 * Undo for the posts that were archived; a failure says how many in the same line. The failed posts come back to stay chosen.
 */
export async function bulkApply(posts: PostView[], act: BulkAct, onUpdate: (p: PostView) => void): Promise<BulkResult> {
  const todo = posts.filter((p) => !noChange(p, act));
  const oks = await Promise.all(todo.map((p) => (act === 'archive'
    ? archivePost(p, true, onUpdate, { via: 'select', quiet: true, byKey: true })
    : setRead(p, act === 'read', 'toggle', onUpdate, 'select'))));
  const failed = todo.filter((_, i) => !oks[i]);
  const done = todo.length - failed.length;
  const result = { done, skipped: posts.length - todo.length, failed };
  if (act === 'archive' && done > 0) {
    const stamp = new Date().toISOString();
    const archived = todo.filter((_, i) => oks[i]).map((p): PostView => ({ ...p, archivedAt: stamp }));
    const line = failed.length ? `Archived ${done}, ${failed.length} not archived` : `Archived ${done}`;
    showToast(line, failed.length ? 4000 : 2600, { label: 'Undo', onPress: () => { for (const p of archived) void archivePost(p, false, onUpdate, { via: 'undo', quiet: true }); } });
  } else if (failed.length) {
    showToast(`${failed.length} not saved`, 4000);
  }
  track('posts_bulk', { act, chosen: posts.length, done, skipped: result.skipped, failed: failed.length });
  return result;
}
