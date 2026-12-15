// An image block and an images block (lib/hub-page.ts:145-148 .shot; lib/hub-shots-page.ts:48-74 .set).
// One image fills the column at 16:10 in the feed, cropped from its top, and shows whole up to 460 px tall on
// the open post. A set is a row of rounded pictures that scrolls sideways, as tall as the first picture allows
// up to a cap, with a dot per picture; layout "pages" shows one picture to a page, cropped from its top.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { GroupedList } from '../ios/grouped-list';
import { cn } from '../lib/cn';
import { sharpen } from '../motion/sharpen';
import { pictureBlur } from './picture-blur';
import type { ImageBlock, ImagesBlock } from '../lib/post-types';

export interface PostMediaProps {
  block: ImageBlock | ImagesBlock;
  /** The open post shows a picture whole, and a set taller. */
  open?: boolean;
  /** A picture was tapped or opened by a key. `from` is the picture a pointer tapped, for the viewer to grow from. */
  onOpenImage?: (url: string, index: number, from: HTMLImageElement | null) => void;
}

type Open = (from: HTMLImageElement | null) => void;

/** Sharpen a cached preview as the picture loads, or fade in the picture if no preview exists.
 *  Each page in a set clips its own preview. See blocks/picture-blur.ts and motion/sharpen.ts. */
function Picture({ url, alt, className, onClick }: { url: string; alt: string; className: string; onClick?: Open | undefined }): ReactElement {
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const store = pictureBlur();
    if (el.complete && el.naturalWidth) {
      store?.learn(url, el);
      return undefined;
    }
    const soft = store?.get(url) ?? null;
    const page = el.closest<HTMLElement>('.media-set-page');
    if (soft) {
      el.style.backgroundImage = `url("${soft}")`;
      el.classList.add('is-blur');
      page?.classList.add('is-blur-clip');
    }
    let live = true;
    const loaded = (): void => {
      void sharpen(el, Boolean(soft)).then(() => {
        el.style.backgroundImage = '';
        el.classList.remove('is-blur');
        page?.classList.remove('is-blur-clip');
      });
      const learn = (): void => { if (live) store?.learn(url, el); };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(learn);
      else learn();
    };
    el.addEventListener('load', loaded, { once: true });
    return () => {
      live = false;
      el.removeEventListener('load', loaded);
    };
  }, [url]);
  const img = <img ref={ref} src={url} alt={alt} loading="lazy" decoding="async" className={className} />;
  if (!onClick) return img;
  return (
    <Pressable
      type="button"
      // A click with no pointer (Enter, Space) has detail 0: the viewer then opens with no flight, as today's key does.
      onClick={(e) => onClick(e.detail > 0 ? e.currentTarget.querySelector('img') : null)}
      aria-label={`Open ${alt}`}
      className="block w-full cursor-zoom-in"
    >
      {img}
    </Pressable>
  );
}

/**
 * Left and right move through a set, as today (lib/hub-shots-page.ts:245-261): on a post that has the focus (or a
 * picture of it), and in the open post. A key moves at once; a chevron glides. Never in a field.
 */
