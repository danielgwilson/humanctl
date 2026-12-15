// The board screen is its own chunk (screens/board.tsx and what only it imports). It loads on the first board
// open, or earlier when the browser is idle on the feed or Taste (prefetchBoard).

import { lazy, type LazyExoticComponent } from 'react';

import type { BoardScreen } from '../screens/board';

let started = false;

const load = (): Promise<{ BoardScreen: typeof BoardScreen }> => import('../screens/board');

/**
 * The board screen, for a Suspense boundary (screens/board-gate.tsx). Shares one import() with prefetchBoard.
 * A failed load cannot be retried in the page: React.lazy keeps the rejection, and Chrome keeps a failed module
 * fetch in its module map, so a second import() of the same URL fails at once. The gate's Try again reloads.
 */
export const LazyBoardScreen: LazyExoticComponent<typeof BoardScreen> = lazy(() => load().then((m) => ({ default: m.BoardScreen })));

interface Connection { saveData?: boolean; effectiveType?: string }

/** Save-Data on, or an effective connection of 2g or slower: the prefetch stays off, the board loads when opened. */
export function skipPrefetch(conn: Connection | undefined = (navigator as Navigator & { connection?: Connection }).connection): boolean {
  if (!conn) return false;
  return conn.saveData === true || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g';
}

/**
 * Fetches the board chunk once when the browser is idle (a 2 s timeout stands in for requestIdleCallback), to warm the
 * HTTP cache. It is a fetch(), not an import(): a failed import() stays failed for the page (see LazyBoardScreen), so a
 * prefetch lost to a weak signal would break the real open. A failed fetch leaves nothing behind, and the open fetches fresh.
 * Returns a cancel.
 */
export function prefetchBoard(): () => void {
  const url = document.querySelector<HTMLMetaElement>('meta[name="humanctl-board-chunk"]')?.content;
  if (started || !url || skipPrefetch()) return () => {};
  const run = (): void => {
    if (started) return;
    started = true;
    // The same request a module import makes (CORS, same-origin credentials), so the open finds it in the cache.
    fetch(url, { mode: 'cors', credentials: 'same-origin' }).then((r) => r.arrayBuffer()).catch(() => { started = false; });
  };
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: 5000 });
    return () => cancelIdleCallback(id);
  }
  const t = setTimeout(run, 2000);
  return () => clearTimeout(t);
}
