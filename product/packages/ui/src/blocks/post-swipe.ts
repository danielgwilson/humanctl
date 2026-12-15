// Handle touch swipes with pointer events. Swipe left to archive or right to mark read or unread.
// Preserve vertical scrolling and pull-to-refresh. Start after 10 px when horizontal travel is at least
// 1.3 times vertical travel. Reserve the leftmost 24 px for system navigation. Skip charts, picture sets,
// diffs, fields, horizontal scrollers and elements marked data-noswipe.
// A flick or drag past 45% of the action width opens the tray. Releasing past the larger of 156 px and
// 56% of the post width runs the action. The sides layout uses 96 px. Scroll or tap elsewhere to close
// an open tray. Releasing a swipe never opens the post.
import { useEffect, useRef } from 'react';

export type SwipeKind = 'tray' | 'sides' | 'blocks';

const KEY = 'hub:swipe';
const KINDS: readonly SwipeKind[] = ['tray', 'sides', 'blocks'];

/** Read the device’s swipe style from localStorage, defaulting to tray. */
export function swipeKind(): SwipeKind {
  try {
    const k = localStorage.getItem(KEY) ?? '';
    return KINDS.find((x) => x === k) ?? 'tray';
  } catch {
    return 'tray';
  }
}

/** Save this device’s swipe preference. Selecting the default tray clears the stored value. */
export function setSwipeKind(k: SwipeKind): void {
  try {
    if (k === 'tray') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, k);
  } catch {
    // Storage is off: the choice lasts for this load.
  }
  document.documentElement.dataset.swipe = k;
}

/** One side's width: one 56 px button with the tray's 12 and 16 px sides (SWIPE_W held two; --size-swipe-tray). */
const TRAY = 84;
/** With one action a side, the travel that arms it (SW_ARM). */
const ARM = 96;
const EDGE = 24;
const SLOP = 10;
const ROW = '[data-slot="post-card"][data-variant="row"]';
const OWN = '[data-slot="swipe-tray"], [data-slot="post-chart"], [data-noswipe], [data-slot="post-media"], [data-slot="post-diff"], input, textarea';

export interface SwipeHandlers {
  /** A row starts a swipe: draw its tray. */
  onReveal: (id: string, kind: SwipeKind) => void;
  /** That row has slid back: drop its tray, and only its (another row may be open by then). */
  onHide: (id: string) => void;
  /** Letting go past the mark: Archive on a full swipe to the left, Read or Unread on one to the right. */
  onRun: (id: string, act: 'archive' | 'read', kind: SwipeKind) => void;
  /** A side came open (a flick, or a drag past halfway). */
  onOpened?: (id: string, kind: SwipeKind) => void;
}

/** Something under the finger scrolls sideways by itself: the swipe is its, not the post's (swScrolls). */
function scrollsSideways(el: Element | null, row: Element): boolean {
  for (let n = el; n && n !== row; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 2) {
      const o = getComputedStyle(n).overflowX;
      if (o === 'auto' || o === 'scroll') return true;
    }
  }
  return false;
}

/** The list a row sits in: its parent, or the parent of the context menu's box (primitives/context-menu.tsx) round it. */
const listOf = (n: HTMLElement): HTMLElement | null => (n.parentElement?.matches('[data-slot="context-menu-trigger"]') ? n.parentElement.parentElement : n.parentElement);

/**
 * Swipes on the rows under the element `root` selects (the feed's frame) while `on`. close() puts an open tray back (now: at once, so a menu can anchor to
 * the row's own button). The row's tray is drawn by the page from onReveal; this moves the row and sets --sw, --sw-x,
 * --sw-dx and --sw-ty on it.
 */

