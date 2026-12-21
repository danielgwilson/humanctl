// Pinch and pan inside the full-screen picture viewer. Two fingers spread to magnify around the point between
// them; one finger pans while magnified; pinching back to fit drops the transform. Touch only: a mouse and the keys
// leave it alone, and browser zoom is untouched.
//
// Hand-rolled on purpose: @use-gesture (10.3.1) was checked, but the gesture here has to cancel the viewer's drag to
// dismiss and the pin layer's hold and tap from the second finger's first event, and has to page a set by hand
// (touch-action is `none` on the picture, since a `pan-x` picture would hand two fingers to the browser's scroll).
// The math is the standard one: keep the picture point under the fingers' midpoint under the midpoint.
import { useEffect, useRef, type RefObject } from 'react';

export const ZOOM_MAX = 5;
const SNAP = 1.04;
const PAN_SLOP = 6;
/** A one-finger drag on a set past this many px, or a flick faster than FLICK_V px per ms, turns the page. */
const PAGE_DRAG = 40;
const FLICK_V = 0.4;

export interface ViewerZoom {
  /** Magnified now: a one-finger press is a pan, not a dismiss drag. */
  scaled: () => boolean;
  /** A second finger has touched since the press began: the press is not a tap, swipe, hold or drag. */
  multi: () => boolean;
  /** A set page is being dragged by hand. */
  paging: () => boolean;
  /** Back to fit at once (closing, switching pictures). */
  reset: () => void;
}

interface Opts {
  enabled: boolean;
  root: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  /** The element that is moved and scaled: the stage of a single picture, the current picture of a set. */
  target: () => HTMLElement | null;
  /** The press this finger began is over: cancel a pending dismiss drag. */
  onCancel: () => void;
  /** A set: one finger at fit pages sideways by hand. */
  set: boolean;
  count: number;
  index: number;
  pageWidth: () => number;
  onPage: (i: number) => void;
  /** The target changes with this (a picture, an index): the old one goes back to fit. */
  key: string;
}

interface Pt { x: number; y: number }

