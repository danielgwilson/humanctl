// Track snoozed posts with one timer for the next wake. The timer or a fresh read can detect that
// a snooze has ended. Return the post to the top with its tag and ringing dot, and offer Show in
// a toast on the current screen. Ending a snooze manually skips the toast.
import { useEffect, useRef, useState } from 'react';

import type { PostView } from './api';
import { feedPostOf } from './posts';
import { go } from './route';
import { showToast } from './toast';

/** Show opens the feed and brings the post into view with focus. */
export function showPost(key: string): void {
  const find = (): HTMLElement | null => document.querySelector<HTMLElement>(`[data-slot="feed-shell"] [data-slot="post-card"][data-variant="row"][data-id="${CSS.escape(key)}"]`);
  const show = (): void => {
    const row = find();
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    row.focus({ preventScroll: true });
  };
  if (find()) {
    show();
    return;
  }
  // On another screen: the feed first, then the post once it is drawn. Already on the feed (the row narrowed or
  // filtered out), no new history entry.
  if (window.location.pathname !== '/') go({ screen: 'feed' });
  requestAnimationFrame(() => requestAnimationFrame(show));
}

/**
 * Return a counter and the keys of posts that woke on this tick. They arrive like new posts,
 * appearing immediately at the top or waiting behind the pill to preserve the reading position.
 */
export function useWake(posts: PostView[] | null): { tick: number; back: readonly string[] } {
  const [tick, setTick] = useState(0);
  const [back, setBack] = useState<readonly string[]>([]);
  const snoozing = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!posts) return undefined;
    const check = (): boolean => {
      const now = Date.now();
      const byKey = new Map(posts.map((p) => [p.key, p]));
      const back: PostView[] = [];
      for (const p of posts) {
        const until = p.snoozedUntil ? Date.parse(p.snoozedUntil) : NaN;
        if (until > now) snoozing.current.add(p.key);
        else if (snoozing.current.has(p.key) && Number.isFinite(until)) back.push(p);
      }
      for (const k of [...snoozing.current]) {
        const p = byKey.get(k);
        const until = p?.snoozedUntil ? Date.parse(p.snoozedUntil) : NaN;
        if (!(until > now)) snoozing.current.delete(k);
      }
      if (back.length) setBack(back.map((p) => p.key));
      const first = back[0];
      if (first) {
        const t = feedPostOf(first, new Date(now)).title;
        showToast(`Back from snooze: ${t.length > 48 ? `${t.slice(0, 46).trim()}…` : t}`, 6000, { label: 'Show', onPress: () => showPost(first.key) });
      }
      return back.length > 0;
    };
    if (check()) setTick((n) => n + 1);
    const now = Date.now();
    const next = Math.min(...posts.map((p) => (p.snoozedUntil ? Date.parse(p.snoozedUntil) : Infinity)).filter((t) => t > now));
    if (!Number.isFinite(next)) return undefined;
    const id = window.setTimeout(() => {
      if (check()) setTick((n) => n + 1);
    }, Math.min(next - now + 50, 2 ** 31 - 1));
    return () => window.clearTimeout(id);
  }, [posts, tick]);
  return { tick, back };
}