export function useRowSwipe(root: string, on: boolean, handlers: SwipeHandlers): { close: (now?: boolean) => void } {
  const h = useRef(handlers);
  h.current = handlers;
  const api = useRef<{ close: (now?: boolean) => void }>({ close: () => undefined });
  useEffect(() => {
    const host = document.querySelector<HTMLElement>(root);
    if (!on || !host) return undefined;
    document.documentElement.dataset.swipe = swipeKind();
    const st = {
      node: null as HTMLElement | null, open: null as HTMLElement | null, pid: 0, x0: 0, y0: 0, base: 0, lock: false,
      lx: 0, lt: 0, v: 0, endedAt: 0, kind: 'tray' as SwipeKind, full: false, fullAt: 0, x: 0,
      /** Where an open row rests: -TRAY with Archive out, TRAY with Read out. */
      at: 0,
    };
    const idOf = (n: HTMLElement): string => n.getAttribute('data-id') ?? '';
    const set = (n: HTMLElement, x: number, settle: boolean): void => {
      st.x = x;
      n.classList.toggle('is-swipe-settle', settle);
      n.classList.toggle('is-swipe-drag', !settle);
      n.classList.toggle('is-swiped', x !== 0);
      n.style.setProperty('--sw-dx', x.toFixed(1));
      n.style.setProperty('--sw', Math.max(0, Math.min(1, Math.abs(x) / (st.kind === 'sides' ? ARM : TRAY))).toFixed(3));
      n.style.setProperty('--sw-x', Math.abs(x).toFixed(1));
    };
    const setFull = (n: HTMLElement, full: boolean): void => {
      if (full === st.full) return;
      st.full = full;
      n.classList.toggle('is-swipe-full', full);
    };
    // The buttons sit level with the middle of the part of the post that is on screen, between the title bar and
    // the tab bar, so they are never off screen or lost in the middle of a tall post (swTray).
    const placeButtons = (n: HTMLElement): void => {
      const r = n.getBoundingClientRect();
      const top = Math.max(r.top, 56);
      const bot = Math.min(r.bottom, window.innerHeight - 100);
      const mid = (bot - top >= 56 ? (top + bot) / 2 : (r.top + r.bottom) / 2) - r.top;
      n.style.setProperty('--sw-ty', String(Math.round(Math.max(Math.min(36, r.height / 2), Math.min(r.height - 36, mid)))));
    };
    const clear = (n: HTMLElement): void => {
      n.classList.remove('is-swipe-settle', 'is-swipe-drag', 'is-swipe-full', 'is-swiped');
      for (const p of ['--sw', '--sw-x', '--sw-dx', '--sw-ty']) n.style.removeProperty(p);
      // The list keeps its clip while another row is open or moving (swClose: only when !sw.open && !sw.node).
      if (!st.open && !st.node) listOf(n)?.classList.remove('is-swiping-list');
    };
    const close = (now = false): void => {
      const n = st.open;
      if (!n) return;
      st.open = null;
      st.full = false;
      const done = (): void => {
        if (st.open === n || st.node === n) return;
        clear(n);
        h.current.onHide(idOf(n));
      };
      if (now || !st.x || !n.isConnected) {
        set(n, 0, false);
        done();
        return;
      }
      const end = (ev: TransitionEvent): void => {
        if (ev.target !== n || ev.propertyName !== 'transform') return;
        n.removeEventListener('transitionend', end);
        done();
      };
      n.addEventListener('transitionend', end);
      set(n, 0, true);
    };
    api.current.close = close;

    const down = (e: PointerEvent): void => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      if (st.open && !st.open.isConnected) st.open = null;
      const t = e.target instanceof Element ? e.target : null;
      const row = t?.closest<HTMLElement>(ROW) ?? null;
      // A touch in the list away from the open row closes it at once (swipe on another row, or open it); one outside the
      // list, the title above it, leaves it to the click below, which closes it and goes no further, as today's list
      // listener and swTap (lib/hub-swipe-page.ts:156-160, :222-225).
      if (st.open && st.open !== row && t && listOf(st.open)?.contains(t)) close();
      if (!row || !host.contains(row) || e.clientX < EDGE) return;
      if (t?.closest(OWN) || scrollsSideways(t, row)) return;
      st.kind = swipeKind();
      document.documentElement.dataset.swipe = st.kind;
      st.node = row;
      st.pid = e.pointerId;
      st.x0 = e.clientX;
      st.y0 = e.clientY;
      st.base = st.open === row ? st.at : 0;
      st.lock = false;
      st.lx = e.clientX;
      st.lt = e.timeStamp;
      st.v = 0;
      st.full = row.classList.contains('is-swipe-full');
      // A full swipe is more than half the post's width, and well past the button.
      st.fullAt = Math.max(TRAY + 72, row.offsetWidth * 0.56);
    };
    const move = (e: PointerEvent): void => {
      const n = st.node;
      if (!n || e.pointerId !== st.pid) return;
      const dx = e.clientX - st.x0;
      const dy = e.clientY - st.y0;
      if (!st.lock) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        // Up and down is the page's scroll; either way across is a swipe, each side has its action.
        if (Math.abs(dx) < Math.abs(dy) * 1.3) {
          st.node = null;
          return;
        }
        st.lock = true;
        if (!st.base) {
          placeButtons(n);
          h.current.onReveal(idOf(n), st.kind);
        }
        listOf(n)?.classList.add('is-swiping-list');
        try {
          n.setPointerCapture(e.pointerId);
        } catch {
          // The pointer has gone already.
        }
      }
      let x = st.base + dx;
      if (st.kind === 'sides') {
        const a = Math.abs(x);
        if (a > 150) x = Math.sign(x) * (150 + (a - 150) * 0.25);
      }
      const dt = Math.max(1, e.timeStamp - st.lt);
      st.v = (e.clientX - st.lx) / dt;
      st.lx = e.clientX;
      st.lt = e.timeStamp;
      setFull(n, st.kind === 'sides' ? Math.abs(x) >= ARM : Math.abs(x) >= st.fullAt);
      set(n, x, false);
    };
    const end = (e: PointerEvent): void => {
      const n = st.node;
      if (!n || e.pointerId !== st.pid) return;
      st.node = null;
      if (!st.lock) return;
      st.endedAt = Date.now();
      const x = st.x;
      const up = e.type === 'pointerup';
      st.open = n;
      // Letting go past the mark runs that side's action: Archive to the left, Read or Unread to the right. An archived
      // post leaves the list, so it slides back only when it stays (Read).
      const act = !(up && st.full) ? null : x > 0 ? 'read' : 'archive';
      if (act) {
        close();
        h.current.onRun(idOf(n), act, st.kind);
        return;
      }
      if (st.kind === 'sides') {
        close();
        return;
      }
      // A flick toward a side decides; a slow drag opens past the halfway point. s is the side: -1 Archive, 1 Read.
      const s = x < 0 ? -1 : 1;
      const v = st.v * s;
      const openIt = up ? v > 0.35 || (Math.abs(x) > TRAY * 0.45 && v > -0.35) : Math.abs(x) > TRAY * 0.5;
      setFull(n, false);
      if (openIt) {
        const was = st.base;
        st.at = s * TRAY;
        set(n, st.at, true);
        if (was !== st.at) h.current.onOpened?.(idOf(n), st.kind);
      } else close();
    };
    // With a tray open, a tap on one of its buttons does its own work, and a tap anywhere else only closes it; the
    // lift that ends a swipe is not a tap on the post (swTap).
    const click = (e: MouseEvent): void => {
      // The lift that ends a swipe lands on the feed: only a click there is that lift. The toast's Undo, tapped
      // straight after a full swipe, is not swallowed.
      const inFeed = e.target instanceof Node && host.contains(e.target);
      if (inFeed && Date.now() - st.endedAt < 250) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!st.open) return;
      if (!st.open.isConnected) {
        st.open = null;
        return;
      }
      if (e.target instanceof Element && e.target.closest('[data-slot="swipe-tray"]')) return;
      close();
      e.preventDefault();
      e.stopPropagation();
    };
    const scroll = (): void => {
      if (st.open) close();
    };
    host.addEventListener('pointerdown', down, { passive: true });
    host.addEventListener('pointermove', move, { passive: true });
    host.addEventListener('pointerup', end, { passive: true });
    host.addEventListener('pointercancel', end, { passive: true });
    window.addEventListener('click', click, true);
    window.addEventListener('scroll', scroll, { passive: true });
    return () => {
      host.removeEventListener('pointerdown', down);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerup', end);
      host.removeEventListener('pointercancel', end);
      window.removeEventListener('click', click, true);
      window.removeEventListener('scroll', scroll);
      if (st.open) clear(st.open);
    };
  }, [on, root]);
  return { close: (now?: boolean) => api.current.close(now) };
}
