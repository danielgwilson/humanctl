// Show a page or picture full screen, as in iOS Quick Look or the X and Threads media viewers.
// Done and Escape close the viewer. Share sends its address. Drag down 120 px on the bar or image,
// or flick quickly, to dismiss. A tapped picture grows from its thumbnail and returns there on close.
// Without a visible thumbnail the viewer slides away. Page through picture sets using swipes or,
// on a laptop, chevrons and arrow keys. Dots indicate the current picture.
//
// The app holds what is open, the history entry (back closes the viewer) and the share sheet. The board shows a
// card's picture in it too.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { Glyph } from '../icons/glyph';
import { animate, tweens } from '../motion';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';
import { useViewerZoom } from './viewer-zoom';

export interface ViewerItem {
  kind: 'image' | 'page';
  url: string;
  /** The bar's title: the page's or picture's name. */
  title: string;
}

export interface MediaViewerProps {
  open: boolean;
  /** One page, one picture, or a set of pictures that pages sideways. */
  items: ViewerItem[];
  /** The item on screen. */
  index: number;
  /** The set was paged to another picture. */
  onIndex?: (index: number) => void;
  /** Done, Escape or a drag past the line. A picture has flown back into its thumbnail by then. */
  onClose: () => void;
  /** Share at the top right; left out, there is no Share. */
  onShare?: (item: ViewerItem) => void;
  /** The thumbnail a tapped picture grows from. Left out (a key, a link, a page) it slides up. */
  from?: HTMLImageElement | null;
  /** Inside a frame (the catalog) it fills its parent instead of the window. */
  contained?: boolean;
  /** Drawn over a single picture (not a set, not a page): a board card's pins (BoardZoomPins). */
  layer?: ((img: RefObject<HTMLImageElement | null>) => ReactNode) | null;
}

/** A drag down closes the viewer past this many px, or on a flick faster than FLICK px per ms past FLICK_MIN px (lib/hub-viewer-page.ts:105). */
const DISMISS = 120;
const FLICK = 0.6;
const FLICK_MIN = 30;

const reduced = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where a picture of this size rests inside a box, shown whole (lib/hub-zoom-page.ts:49-52). */
function fit(box: DOMRect, w: number, h: number): { left: number; top: number; width: number; height: number } {
  const k = Math.min(box.width / w, box.height / h);
  return { left: box.left + (box.width - w * k) / 2, top: box.top + (box.height - h * k) / 2, width: w * k, height: h * k };
}

/** A thumbnail of this picture that is on screen, outside the viewer: the one it flies back to. */
function thumbOf(url: string, hint: HTMLImageElement | null | undefined): HTMLImageElement | null {
  const seen = (el: HTMLImageElement): boolean => {
    if (!el.isConnected || !el.naturalWidth || el.closest('[data-slot="media-viewer"]')) return false;
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom <= 0 || r.top >= window.innerHeight) return false;
    // In a set that scrolls sideways, the picture must be the one in view there.
    const row = el.closest('.media-set-track');
    if (row) {
      const b = row.getBoundingClientRect();
      const mid = (r.left + r.right) / 2;
      if (mid < b.left || mid > b.right) return false;
    }
    return !el.closest('[inert]');
  };
  if (hint && hint.getAttribute('src') === url && seen(hint)) return hint;
  return [...document.querySelectorAll<HTMLImageElement>('img')].find((i) => i.getAttribute('src') === url && seen(i)) ?? null;
}

const radiusOf = (el: Element): number => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;

