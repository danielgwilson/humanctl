// Tap a project, machine or agent to filter the feed. Tap again, choose Show all or press Escape to clear it.
// The URL preserves the filter for reloads and links (/?project=orchard, /?machine=studio, /?agent=<key>).
// Clear the filter automatically when the last matching post leaves the feed.

import { useSyncExternalStore } from 'react';

import { track } from './analytics';
import type { PostView } from './api';
import { agentName } from './posts';
import { onRouteChange } from './route';

export type NarrowBy = 'project' | 'machine' | 'agent';
export interface Narrow { by: NarrowBy; v: string }

const BYS: readonly NarrowBy[] = ['project', 'machine', 'agent'];

/** What a post narrows by: its project's name, its machine's host, or its agent (machine, session else checkout, name), lowercased. */
export function narrowKey(p: PostView, by: NarrowBy): string {
  if (by === 'project') return p.origin.project && p.origin.project !== 'fleet' ? p.origin.project.toLowerCase() : '';
  if (by === 'machine') return p.host;
  return [p.host, p.origin.session || p.workspace, agentName(p)].join('/').toLowerCase();
}

function fromUrl(): Narrow | null {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search);
    for (const by of BYS) {
      const v = q.get(by);
      if (v) return { by, v: by === 'machine' ? v : v.toLowerCase() };
    }
  } catch {
    // A query the browser cannot parse narrows nothing.
  }
  return null;
}

let state: Narrow | null = fromUrl();
// Taps that narrowed or widened the feed: the list settles in on each (Escape and a link do not count).
let taps = 0;
const listeners = new Set<() => void>();

/** Update the feed filter in the URL while preserving other query parameters. */
export function syncNarrowUrl(): void {
  if (window.location.pathname !== '/') return;
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(window.location.search);
  } catch {
    return;
  }
  const was = q.toString();
  for (const by of BYS) q.delete(by);
  if (state) q.set(state.by, state.v);
  const now = q.toString();
  if (now !== was) window.history.replaceState(window.history.state, '', `/${now ? `?${now}` : ''}${window.location.hash}`);
}

// Back on the feed (closing a post, the Feed tab) its address takes the narrowing again.
if (typeof window !== 'undefined') onRouteChange(syncNarrowUrl);

export function setNarrow(next: Narrow | null): void {
  state = next;
  syncNarrowUrl();
  for (const l of listeners) l();
}

/** Toggle a project, machine or agent filter and return to the top. Pass null for Show all. */
export function narrowTap(n: Narrow | null, moved = true): Narrow | null {
  const same = n !== null && state !== null && state.by === n.by && state.v === n.v;
  // Animate changes on tap and apply them immediately on Escape.
  if (moved) taps += 1;
  setNarrow(n && !same ? n : null);
  track('feed_narrowed', { by: state ? state.by : 'none' });
  window.scrollTo(0, 0);
  return state;
}

/**
 * Following a project, machine or agent from an open post closes the post and filters the feed.
 * Disable browser scroll restoration during the history change and wait for the feed URL
 * before scrolling to the top.
 */
export function narrowFromPost(n: Narrow, close: () => void): void {
  const was = window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
  const off = onRouteChange(() => {
    if (window.location.pathname !== '/') return;
    off();
    // After the browser's own step back has settled: two frames on.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      window.history.scrollRestoration = was;
    }));
  });
  close();
  narrowTap(n);
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
/** The narrowing now, for code outside React (the palette). */
export const narrowState = (): Narrow | null => state;
export const useNarrow = (): Narrow | null => useSyncExternalStore(subscribe, () => state, () => null);
export const useNarrowTaps = (): number => useSyncExternalStore(subscribe, () => taps, () => 0);
