import { storageKey } from '@humanctl/board/storage';
// Cache the newest 40 posts in localStorage for the first paint, except on direct links to posts.
// The fresh feed replaces this copy. Before drawing, check each post against the server's hidden filter
// (meta humanctl-hidden, @humanctl/api/hidden-filter). Drop matches from the screen and device.
// Without a filter, skip the cache. Never write while Hidden is on. Clear the cache when visibility
// changes and rebuild it on the next ordinary feed request.
import { HIDDEN_META, hiddenFilterHas } from '@humanctl/api/hidden-filter';

import type { PostView } from './api';
import { dropBlurs } from './blur';
import { answerable } from './posts';

/** hub:feed:v1 held a state response. The posts cache uses a separate version. */
const KEY = storageKey('hub:feed:v2');
const MAX = 40;

export interface FeedCopy { v: 2; feed: PostView[]; needsYou: number }

function read(): FeedCopy | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<FeedCopy> | null;
    return c && c.v === 2 && Array.isArray(c.feed) ? { v: 2, feed: c.feed, needsYou: Number(c.needsYou) || 0 } : null;
  } catch {
    return null;
  }
}

/**
 * Cache ordinary feed responses. When Hidden is on or the response includes a hidden post, never
 * write a new copy. Return null to remove an empty or unsafe copy, or undefined to leave it unchanged.
 */
export function nextFeedCopy(read: { feed: PostView[]; needsYou: number }, showingHidden: boolean, had: FeedCopy | null): FeedCopy | null | undefined {
  if (showingHidden || read.feed.some((p) => p.hidden)) {
    const hidden = new Set(read.feed.filter((p) => p.hidden).map((p) => p.key));
    return had && had.feed.some((p) => hidden.has(p.key)) ? null : undefined;
  }
  const feed = read.feed.filter((p) => !p.hidden).slice(0, MAX);
  return feed.length ? { v: 2, feed, needsYou: read.needsYou } : null;
}

/** Keep recent posts from an ordinary feed request. Pass showingHidden if Hidden was on for that request. */
export function writeFeedCopy(feed: PostView[], needsYou: number, showingHidden = false): void {
  try {
    const next = nextFeedCopy({ feed, needsYou }, showingHidden, read());
    if (next === undefined) return;
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Storage is off: there is no copy to keep.
    }
  }
}

/** What is hidden is about to change from this page: the copy goes before the request leaves. */
export function dropFeedCopy(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage is off: there is no copy.
  }
  // Clear image previews with the feed.
  dropBlurs();
}

/**
 * Remove newly hidden posts and adjust the Needs you count before first paint, even for posts
 * hidden on another device.
 */
export function visibleFeedCopy(had: FeedCopy, filter: string): FeedCopy {
  // An older cache lacks the value needed to reject a stale choice. Wait
  // for the fresh Feed before drawing those buttons.
  const dropped = had.feed.filter((p) => hiddenFilterHas(filter, p.key) || (!p.questionVersion && answerable(p)));
  if (!dropped.length) return had;
  const waited = dropped.filter((p) => p.needsYou && !p.answer).length;
  return { v: 2, feed: had.feed.filter((p) => !dropped.includes(p)), needsYou: Math.max(0, had.needsYou - waited) };
}

/** The copy as it may be drawn on this load, or null. */
export function bootFeedCopy(path: string): FeedCopy | null {
  // Direct links need fresh data because the cache may lack the requested post.
  if (path.startsWith('/i/')) return null;
  const had = read();
  if (!had) return null;
  const filter = document.querySelector(`meta[name="${HIDDEN_META}"]`)?.getAttribute('content');
  if (!filter) return null;
  const copy = visibleFeedCopy(had, filter);
  if (copy !== had) {
    writeFeedCopy(copy.feed, copy.needsYou);
    // Clear previews that may belong to a post hidden on another device.
    dropBlurs();
  }
  return copy.feed.length ? copy : null;
}
