// BoardPins positions numbered comments relative to the displayed picture. Cards crop tall pictures
// while the drawer shows the whole image, so store each spot as a fraction of the picture itself.
// Tap a pin to open its note or hold it for 450 ms to move it. Only a tap after selecting “Pin a comment”
// places a pin. tick() gives haptic feedback when picking up a pin or crossing the answer threshold.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement, type RefObject } from 'react';
import { cn } from '../lib/cn';

export interface BoardPinMark {
  n: number;
  x: number;
  y: number;
  text: string;
  /** Identifies the comment and its revision across a held drag. */
  revision?: string;
}

/** What a pin gesture ended with: n null for a new pin; moved false for a pin held and let go in place. */
export interface BoardPinDrop { n: number | null; x: number; y: number; moved: boolean }

export const PIN_HOLD_MS = 450;
const PIN_SLOP = 8;

let hap: HTMLLabelElement | null = null;
/** One tick where the device has a way to make one: navigator.vibrate on Android; on iOS 18 a switch control
 *  ticks the Taptic Engine when it flips, so a hidden one is flipped (board.template.html:3210-3222). */
export function tick(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try { navigator.vibrate(6); } catch { /* not allowed here */ }
    return;
  }
  if (typeof window === 'undefined' || !('ontouchstart' in window)) return;
  try {
    if (!hap || !hap.isConnected) {
      hap = document.createElement('label');
      hap.className = 'pin-haptic';
      hap.setAttribute('aria-hidden', 'true');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      hap.appendChild(input);
      document.body.appendChild(hap);
    }
    hap.click();
  } catch { /* no tick */ }
}

/** Where the picture is drawn inside its element: [left, top, width, height] in the element's own px (pinBox :1841). */
function drawnBox(im: HTMLImageElement): [number, number, number, number] | null {
  const w = im.clientWidth;
  const h = im.clientHeight;
  const nw = im.naturalWidth;
  const nh = im.naturalHeight;
  if (!w || !h || !nw || !nh) return null;
  const cs = getComputedStyle(im);
  const fit = cs.objectFit;
  const s = fit === 'cover' ? Math.max(w / nw, h / nh) : fit === 'contain' ? Math.min(w / nw, h / nh) : fit === 'scale-down' ? Math.min(1, w / nw, h / nh) : fit === 'none' ? 1 : 0;
  if (!s) return [0, 0, w, h];
  const dw = nw * s;
  const dh = nh * s;
  const pos = String(cs.objectPosition || '50% 50%').split(' ');
  const off = (v: string, free: number): number => (/%$/.test(v) ? (free * parseFloat(v)) / 100 : parseFloat(v) || 0);
  return [off(pos[0] ?? '50%', w - dw), off(pos[1] ?? pos[0] ?? '50%', h - dh), dw, dh];
}

/** The spot under a screen point as fractions of the drawn picture; null off the picture unless clamped (pinAt :1855). */
export function pinSpot(im: HTMLImageElement | null, cx: number, cy: number, clamp: boolean): [number, number] | null {
  const bx = im ? drawnBox(im) : null;
  if (!im || !bx) return null;
  const r = im.getBoundingClientRect();
  const k = r.width / (im.offsetWidth || 1) || 1;
  const fx = ((cx - r.left) / k - bx[0]) / bx[2];
  const fy = ((cy - r.top) / k - bx[1]) / bx[3];
  if (clamp) return [Math.max(0, Math.min(1, fx)), Math.max(0, Math.min(1, fy))];
  return fx < 0 || fx > 1 || fy < 0 || fy > 1 ? null : [fx, fy];
}

/** The pin a tap places: the spot under the tap, or null when the tap is off the drawn picture or on a pin or button. */
export function pinTapSpot(im: HTMLImageElement | null, e: { clientX: number; clientY: number; target: EventTarget | null }): BoardPinDrop | null {
  if (e.target instanceof Element && e.target.closest('.pin, button')) return null;
  const at = pinSpot(im, e.clientX, e.clientY, false);
  return at ? { n: null, x: Math.round(at[0] * 10000) / 10000, y: Math.round(at[1] * 10000) / 10000, moved: false } : null;
}

