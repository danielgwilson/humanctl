// Pull to refresh on the feed's frame (lib/hub-refresh-page.ts:48-109): at the top of the list, a pull past
// PULL_AT reloads. iOS rubber-bands the page itself (scrollY goes negative), so there the mark follows the band;
// elsewhere the page has no band (the root's overscroll-behavior-y: contain keeps the browser's own reload out of
// the way) and the list moves by half the finger's travel. Only a touch that starts inside the frame counts, so an
// open post, the viewer or a sheet over it never pulls; a chart takes its own touch. No timer recurs: two one-shot
// timeouts per refresh (the 550 ms least pulse, the 400 ms release).
import { useEffect, useRef, useState, type RefObject } from 'react';

/** How far the pull runs before a release reloads, in px (PTR_AT). */
export const PULL_AT = 64;
/** The first 10 px say whose touch this is (PTR_SLOP). */
const SLOP = 10;
/** The list moves at most this far (lib/hub-refresh-page.ts:96). */
const MAX = 140;
/** A reload faster than the mark's fill reads as a glitch. */
const LEAST_MS = 550;
/** The release animation's length. */
const OUT_MS = 400;

/** What a touch that starts here leaves alone: a chart scrubs, a tapback picks. */
const OWN_TOUCH = '[data-slot="post-chart"], [data-slot="tapback"]';

export function usePull(
  shell: RefObject<HTMLElement | null>,
  main: RefObject<HTMLElement | null>,
  mark: RefObject<HTMLElement | null>,
  onRefresh: (() => Promise<void>) | undefined,
): boolean {
  const [busy, setBusy] = useState(false);
  const run = useRef(onRefresh);
  run.current = onRefresh;
  const on = Boolean(onRefresh);
  useEffect(() => {
    if (!on) return undefined;
    const p = { on: false, x0: 0, y0: 0, dir: '', pull: 0, band: false, busy: false };
    const timers: number[] = [];
    const paint = (px: number): void => {
      p.pull = px;
      const m = mark.current;
      m?.style.setProperty('--pull-p', Math.max(0, Math.min(1, px / PULL_AT)).toFixed(3));
      m?.style.setProperty('--pull-y', Math.min(px, 96).toFixed(1));
      if (!p.band) {
        main.current?.style.setProperty('--pull', px.toFixed(1));
        main.current?.classList.toggle('is-pulled', px > 0);
      }
    };
    const ease = (yes: boolean): void => { main.current?.classList.toggle('is-pull-ease', yes); };
    const go = async (): Promise<void> => {
      p.busy = true;
      setBusy(true);
      ease(true);
      main.current?.classList.add('is-pull-busy');
      main.current?.style.setProperty('--pull', '0');
      mark.current?.classList.add('is-spin');
      const least = new Promise<void>((r) => { timers.push(window.setTimeout(r, LEAST_MS)); });
      try {
        await Promise.all([run.current?.(), least]);
      } catch {
        // The reload says what went wrong on its own; the mark still lets go.
      }
      mark.current?.classList.remove('is-spin');
      mark.current?.classList.add('is-out');
      main.current?.classList.remove('is-pull-busy');
      timers.push(window.setTimeout(() => {
        p.busy = false;
        setBusy(false);
        mark.current?.classList.remove('is-out');
        ease(false);
        paint(0);
      }, OUT_MS));
    };
    const onStart = (e: TouchEvent): void => {
      p.on = false;
      const t = e.target instanceof Element ? e.target : null;
      if (p.busy || e.touches.length !== 1 || window.scrollY > 0 || !t || !shell.current?.contains(t) || t.closest(OWN_TOUCH)) return;
      const f = e.touches[0];
      if (!f) return;
      p.on = true;
      p.band = false;
      p.dir = '';
      p.x0 = f.clientX;
      p.y0 = f.clientY;
      ease(false);
    };
    const onMove = (e: TouchEvent): void => {
      const f = e.touches[0];
      if (!p.on || !f) return;
      const y = window.scrollY;
      const dy = f.clientY - p.y0;
      if (y < 0) {
        p.band = true;
        paint(-y);
        return;
      }
      if (p.band) {
        paint(0);
        return;
      }
      if (y > 0 || dy <= 0) {
        if (p.pull) paint(0);
        if (y > 0) p.on = false;
        return;
      }
      // A sideways touch belongs to something else (a picture set, a swipe); the pull takes one that runs more down
      // than across, so the two never both start.
      if (!p.dir) {
        const dx = Math.abs(f.clientX - p.x0);
        if (dx < SLOP && dy < SLOP) return;
        if (dy <= dx) {
          p.on = false;
          return;
        }
        p.dir = 'y';
      }
      const was = p.pull;
      paint(Math.min(MAX, Math.max(0, dy - SLOP) * 0.5));
      if (was < PULL_AT && p.pull >= PULL_AT && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(8);
        } catch {
          // Some browsers refuse a buzz without a tap first.
        }
      }
    };
    const onEnd = (): void => {
      if (!p.on) return;
      p.on = false;
      if (p.pull >= PULL_AT) {
        void go();
        return;
      }
      ease(true);
      paint(0);
    };
    const onCancel = (): void => {
      p.on = false;
      ease(true);
      paint(0);
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
      for (const t of timers) window.clearTimeout(t);
      main.current?.classList.remove('is-pull-busy', 'is-pull-ease', 'is-pulled');
    };
  }, [on, shell, main, mark]);
  return busy;
}
