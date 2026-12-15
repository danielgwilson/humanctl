// The post as the page holds it now. A write builds its new post from this, not from the copy a screen rendered
// with, so a reply or read mark that landed meanwhile is not overwritten.

import type { PostView } from './api';

/** A delayed write can own just part of a post. Apply it separately to each current copy, including
 *  a React update still in the queue. The first argument is the result for a single-copy listener. */
export type PostChange = (current: PostView) => PostView;
export type UpdatePost = (p: PostView, change?: PostChange) => void;

const held = new Map<string, PostView>();

/** The feed as drawn: replaces what was held. */
export function setCurrent(list: readonly PostView[] | null): void {
  held.clear();
  for (const p of list ?? []) held.set(p.key, p);
}
/** One post, as a write drew it. */
export function putCurrent(p: PostView, change?: PostChange): void {
  const current = held.get(p.key);
  if (!change) held.set(p.key, p);
  else if (current) held.set(p.key, change(current));
}
/** The held copy of p, or p itself when the page holds none. */
export const currentOf = (p: PostView): PostView => held.get(p.key) ?? p;