function useSetKeys(track: RefObject<HTMLDivElement | null>, open: boolean, step: (d: number, smooth: boolean) => void): void {
  const go = useRef(step);
  go.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      const t = track.current;
      const ae = document.activeElement;
      if (!t || (ae instanceof HTMLElement && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT' || ae.isContentEditable))) return;
      const post = t.closest('[data-slot="post-card"]');
      const first = post?.querySelector('.media-set-track') === t;
      const mine = (ae instanceof Element && t.contains(ae)) || (first && ae instanceof Element && post?.contains(ae) && post.getAttribute('data-variant') === 'row')
        || (first && open && Boolean(t.closest('[data-slot="push-screen"][aria-hidden="false"]')) && !document.querySelector('[data-slot="media-viewer"][aria-hidden="false"]'));
      if (!mine) return;
      e.preventDefault();
      go.current(e.key === 'ArrowLeft' ? -1 : 1, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, open]);
}

export function PostMedia({ block, open = false, onOpenImage }: PostMediaProps): ReactElement {
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const count = block.type === 'images' ? block.urls.length : 1;
  /** To one picture: the scroll that centers it, held inside the scroll range (lib/hub-shots-page.ts:119-140). */
  const to = (target: number, smooth: boolean): void => {
    const t = track.current;
    const i = Math.min(count - 1, Math.max(0, target));
    const page = t?.children[i] as HTMLElement | undefined;
    if (!t || !page) return;
    const left = Math.max(0, Math.min(t.scrollWidth - t.clientWidth, page.offsetLeft - (t.clientWidth - page.offsetWidth) / 2));
    const still = !smooth || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    t.scrollTo({ left, behavior: still ? 'auto' : 'smooth' });
    setAt(i);
  };
  const step = (d: number, smooth: boolean): void => to(at + d, smooth);
  useSetKeys(track, open, step);
  // Every picture in view: the row is centered, with no dots and no chevrons (lib/hub-shots-page.ts:56-57, :61, :83).
  const [fit, setFit] = useState(false);
  useLayoutEffect(() => {
    const t = track.current;
    if (!t) return undefined;
    const measure = (): void => setFit(t.scrollWidth <= t.clientWidth + 1);
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    return () => ro.disconnect();
  }, [count]);
  if (block.type === 'image') {
    const alt = block.alt ?? block.caption ?? 'Picture';
    return (
      <GroupedList as="figure">
        <Picture
          url={block.url}
          alt={alt}
          onClick={onOpenImage ? (from) => onOpenImage(block.url, 0, from) : undefined}
          className={cn('media-shot edge-hairline', open ? 'max-h-shot-open' : 'aspect-16/10')}
        />
        {block.caption ? <figcaption className="px-row-inset py-row-padding-y type-footnote text-label-secondary">{block.caption}</figcaption> : null}
      </GroupedList>
    );
  }
  const n = block.urls.length;
  const pages = block.layout === 'pages';
  const ar = block.aspects?.[0] ?? 1.6;
  const style = { '--ar': ar } as CSSProperties;
  return (
    <div data-slot="post-media" role="group" aria-label={`${n} pictures`} style={style} className={cn('media-set mt-12', pages && 'is-pages', open && 'is-open', fit && 'is-fit')}>
      <div className="media-set-frame">
      <div
        ref={track}
        className="media-set-track no-scrollbar"
        onScroll={(e) => {
          const t = e.currentTarget;
          const w = t.scrollWidth / n;
          setAt(Math.min(n - 1, Math.max(0, Math.round(t.scrollLeft / w))));
        }}
      >
        {block.urls.map((url, i) => (
          <div key={url} className="media-set-page" style={{ '--a': block.aspects?.[i] ?? 1.6 } as CSSProperties}>
            <Picture url={url} alt={`Picture ${i + 1} of ${n}`} onClick={onOpenImage ? (from) => onOpenImage(url, i, from) : undefined} className="media-set-shot" />
          </div>
        ))}
      </div>
      {/* Chevrons on a laptop: shown while the pointer is over the set (lib/hub-shots-page.ts:72-83). */}
      <Pressable type="button" tabIndex={-1} aria-label="Previous picture" disabled={at <= 0} onClick={() => step(-1, true)} className="media-set-nav is-prev">
        <Glyph name="chevLeft" className="size-glyph-small" />
      </Pressable>
      <Pressable type="button" tabIndex={-1} aria-label="Next picture" disabled={at >= n - 1} onClick={() => step(1, true)} className="media-set-nav is-next">
        <Glyph name="chev" className="size-glyph-small" />
      </Pressable>
      </div>
      {/* A dot takes a click on a laptop and glides to its picture; under a finger the dots only show where the set
          is (lib/hub-shots-page.ts:69-73, :108, :224-228). */}
      <div className="media-set-dots">
        {block.urls.map((url, i) => (
          <Pressable key={url} tabIndex={-1} aria-label={`Go to ${i + 1} of ${n}`} onClick={() => to(i, true)} className={cn('media-set-dot', i === at && 'is-on')} />
        ))}
      </div>
    </div>
  );
}
