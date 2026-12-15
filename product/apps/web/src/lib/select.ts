// The feed and selection bar share the selected post keys. Clear them on exit, after an action,
// when the list changes or when leaving the feed.

import { useSyncExternalStore } from 'react';

interface Chosen { on: boolean; keys: ReadonlySet<string> }
let state: Chosen = { on: false, keys: new Set() };
// The row a shift-click extends from: the last one chosen or unchosen.
let anchor: string | null = null;
const listeners = new Set<() => void>();
const set = (next: Chosen): void => { state = next; for (const l of listeners) l(); };

export const useSelect = (): Chosen => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state);
export const selectState = (): Chosen => state;

/** Starts select mode, with one post chosen when the long press or the menu named it. */
export function enterSelect(key?: string): void {
  anchor = key ?? null;
  set({ on: true, keys: new Set(key ? [key] : []) });
}
export function exitSelect(): void {
  if (!state.on && !state.keys.size) return;
  anchor = null;
  set({ on: false, keys: new Set() });
}
/** Keeps these chosen and nothing else; the mode stays on. */
export function chooseOnly(keys: readonly string[]): void {
  set({ on: state.on, keys: new Set(keys) });
}
/** A tap on a row: toggles it. A shift-click chooses every row between the last one and this, in the order drawn. */
export function toggleSelect(key: string, order: readonly string[], shift: boolean): void {
  const keys = new Set(state.keys);
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const to = order.indexOf(key);
  if (shift && from >= 0 && to >= 0) {
    for (const k of order.slice(Math.min(from, to), Math.max(from, to) + 1)) keys.add(k);
  } else if (keys.has(key)) keys.delete(key);
  else keys.add(key);
  anchor = key;
  set({ on: true, keys });
}
