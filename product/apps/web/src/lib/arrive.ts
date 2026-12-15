// Near the top of the feed, new posts appear immediately. More than 200 px down, the pill under the title
// holds new posts so the current rows stay in place. Tapping it inserts the rows, scrolls to the top in
// 560 ms and fades the highlight. Scrolling back to the top also releases them.
//
// Changes to the feed filter do not count as arrivals. When a post starts needing attention, its dot rings
// three times. Nothing rings on first load. Hidden posts and the first batch after enabling Hidden
// appear in place.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { PostView } from './api';
import { track } from './analytics';

/** Hold new posts behind the pill past this scroll position. */
export const HOLD_BELOW = 200;
/** Release held posts when scrolling back near the top. */
const TOP = 40;
/** Scroll duration after a tap on the pill. */
const SCROLL_MS = 560;
/** Three 1.5 s rings. */
const RING_MS = 4500;
/** Total highlight duration including the fade. */
const LIT_MS = 1450;
const DROP_MS = 600;

// Evaluate the page's cubic-bezier(.32, .72, 0, 1) curve over time.
function ease(t: number): number {
  const x1 = 0.32, y1 = 0.72, x2 = 0, y2 = 1;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 24; i += 1) {
    u = (lo + hi) / 2;
    const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
    if (x < t) lo = u; else hi = u;
  }
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
}

export interface Arrivals {
  /** Held behind the pill: not drawn. */
  held: ReadonlySet<string>;
  /** Dropping in now. */
  arriving: ReadonlySet<string>;
  /** Let in by the pill: when each landed (performance.now()), for its highlight. */
  lit: ReadonlyMap<string, number>;
  /** Ringing: when each ring started (performance.now()). */
  rings: ReadonlyMap<string, number>;
  /** The pill's tap. */
  release: () => void;
}

/**
 * readHidden describes the request that produced these posts. Each wake identifies posts returning
 * from snooze in woke, even without a new request. Track arrivals above the screen switch so arrivals
 * on Taste are remembered. Only hold posts behind the pill while the feed is on screen.
 */
export function useArrivals(posts: PostView[] | null, needs: (p: PostView) => boolean, readHidden = false, wake = 0, onFeed = true, woke: readonly string[] = []): Arrivals {
  const prev = useRef<{ keys: Set<string>; needs: Map<string, boolean>; readHidden: boolean; wake: number } | null>(null);
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [arriving, setArriving] = useState<Set<string>>(new Set());
  const [lit, setLit] = useState<Map<string, number>>(new Map());
  const [rings, setRings] = useState<Map<string, number>>(new Map());
  const [, tick] = useState(0);
  const pending = useRef<{ keys: string[]; y0: number; h0: number } | null>(null);

  useEffect(() => {
    if (!posts) return;
    const keys = new Set(posts.map((p) => p.key));
    const now = new Map(posts.map((p) => [p.key, needs(p)]));
    const was = prev.current;
    prev.current = { keys, needs: now, readHidden, wake };
    if (!was) return;
    const t = performance.now();
    // The first response after enabling Hidden contributes no arrivals.
    const opening = readHidden && !was.readHidden;
    // Posts returning from snooze count as arrivals.
    const back = wake !== was.wake ? woke.filter((k) => keys.has(k)) : [];
    const fresh = opening ? [] : [...posts.filter((p) => !was.keys.has(p.key) && !p.hidden).map((p) => p.key), ...back];
    if (fresh.length) {
      if (onFeed && window.scrollY > HOLD_BELOW) setHeld((h) => new Set([...h, ...fresh]));
      else {
        setArriving(new Set(fresh));
        window.setTimeout(() => setArriving(new Set()), DROP_MS);
      }
    }
    const rang = [...now].filter(([k, n]) => n && !was.needs.get(k)).map(([k]) => k);
    if (rang.length) {
      setRings((r) => new Map([...r, ...rang.map((k) => [k, t] as const)]));
      window.setTimeout(() => setRings((r) => new Map([...r].filter(([, at]) => performance.now() - at < RING_MS))), RING_MS + 50);
    }
    // needs is the page's own rule; it does not change between renders. readHidden changes only with posts.
  }, [posts, wake]);

  // A held post that leaves the feed is no longer held.
  const live = new Set(posts?.map((p) => p.key) ?? []);
  const heldNow = new Set([...held].filter((k) => live.has(k)));

  // Scrolling back to the top by hand lets them in, dropping in as any arrival does.
  useEffect(() => {
    if (!heldNow.size || !onFeed) return undefined;
    const onScroll = (): void => {
      if (window.scrollY >= TOP || pending.current) return;
      const keys = [...heldNow];
      setHeld(new Set());
      setArriving(new Set(keys));
      window.setTimeout(() => setArriving(new Set()), DROP_MS);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  });

  // After the held rows are drawn: keep the place, then glide to the top; a finger or the wheel takes over.
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    const root = document.documentElement;
    const from = p.y0 + (root.scrollHeight - p.h0);
    const land = (): void => {
      const at = performance.now();
      setLit(new Map(p.keys.map((k) => [k, at])));
      window.setTimeout(() => setLit(new Map()), LIT_MS + 100);
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.scrollTo(0, 0);
      land();
      return;
    }
    window.scrollTo(0, from);
    let taken = false;
    const take = (): void => { taken = true; };
    window.addEventListener('touchstart', take, { passive: true, once: true });
    window.addEventListener('wheel', take, { passive: true, once: true });
    const start = performance.now();
    const step = (t: number): void => {
      const k = Math.min(1, (t - start) / SCROLL_MS);
      if (taken) { land(); return; }
      window.scrollTo(0, from * (1 - ease(k)));
      if (k < 1) requestAnimationFrame(step);
      else {
        window.removeEventListener('touchstart', take);
        window.removeEventListener('wheel', take);
        land();
      }
    };
    requestAnimationFrame(step);
  });

  const release = (): void => {
    if (!heldNow.size) return;
    track('new_posts_shown', { count: heldNow.size });
    pending.current = { keys: [...heldNow], y0: window.scrollY, h0: document.documentElement.scrollHeight };
    setHeld(new Set());
    tick((n) => n + 1);
  };

  return { held: heldNow, arriving, lit, rings, release };
}