/** The picture's corner inside the layer's positioned parent, by layout offsets: a held card is rotated (pinOffset :1866). */
function offsetIn(im: HTMLElement, host: HTMLElement): [number, number] | null {
  let x = 0;
  let y = 0;
  let e: HTMLElement | null = im;
  while (e && e !== host) {
    x += e.offsetLeft + (e === im ? 0 : e.clientLeft);
    y += e.offsetTop + (e === im ? 0 : e.clientTop);
    e = e.offsetParent as HTMLElement | null;
  }
  return e === host ? [x, y] : null;
}

export interface BoardPinsProps {
  /** The picture the pins sit on. */
  image: RefObject<HTMLImageElement | null>;
  marks: BoardPinMark[];
  /** The pin whose note is open. */
  active?: number;
  /** The pin in the hand, drawn larger with a halo. */
  held?: number;
  /** Markers in the tab order (the drawer); on a card they are not. */
  focusable?: boolean;
  onOpen?: (n: number) => void;
  /** Placing a pin: the picture shows a crosshair. */
  placing?: boolean;
}

/** The markers, laid over the drawn picture; a pin on a part of the picture this view crops away is not drawn. */
export function BoardPins({ image, marks, active, held, focusable = false, onOpen, placing = false }: BoardPinsProps): ReactElement | null {
  const layer = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number; w: number; h: number; bx: number; by: number } | null>(null);
  useEffect(() => {
    const im = image.current;
    if (!im) return undefined;
    const lay = (): void => {
      // The layer sits beside the picture in the same positioned parent; while it is hidden it has no offsetParent.
      const host = im.offsetParent as HTMLElement | null;
      const bx = drawnBox(im);
      const off = host ? offsetIn(im, host) : null;
      if (!bx || !off) { setBox(null); return; }
      setBox({ left: off[0] + bx[0], top: off[1] + bx[1], width: bx[2], height: bx[3], w: im.clientWidth, h: im.clientHeight, bx: bx[0], by: bx[1] });
    };
    lay();
    im.addEventListener('load', lay);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(lay) : null;
    ro?.observe(im);
    return () => { im.removeEventListener('load', lay); ro?.disconnect(); };
  }, [image]);
  useEffect(() => {
    const im = image.current;
    if (!im) return undefined;
    im.classList.toggle('is-placing', placing);
    return () => im.classList.remove('is-placing');
  }, [image, placing]);
  return (
    <div ref={layer} data-slot="board-pins" className="pin-layer" hidden={!box} style={box ? ({ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` } as CSSProperties) : undefined}>
      {box ? marks.map((p) => {
        const px = box.bx + p.x * box.width;
        const py = box.by + p.y * box.height;
        const off = px < -1 || px > box.w + 1 || py < -1 || py > box.h + 1;
        return (
          <span
            key={p.n}
            data-n={p.n}
            role="button"
            tabIndex={focusable ? 0 : -1}
            aria-label={`Pin ${p.n}${p.text ? `: ${p.text}` : ''}`}
            hidden={off}
            className={cn('pin', active === p.n && 'is-on', held === p.n && 'is-up')}
            style={{ left: `${(p.x * 100).toFixed(3)}%`, top: `${(p.y * 100).toFixed(3)}%` } as CSSProperties}
            onClick={(e) => { e.stopPropagation(); onOpen?.(p.n); }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              onOpen?.(p.n);
            }}
          >
            {p.n}
          </span>
        );
      }) : null}
    </div>
  );
}

interface Gesture { pid: number; original: BoardPinMark; n: number; x: number; y: number; mouse: boolean; t: ReturnType<typeof setTimeout> | null; grab: { n: number | null; dx: number; dy: number; x: number; y: number; moved: boolean; cx: number; cy: number } | null }

export interface PinHold {
  /** The pin in the hand and where it is now, to draw while the finger moves. */
  live: { n: number | null; x: number; y: number } | null;
  /** True while a hold is a pin gesture: the card must not swipe or open its drawer. */
  active: () => boolean;
  /** A key or navigation took the card away before the finger lifted. */
  cancel: () => void;
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  };
}

/**
 * The hold that picks up a pin that is there (pinBind :1995-2040, dBind :3335-3347). `enabled` is false for a card with
 * no picture; `onStart` runs when the hold fires (the card goes back to rest); `onDrop` when the finger lifts.
 * A press that moves past 8 px before the hold fires is left to the card (a swipe); a lift before it is a tap.
 * A press that is not on a pin starts nothing.
 */
export function usePinHold(o: { image: RefObject<HTMLImageElement | null>; enabled: boolean; marks: BoardPinMark[]; onStart?: () => void; onDrop: (d: BoardPinDrop) => void }): PinHold {
  const g = useRef<Gesture | null>(null);
  const [live, setLive] = useState<PinHold['live']>(null);
  const latest = useRef(o);
  latest.current = o;
  const clear = (): void => {
    if (g.current?.t) clearTimeout(g.current.t);
    g.current = null;
  };
  useEffect(() => clear, []);
  const start = (): void => {
    const cur = g.current;
    if (!cur) return;
    cur.t = null;
    // Finish handling the pointer even after a refresh. It must not
    // switch from a pin drag to a vote on the picture behind it.
    const p = cur.original;
    const at = pinSpot(latest.current.image.current, cur.x, cur.y, true);
    if (!at) { clear(); return; }
    cur.grab = { n: p.n, dx: p.x - at[0], dy: p.y - at[1], x: p.x, y: p.y, moved: false, cx: cur.x, cy: cur.y };
    latest.current.onStart?.();
    setLive({ n: cur.grab.n, x: cur.grab.x, y: cur.grab.y });
    if (!cur.mouse) tick();
  };
  return {
    live,
    active: () => Boolean(g.current?.grab),
    cancel: () => { clear(); setLive(null); },
    handlers: {
      onPointerDown: (e) => {
        clear();
        if (!latest.current.enabled || e.button > 0 || e.isPrimary === false) return;
        const mk = e.target instanceof Element ? e.target.closest('.pin') : null;
        // Only a pin that is there can be held: the bare picture starts nothing.
        if (!mk) return;
        const original = latest.current.marks.find(p => p.n === Number((mk as HTMLElement).dataset.n));
        if (!original) return;
        g.current = { pid: e.pointerId, original, n: original.n, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', t: null, grab: null };
        // The long press: one timer per press, cleared when the pointer moves away or lifts.
        g.current.t = setTimeout(start, PIN_HOLD_MS);
      },
      onPointerMove: (e) => {
        const cur = g.current;
        if (!cur || e.pointerId !== cur.pid) return;
        if (cur.grab) {
          const gr = cur.grab;
          if (!gr.moved && Math.hypot(e.clientX - gr.cx, e.clientY - gr.cy) < 3) return;
          const at = pinSpot(latest.current.image.current, e.clientX, e.clientY, true);
          if (!at) return;
          gr.moved = true;
          gr.x = Math.max(0, Math.min(1, at[0] + gr.dx));
          gr.y = Math.max(0, Math.min(1, at[1] + gr.dy));
          setLive({ n: gr.n, x: gr.x, y: gr.y });
          return;
        }
        if (Math.hypot(e.clientX - cur.x, e.clientY - cur.y) <= (cur.mouse ? 4 : PIN_SLOP)) return;
        // A mouse drags a pin at once; any other move before the hold is the card's.
        if (cur.mouse && cur.n && e.buttons) {
          if (cur.t) clearTimeout(cur.t);
          start();
        } else clear();
      },
      onPointerUp: (e) => {
        const cur = g.current;
        if (!cur || e.pointerId !== cur.pid) return;
        const gr = cur.grab;
        clear();
        setLive(null);
        const was = cur.original;
        const current = latest.current.marks.find(p => p.n === was.n);
        if (!latest.current.enabled || !current || current.revision !== was.revision || current.x !== was.x || current.y !== was.y || current.text !== was.text) return;
        if (gr) latest.current.onDrop({ n: gr.n, x: Math.round(gr.x * 10000) / 10000, y: Math.round(gr.y * 10000) / 10000, moved: gr.moved });
      },
      onPointerCancel: (e) => {
        const cur = g.current;
        if (!cur || e.pointerId !== cur.pid) return;
        // The browser took the touch away: nothing is kept.
        clear();
        setLive(null);
      },
    },
  };
}