export function useViewerZoom(o: Opts): ViewerZoom {
  const st = useRef({ s: 1, x: 0, y: 0 });
  const latest = useRef(o);
  latest.current = o;
  const api = useRef<ViewerZoom & { apply: () => void } | null>(null);
  if (!api.current) {
    const apply = (): void => {
      const { s, x, y } = st.current;
      const t = latest.current.target();
      const r = latest.current.root.current;
      if (t) {
        t.style.transform = s === 1 ? '' : `translate(${x}px, ${y}px) scale(${s})`;
        t.style.transformOrigin = s === 1 ? '' : '0 0';
      }
      if (r) {
        if (s === 1) { r.removeAttribute('data-scaled'); r.style.removeProperty('--viewer-zoom'); }
        else { r.setAttribute('data-scaled', ''); r.style.setProperty('--viewer-zoom', String(s)); }
      }
    };
    api.current = {
      apply,
      scaled: () => st.current.s > 1,
      multi: () => multiFlag.current,
      paging: () => pagingFlag.current,
      reset: () => { st.current = { s: 1, x: 0, y: 0 }; apply(); },
    };
  }
  const multiFlag = useRef(false);
  const pagingFlag = useRef(false);

  // A new picture or a closed viewer starts at fit. The old target is cleared by key, before the new one is read.
  const prevTarget = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const t = o.target();
    if (prevTarget.current && prevTarget.current !== t) {
      prevTarget.current.style.transform = '';
      prevTarget.current.style.transformOrigin = '';
    }
    prevTarget.current = t;
    st.current = { s: 1, x: 0, y: 0 };
    api.current?.apply();
  }, [o.key, o.enabled]);

  useEffect(() => {
    const body = o.body.current;
    if (!o.enabled || !body) return undefined;
    const pts = new Map<number, Pt>();
    let pinch: { d: number; mx: number; my: number; s: number; x: number; y: number } | null = null;
    let pan: { id: number; sx: number; sy: number; x: number; y: number; on: boolean } | null = null;
    let page: { id: number; x0: number; y0: number; left: number; t0: number; on: boolean; lock: 'x' | 'y' | null } | null = null;
    let synthetic = false;

    const box = (): DOMRect => body.getBoundingClientRect();
    const clamp = (): void => {
      const b = box();
      const z = st.current;
      z.s = Math.min(ZOOM_MAX, Math.max(1, z.s));
      z.x = Math.min(0, Math.max(b.width - b.width * z.s, z.x));
      z.y = Math.min(0, Math.max(b.height - b.height * z.s, z.y));
    };
    /** The finger's press is told it was cancelled, so the viewer's drag and the pin layer's hold and tap end. */
    const cancelPress = (id: number): void => {
      const b = latest.current.body.current;
      const el = b?.querySelector('[data-slot="board-zoom-pins"]') ?? b?.querySelector('.viewer-img');
      latest.current.onCancel();
      if (!el) return;
      synthetic = true;
      try { el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch', bubbles: true })); } finally { synthetic = false; }
    };
    const mid = (): { d: number; mx: number; my: number } => {
      const [a, b] = [...pts.values()] as [Pt, Pt];
      const r = box();
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    };

    const down = (e: PointerEvent): void => {
      if (synthetic || e.pointerType === 'mouse') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        multiFlag.current = false;
        const onPin = e.target instanceof Element && e.target.closest('.pin');
        if (st.current.s > 1 && !onPin) pan = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: st.current.x, y: st.current.y, on: false };
        else if (latest.current.set && st.current.s === 1) page = { id: e.pointerId, x0: e.clientX, y0: e.clientY, left: body.scrollLeft, t0: performance.now(), on: false, lock: null };
        return;
      }
      if (pts.size === 2) {
        // The second finger: nothing else sees it, and the first finger's press is cancelled.
        e.stopPropagation();
        multiFlag.current = true;
        pan = null;
        if (page?.on) { const w = latest.current.pageWidth() || 1; body.scrollTo({ left: Math.round(page.left / w) * w }); body.style.scrollSnapType = ''; }
        page = null;
        pagingFlag.current = false;
        cancelPress([...pts.keys()][0]!);
        const m = mid();
        pinch = { ...m, s: st.current.s, x: st.current.x, y: st.current.y };
        return;
      }
      e.stopPropagation();
    };
    const move = (e: PointerEvent): void => {
      if (synthetic || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        e.stopPropagation();
        const m = mid();
        const z = st.current;
        z.s = Math.min(ZOOM_MAX, Math.max(1, pinch.s * (m.d / pinch.d)));
        // The picture point that was under the first midpoint stays under the midpoint now.
        const k = z.s / pinch.s;
        z.x = m.mx - (pinch.mx - pinch.x) * k;
        z.y = m.my - (pinch.my - pinch.y) * k;
        clamp();
        api.current?.apply();
        return;
      }
      if (multiFlag.current) { e.stopPropagation(); return; }
      if (pan && e.pointerId === pan.id) {
        const dx = e.clientX - pan.sx;
        const dy = e.clientY - pan.sy;
        if (!pan.on && Math.hypot(dx, dy) < PAN_SLOP) return;
        if (!pan.on) { pan.on = true; cancelPress(pan.id); }
        st.current.x = pan.x + dx;
        st.current.y = pan.y + dy;
        clamp();
        api.current?.apply();
        return;
      }
      if (page && e.pointerId === page.id) {
        const dx = e.clientX - page.x0;
        const dy = e.clientY - page.y0;
        if (!page.lock) {
          if (Math.hypot(dx, dy) < PAN_SLOP) return;
          page.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
          if (page.lock === 'x') { page.on = true; pagingFlag.current = true; body.style.scrollSnapType = 'none'; latest.current.onCancel(); }
        }
        if (page.lock === 'x') body.scrollLeft = page.left - dx;
      }
    };
    const up = (e: PointerEvent): void => {
      if (synthetic || !pts.has(e.pointerId)) return;
      const wasPinch = Boolean(pinch);
      pts.delete(e.pointerId);
      if (wasPinch || multiFlag.current) e.stopPropagation();
      if (pinch && pts.size < 2) {
        pinch = null;
        if (st.current.s < SNAP) api.current?.reset();
        // The finger left on the screen neither pans nor pages until it lifts: the pinch has ended the press.
        pan = null;
      }
      if (page && e.pointerId === page.id) {
        const w = latest.current.pageWidth();
        if (page.on && w) {
          const dx = e.clientX - page.x0;
          const v = (e.clientX - page.x0) / Math.max(1, performance.now() - page.t0);
          let i = Math.round(page.left / w);
          if (Math.abs(dx) > PAGE_DRAG || Math.abs(v) > FLICK_V) i += dx < 0 ? 1 : -1;
          i = Math.min(latest.current.count - 1, Math.max(0, i));
          body.scrollTo({ left: i * w, behavior: 'smooth' });
          window.setTimeout(() => { body.style.scrollSnapType = ''; }, 450);
          latest.current.onPage(i);
        }
        page = null;
        pagingFlag.current = false;
      }
      if (pan && e.pointerId === pan.id) pan = null;
      if (pts.size === 0) multiFlag.current = false;
    };
    const cancel = (e: PointerEvent): void => { up(e); };

    body.addEventListener('pointerdown', down, true);
    body.addEventListener('pointermove', move, true);
    body.addEventListener('pointerup', up, true);
    body.addEventListener('pointercancel', cancel, true);
    return () => {
      body.removeEventListener('pointerdown', down, true);
      body.removeEventListener('pointermove', move, true);
      body.removeEventListener('pointerup', up, true);
      body.removeEventListener('pointercancel', cancel, true);
      pagingFlag.current = false;
      multiFlag.current = false;
    };
  }, [o.enabled, o.body, o.set]);

  return api.current as ViewerZoom;
}
