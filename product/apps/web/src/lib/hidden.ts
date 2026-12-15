// Hidden starts off on every load and is never persisted. While it is on, lib/api.ts requests
// ?hidden=1 for the feed, posts and boards. Discard responses from the other setting.
//
// Turn Hidden off from the eye or Showing hidden row, when leaving a board, and on pagehide,
// loss of window focus or a hidden document. Flush the change in the same task so nothing hidden
// remains on screen when hideHidden returns.
//
// When focus is inside a preview frame, switching apps may skip the window blur event. Poll focus
// every 500 ms in that case. Stop polling when focus returns or Hidden turns off.

import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { track } from './analytics';
import { onRouteChange, parse } from './route';
import { dropFeedCopy } from './feed-copy';

export interface HideMatch { harness?: string; repo?: string; host?: string }
export interface HiddenSummary { showing: boolean; count: number; needsYou: number; boards: number; rules: HideMatch[] }
export interface HiddenList {
  sources: Array<{ key: string; match: HideMatch; at: string; posts: number; boards: number }>;
  items: Array<{ type: 'post' | 'note' | 'ask'; host: string; workspace: string; id: string; title: string; project: string | null; at: string }>;
  boards: Array<{ boardId: string; title: string }>;
}

export type HiddenVia = 'eye' | 'taste' | 'link' | 'row' | 'post' | 'away' | 'toggle' | 'locked';

export interface HiddenState {
  /** Hidden things show. */
  on: boolean;
  /** What the server says is hidden, from the last feed read. */
  summary: HiddenSummary | null;
  /** What is hidden, in words (GET /api/hidden), while on. */
  list: HiddenList | null;
  /** Show the Hidden row for /taste#hidden and Settings even if nothing is hidden. */
  want: boolean;
}

let st: HiddenState = { on: false, summary: null, list: null, want: typeof window !== 'undefined' && window.location.hash === '#hidden' };
const listeners = new Set<() => void>();
function set(next: Partial<HiddenState>, now = false): void {
  st = { ...st, ...next };
  const run = (): void => { for (const l of listeners) l(); };
  if (now) flushSync(run); else run();
}

export const hiddenOn = (): boolean => st.on;
export const hiddenState = (): HiddenState => st;
export function useHidden(): HiddenState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => st, () => st);
}

export function setHiddenSummary(summary: HiddenSummary | undefined): void {
  if (!summary || JSON.stringify(summary) === JSON.stringify(st.summary)) return;
  set({ summary });
}
export function setHiddenList(list: HiddenList | null): void {
  if (st.on || list === null) set({ list });
}
export function wantHiddenRow(): void { set({ want: true }); }

/** Show the eye beside the title when items are hidden or Hidden is on. */
export const anyHidden = (s: HiddenState): boolean => s.on || Boolean(s.summary && (s.summary.count > 0 || s.summary.boards > 0));

export function showHidden(via: HiddenVia): void {
  if (st.on) return;
  // Clear the cached feed before changing visibility (lib/feed-copy.ts).
  dropFeedCopy();
  set({ on: true, list: null }, true);
  track('hidden_shown', { via });
}

/** Run when hidden things go off: the lock releases its token here (lib/lock.ts). */
const offHooks = new Set<() => void>();
export function onHiddenOff(fn: () => void): () => void { offHooks.add(fn); return () => offHooks.delete(fn); }
/** Right after a device check the prompt may still hold the focus: the window's blur is read again after this time. */
let grace = 0;
export function hiddenGrace(ms: number): void { grace = Date.now() + ms; }

let watch = 0;
function watching(on: boolean): void {
  window.clearInterval(watch);
  watch = 0;
  if (on) watch = window.setInterval(() => { if (!st.on) watching(false); else if (!document.hasFocus()) hideHidden('away'); }, 500);
}

/** Off, drawn before this returns. */
export function hideHidden(via: HiddenVia): void {
  if (!st.on) return;
  // Hidden going off drops the copy; a pagehide with nothing showing returns above, so the copy outlives those.
  dropFeedCopy();
  watching(false);
  set({ on: false, list: null }, true);
  for (const h of offHooks) h();
  track('hidden_off', { via });
}

if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) hideHidden('away'); });
  window.addEventListener('pagehide', () => hideHidden('away'));
  window.addEventListener('blur', () => {
    if (!st.on) return;
    // A click into a page preview moves focus into its frame: the window blurs while the document keeps focus.
    window.setTimeout(() => { if (!st.on) return; if (document.hasFocus()) watching(true); else hideHidden('away'); }, Math.max(0, grace - Date.now()));
  });
  window.addEventListener('focus', () => watching(false));
  // Turn Hidden off before drawing the next screen when leaving a board. Use the same reason as pagehide.
  let onBoard = parse(window.location.pathname).screen === 'board';
  onRouteChange(() => {
    const was = onBoard;
    onBoard = parse(window.location.pathname).screen === 'board';
    if (was && !onBoard) hideHidden('away');
  });
}
