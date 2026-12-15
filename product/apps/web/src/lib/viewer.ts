// Opening the media viewer (@humanctl/ui blocks/media-viewer) pushes a history entry above the current
// post or tab. Back or the iOS edge swipe closes the viewer first. Forward reopens it. Share opens the
// system share sheet when available and otherwise copies the URL.

import { useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import type { ViewerItem } from '@humanctl/ui/blocks/media-viewer';

import { showToast } from './toast';

export interface ViewerState {
  open: boolean;
  items: ViewerItem[];
  index: number;
  /** The thumbnail a tapped picture grows from; null for a key, a page or the history. */
  from: HTMLImageElement | null;
  /** Share is available for post attachments only. Board card pictures omit it. */
  share: boolean;
  /** Drawn over a single picture: a board card's pins (screens/zoom-pins.tsx). The board sets it after it opens. */
  layer: ((img: RefObject<HTMLImageElement | null>) => ReactNode) | null;
}

interface ViewEntry { humanctl: 'view'; items: ViewerItem[]; index: number; share: boolean }

let state: ViewerState = { open: false, items: [], index: 0, from: null, share: true, layer: null };
const listeners = new Set<() => void>();
const set = (next: ViewerState): void => {
  state = next;
  for (const l of listeners) l();
};
const entry = (): ViewEntry | null => {
  const st = window.history.state as Partial<ViewEntry> | null;
  return st?.humanctl === 'view' && Array.isArray(st.items) ? (st as ViewEntry) : null;
};

export function openViewer(items: ViewerItem[], index = 0, from: HTMLImageElement | null = null, opts: { share?: boolean } = {}): void {
  if (!items.length) return;
  const share = opts.share ?? true;
  set({ open: true, items, index, from, share, layer: null });
  const e: ViewEntry = { humanctl: 'view', items, index, share };
  if (entry()) window.history.replaceState(e, '');
  else window.history.pushState(e, '', `${window.location.pathname}${window.location.search}#view`);
}

/** Done, Escape or a drag: back through the entry it pushed. */
export function closeViewer(): void {
  if (!state.open) return;
  if (entry()) window.history.back();
  else set({ ...state, open: false });
}

/** The board's pins over its card's picture while the viewer shows it; null takes them away. */
export function setViewerLayer(layer: ViewerState['layer']): void {
  if (state.layer === layer) return;
  set({ ...state, layer });
}

export function pageViewer(index: number): void {
  set({ ...state, index });
  const e = entry();
  // The entry follows the page, so forward reopens on the picture that was showing.
  if (e) window.history.replaceState({ ...e, index }, '');
}

if (typeof window !== 'undefined') {
  // Reloading a viewer entry restores the post or tab with the viewer closed. Replace the entry
  // so a single Back press leaves the post.
  if (entry()) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  window.addEventListener('popstate', () => {
    const e = entry();
    if (state.open && !e) set({ ...state, open: false });
    else if (!state.open && e) set({ open: true, items: e.items, index: e.index, from: null, share: e.share !== false, layer: null });
  });
}

export function useViewer(): ViewerState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state);
}

export async function shareItem(item: ViewerItem): Promise<void> {
  const url = new URL(item.url, window.location.href).href;
  try {
    if (navigator.share) {
      await navigator.share({ title: item.title, url });
      return;
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('Link copied', 2000);
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}