export function MediaViewer({ open, items, index, onIndex, onClose, onShare, from, contained = false, layer = null }: MediaViewerProps): ReactElement {
  const pic = useRef<HTMLImageElement | null>(null);
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  // live: the content is drawn (it goes once the slide down ends, so a page stops running its scripts).
  const [live, setLive] = useState(open);
  // zoom: opened by a tap on a picture, so it opens and closes with no slide (lib/hub-zoom-page.ts:76-80).
  const [zoom, setZoom] = useState(false);
  const [flying, setFlying] = useState(false);
  const [dragging, setDragging] = useState(false);
  const busy = useRef(false);
  const item = items[Math.min(Math.max(0, index), items.length - 1)];
  const set = items.length > 1 && items.every((x) => x.kind === 'image');
  const image = item?.kind === 'image';
  const abortDrag = useRef<(() => void) | null>(null);
  const zoomApi = useViewerZoom({
    enabled: open && live && image,
    root,
    body,
    key: `${item?.url ?? ''}:${set ? index : 0}`,
    set,
    count: items.length,
    index,
    pageWidth: () => pageWidth(),
    onPage: (i) => { if (i !== index) onIndex?.(i); },
    onCancel: () => abortDrag.current?.(),
    target: () => (set ? body.current?.querySelectorAll<HTMLElement>('.viewer-img')[index] ?? null : body.current?.querySelector<HTMLElement>('.viewer-stage') ?? null),
  });

  /** A copy of the thumbnail flies between two boxes while the ground fades (lib/hub-zoom-page.ts:58-70). */
  const fly = useCallback(async (thumb: HTMLImageElement, a: { left: number; top: number; width: number; height: number }, b: { left: number; top: number; width: number; height: number }, r0: number, r1: number, opening: boolean): Promise<void> => {
    const v = root.current;
    if (!v) return;
    const ghost = thumb.cloneNode(false) as HTMLImageElement;
    ghost.removeAttribute('loading');
    ghost.alt = '';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.className = 'viewer-ghost';
    // Its first box goes in as numbers the stylesheet turns into a place, so nothing flashes before the flight starts.
    ghost.style.setProperty('--ghost-left', String(a.left));
    ghost.style.setProperty('--ghost-top', String(a.top));
    ghost.style.setProperty('--ghost-width', String(a.width));
    ghost.style.setProperty('--ghost-height', String(a.height));
    document.body.appendChild(ghost);
    busy.current = true;
    thumb.style.visibility = 'hidden';
    setFlying(true);
    try {
      await Promise.all([
        animate(ghost, { left: [a.left, b.left], top: [a.top, b.top], width: [a.width, b.width], height: [a.height, b.height], borderRadius: [r0, r1] }, tweens.grow),
        animate(v, { opacity: opening ? [0, 1] : [1, 0] }, opening ? tweens.zoomFadeIn : tweens.zoomFadeOut),
      ]);
    } finally {
      ghost.remove();
      thumb.style.visibility = '';
      setFlying(false);
      busy.current = false;
    }
  }, []);

  // Opening: draw the content, take focus, and grow from the thumbnail when a tap opened a picture.
  useLayoutEffect(() => {
    if (!open) return;
    if (root.current) root.current.style.opacity = '';
    setLive(true);
    back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const tapped = Boolean(from) && items[index]?.kind === 'image';
    setZoom(Boolean(from));
    done.current?.focus({ preventScroll: true });
    const v = root.current;
    if (!tapped || !v) return;
    const thumb = from && !reduced() ? thumbOf(items[index]!.url, from) : null;
    if (!thumb) {
      // Reduce Motion, or no thumbnail in view: the viewer fades in where it rests.
      void animate(v, { opacity: [0, 1] }, tweens.zoomFadeIn);
      return;
    }
    const box = body.current?.getBoundingClientRect();
    if (!box) return;
    void fly(thumb, thumb.getBoundingClientRect(), fit(box, thumb.naturalWidth, thumb.naturalHeight), radiusOf(thumb), 0, true);
    // Opens once per `open`; the items and the thumbnail are read as they are at that moment.
  }, [open]);

  // Closing from outside (back, or the app): at once after a tap opened it, else the slide down runs.
  useEffect(() => {
    if (open) return;
    setDragging(false);
    if (zoom) setLive(false);
    const f = back.current;
    back.current = null;
    if (f?.isConnected && root.current?.contains(document.activeElement)) f.focus({ preventScroll: true });
  }, [open, zoom]);

  /** Done, Escape, a drag: a picture flies back into its thumbnail first when one is on screen. */
  const close = useCallback(async (): Promise<void> => {
    if (busy.current) return;
    zoomApi.reset();
    const v = root.current;
    const thumb = zoom && image && item && !reduced() ? thumbOf(item.url, from) : null;
    if (!thumb || !v || !item) {
      // No place to fly back to: the viewer slides away as it does for a page.
      setZoom(false);
      onClose();
      return;
    }
    const shown = [...(body.current?.querySelectorAll<HTMLImageElement>('.viewer-img') ?? [])].find((i) => i.getAttribute('src') === item.url);
    const a = fit((shown ?? body.current ?? v).getBoundingClientRect(), thumb.naturalWidth, thumb.naturalHeight);
    await fly(thumb, a, thumb.getBoundingClientRect(), 0, radiusOf(thumb), false);
    onClose();
  }, [fly, from, image, item, onClose, zoom, zoomApi]);

  // Keys while it is open: Escape closes, left and right page a set. Nothing under it hears them.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A field drawn over the picture (a pin's note) keeps its own keys: Escape there closes the note first.
      if (e.target instanceof HTMLElement && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        void close();
      } else if (set && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        e.stopPropagation();
        step(e.key === 'ArrowLeft' ? -1 : 1, false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // A set opens on the picture that was tapped; the title and dots follow the page on screen.
  const pageWidth = (): number => {
    const b = body.current;
    const first = b?.querySelector<HTMLElement>('.viewer-img');
    return b && first ? first.offsetWidth + (parseFloat(getComputedStyle(b).columnGap) || 0) : 0;
  };
  useLayoutEffect(() => {
    if (!open || !set || !live) return;
    const w = pageWidth();
    if (w && body.current) body.current.scrollLeft = index * w;
    // Placed once when it opens; scrolling moves it after that.
  }, [open, set, live]);
  const raf = useRef(0);
  const onScroll = (): void => {
    if (!set || raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const w = pageWidth();
      if (!w || !body.current) return;
      const i = Math.min(items.length - 1, Math.max(0, Math.round(body.current.scrollLeft / w)));
      if (i !== index) onIndex?.(i);
    });
  };
  function step(d: number, smooth: boolean): void {
    const b = body.current;
    const w = pageWidth();
    if (!b || !w) return;
    const i = Math.min(items.length - 1, Math.max(0, index + d));
    b.scrollTo({ left: i * w, behavior: smooth && !reduced() ? 'smooth' : 'auto' });
    if (i !== index) onIndex?.(i);
  }

  // A drag down from the bar or a picture follows the finger; a page keeps its own scroll (lib/hub-viewer-page.ts:89-110).
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>): void => {
    if (!open || e.button > 0 || busy.current) return;
    const t = e.target as Element;
    const onBar = Boolean(t.closest('.viewer-bar')) && !t.closest('button');
    // A magnified picture is panned, not dragged closed; a second finger never starts a drag.
    const onImg = Boolean(t.closest('.viewer-img')) && e.isPrimary && !zoomApi.scaled();
    if (!onBar && !onImg) return;
    const y0 = e.clientY;
    const t0 = performance.now();
    let dy = 0;
    let ended = false;
    let cancelled = false;
    abortDrag.current = () => {
      if (cancelled || ended) return;
      cancelled = true;
      dy = 0;
      root.current?.style.removeProperty('--viewer-drag');
      setDragging(false);
    };
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the document listeners still hear the rest.
    }
    setDragging(true);
    const move = (ev: PointerEvent): void => {
      if (cancelled) return;
      dy = Math.max(0, ev.clientY - y0);
      root.current?.style.setProperty('--viewer-drag', String(dy));
    };
    const end = (): void => {
      if (ended) return;
      ended = true;
      if (abortDrag.current) abortDrag.current = null;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      const fast = dy / Math.max(1, performance.now() - t0) > FLICK;
      root.current?.style.removeProperty('--viewer-drag');
      setDragging(false);
      if (cancelled || zoomApi.multi()) return;
      if (dy > DISMISS || (fast && dy > FLICK_MIN)) void close();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    e.target.addEventListener('lostpointercapture', end, { once: true });
  };

  // The page under it does not scroll with the wheel while it is open.
  useEffect(() => {
    const v = root.current;
    if (!v || !open) return undefined;
    const stop = (e: WheelEvent): void => {
      if (!(e.target instanceof Element) || !e.target.closest('.viewer-body') || !set) e.preventDefault();
    };
    v.addEventListener('wheel', stop, { passive: false });
    return () => v.removeEventListener('wheel', stop);
  }, [open, set]);

  // Opened by a tap on a picture: no slide, from the first frame (the class must not wait for an effect).
  const zoomed = open ? Boolean(from) : zoom;
  return (
    <section
      ref={root}
      data-slot="media-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={item?.title || 'Viewer'}
      aria-hidden={!open}
      inert={!open}
      onPointerDown={onPointerDown}
      onTransitionEnd={(e) => {
        if (e.target === root.current && !open) setLive(false);
      }}
      className={cn('viewer', open ? 'is-open transition-push-open' : 'transition-push', image && 'is-image', set && 'is-set', zoomed && 'is-zoom', dragging && 'is-drag', flying && 'is-flying', contained && 'is-contained')}
    >
      <header className="viewer-bar">
        <Pressable ref={done} type="button" onClick={() => void close()} className="viewer-done type-headline">
          Done
        </Pressable>
        <b className="viewer-title type-headline">{item?.title}</b>
        {onShare && item ? (
          <Pressable type="button" aria-label="Share" onClick={() => onShare(item)} className="viewer-share">
            <Glyph name="share" className="size-glyph-large" />
          </Pressable>
        ) : (
          <span aria-hidden="true" />
        )}
      </header>
      <div ref={body} className="viewer-body no-scrollbar" onScroll={onScroll}>
        {live && item
          ? set
            ? items.map((x) => <img key={x.url} className="viewer-img" src={x.url} alt={x.title} decoding="async" draggable={false} />)
            : image
              ? (
                <div className="viewer-stage">
                  <img ref={pic} className="viewer-img" src={item.url} alt={item.title} draggable={false} />
                  {layer ? layer(pic) : null}
                </div>
              )
              : <iframe className="viewer-frame" sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" title={item.title} src={item.url} />
          : null}
      </div>
      {set ? (
        <>
          <Pressable type="button" tabIndex={-1} aria-label="Previous picture" disabled={index <= 0} onClick={() => step(-1, true)} className="viewer-nav is-prev">
            <Glyph name="chevLeft" className="size-glyph-row" />
          </Pressable>
          <Pressable type="button" tabIndex={-1} aria-label="Next picture" disabled={index >= items.length - 1} onClick={() => step(1, true)} className="viewer-nav is-next">
            <Glyph name="chev" className="size-glyph-row" />
          </Pressable>
          <div className="viewer-dots" aria-hidden="true">
            {items.map((x, i) => (
              <i key={x.url} className={cn('viewer-dot', i === index && 'is-on')} />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
