import { storageKey } from '@humanctl/board/storage';
// Store the Unread tab, post type and sort order on this device until cleared. Machine and session
// filters share lib/narrow.ts with taps on names so the menu and the feed stay in sync.

import { useSyncExternalStore } from 'react';

import type { PostView } from './api';
import { unreadOf } from './archive';
import { isAsk } from './posts';

export type FeedType = 'all' | PostView['kind'];
export type FeedSort = 'new' | 'old' | 'replies';
export interface FeedFilter { unread: boolean; type: FeedType; sort: FeedSort }

export const TYPE_LABEL: Record<FeedType, string> = { all: 'All types', post: 'Posts', ask: 'Asks', note: 'Notes' };
export const SORT_LABEL: Record<FeedSort, string> = { new: 'Newest first', old: 'Oldest first', replies: 'Most replies' };

const KEY = storageKey('hub:feed-filter');
const OFF: FeedFilter = { unread: false, type: 'all', sort: 'new' };

function load(): FeedFilter {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      return {
        unread: o.unread === true,
        type: o.type === 'post' || o.type === 'ask' || o.type === 'note' ? o.type : 'all',
        sort: o.sort === 'old' || o.sort === 'replies' ? o.sort : 'new',
      };
    }
  } catch {
    // Storage off or unreadable: no filter.
  }
  return OFF;
}

let state: FeedFilter = typeof window === 'undefined' ? OFF : load();
const listeners = new Set<() => void>();

export function setFeedFilter(next: Partial<FeedFilter>): void {
  state = { ...state, ...next };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage off: the filter lasts until the page closes.
  }
  for (const l of listeners) l();
}

/** True while the filter changes what the feed shows. A sort alone does not hide a post. */
export const filtering = (f: FeedFilter): boolean => f.unread || f.type !== 'all';
/** True while any part of the filter is off its default. */
export const filterSet = (f: FeedFilter): boolean => filtering(f) || f.sort !== 'new';

export function applyFilter<T extends { p: PostView }>(list: T[], f: FeedFilter): T[] {
  let out = list;
  if (f.unread) out = out.filter((x) => unreadOf(x.p));
  // New asks are posts with a question. Match the open screen's Ask title without
  // removing those posts from an existing Posts filter.
  if (f.type !== 'all') out = out.filter((x) => f.type === 'ask' ? isAsk(x.p) : x.p.kind === f.type);
  // Pinned posts stay on top under every sort, as they do under newest first; the sort orders the rest.
  if (f.sort === 'new') return out;
  const pinned = out.filter((x) => x.p.pinnedAt);
  const rest = out.filter((x) => !x.p.pinnedAt);
  return [...pinned, ...(f.sort === 'old' ? rest.reverse() : rest.sort((a, b) => b.p.replies.length - a.p.replies.length))];
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export const useFeedFilter = (): FeedFilter => useSyncExternalStore(subscribe, () => state, () => OFF);
