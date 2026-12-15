// The feed lives at / with posts at /i/<host>/<workspace>/<id>. Boards live at /taste and /taste/<board>.
// Opening a post or the Taste profile (/taste?profile=1) pushes a history entry so Back and the iOS
// edge swipe close it. Switching tabs replaces the entry.

import { useSyncExternalStore } from 'react';

import { openViewer } from './viewer';

export type Route =
  | { screen: 'feed'; post?: { host: string; workspace: string; id: string } }
  | { screen: 'taste'; profile?: boolean }
  | { screen: 'board'; boardId: string; run?: string[]; view?: 'grid' }
  | { screen: 'sessions' }
  | { screen: 'settings' }
  | { screen: 'link'; code: string };

const dec = (s: string): string => {
  try { return decodeURIComponent(s); } catch { return s; }
};

export function parse(address: string): Route {
  const [pathname = '', search = ''] = address.split('?');
  const parts = pathname.split('/').filter(Boolean).map(dec);
  if (parts[0] === 'i' && parts.length === 4) return { screen: 'feed', post: { host: parts[1]!, workspace: parts[2]!, id: parts[3]! } };
  if (parts[0] === 'taste' && parts[1]) {
    // Play selected cards in a run at /taste/<board>?run=<card ids>.
    const q = new URLSearchParams(search);
    const run = (q.get('run') ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 400);
    // Open the All cards grid at /taste/<board>?view=board.
    if (q.get('view') === 'board') return { screen: 'board', boardId: parts[1], view: 'grid' };
    return run.length ? { screen: 'board', boardId: parts[1], run } : { screen: 'board', boardId: parts[1] };
  }
  if (parts[0] === 'taste') return new URLSearchParams(search).get('profile') === '1' ? { screen: 'taste', profile: true } : { screen: 'taste' };
  if (parts[0] === 'sessions' && parts.length === 1) return { screen: 'sessions' };
  if (parts[0] === 'settings' && parts.length === 1) return { screen: 'settings' };
  // humanctl login's page: /link/<code> lets a machine in (screens/link.tsx).
  if (parts[0] === 'link' && parts.length === 2) return { screen: 'link', code: parts[1]!.toUpperCase() };
  return { screen: 'feed' };
}

export function pathOf(r: Route): string {
  if (r.screen === 'taste') return r.profile ? '/taste?profile=1' : '/taste';
  if (r.screen === 'board') return `/taste/${encodeURIComponent(r.boardId)}${r.view === 'grid' ? '?view=board' : r.run?.length ? `?run=${r.run.map(encodeURIComponent).join(',')}` : ''}`;
  if (r.screen === 'sessions') return '/sessions';
  if (r.screen === 'settings') return '/settings';
  if (r.screen === 'link') return `/link/${encodeURIComponent(r.code)}`;
  if (r.post) return `/i/${[r.post.host, r.post.workspace, r.post.id].map(encodeURIComponent).join('/')}`;
  return '/';
}

const listeners = new Set<() => void>();

// The post a tap in the feed is opening: the open post counts every other open as from a link (item_opened).
let tapped: string | null = null;
export const markTapped = (key: string | null): void => { tapped = key; };
/** True once, for the post a feed tap opened. */
export function takeTapped(key: string): boolean {
  const was = tapped === key;
  tapped = null;
  return was;
}
/** Runs after every change of address the page makes or the history brings. */
export function onRouteChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
// The address as the route reads it: the path, and the query for the taste profile.
const here = (): string => window.location.pathname + window.location.search;
let current = typeof window === 'undefined' ? '/' : here();
const sync = (): void => {
  current = here();
  for (const l of listeners) l();
};
if (typeof window !== 'undefined') window.addEventListener('popstate', sync);

export function go(r: Route, how: 'push' | 'replace' = 'push'): void {
  const path = pathOf(r);
  if (path === here()) return;
  // Remember whether a board opened from Feed, including from an open post, to label the back button.
  // Preserve that origin when replacing the board entry.
  const had = (window.history.state as { from?: string } | null)?.from;
  const from = r.screen !== 'board' ? undefined : how === 'push' ? (parse(here()).screen === 'feed' ? 'feed' : undefined) : had;
  const state = { humanctl: r.screen, ...(from ? { from } : {}) };
  if (how === 'push') window.history.pushState(state, '', path);
  else window.history.replaceState(state, '', path);
  sync();
}

/** Show Feed on Back for boards opened from the feed and Taste otherwise. */
export const boardBack = (): 'Feed' | 'Taste' => ((window.history.state as { from?: string } | null)?.from === 'feed' ? 'Feed' : 'Taste');

/** Step back through history for entries pushed by this page, otherwise navigate to fallback. */
export function back(fallback: Route): void {
  const st = window.history.state as { humanctl?: string } | null;
  if (st?.humanctl && window.history.length > 1) window.history.back();
  else go(fallback, 'replace');
}

export function useRoute(): Route {
  const path = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => current, () => '/');
  return parse(path);
}

/**
 * Open board rows as boards. Attached pages open with Done and Share in the viewer,
 * served in a sandbox by the server.
 */
export function openPage(url: string, title = '', keepTab?: () => void): void {
  // An attachment opens over the post, but going to a board unmounts the reply field.
  if (!url.startsWith('/taste/')) openViewer([{ kind: 'page', url, title }]);
  else if (keepTab) {
    keepTab();
    window.open(url, '_blank', 'noopener,noreferrer');
  } else go({ screen: 'board', boardId: decodeURIComponent(url.slice('/taste/'.length)) });
}
