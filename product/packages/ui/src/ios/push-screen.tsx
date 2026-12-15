// A screen pushed over the tab it came from: its bar on top, its own scroll, and a footer pinned to the bottom
// (lib/hub-page.ts:241-242 .detail, :248 .d-body, :257-260 .strip; laptop column :290-296).
// From 900 px it starts beside the tab rail and keeps the feed's 640 px column, so nothing moves sideways.
// On an iPhone the keyboard leaves the layout viewport full height and pans the visual one, so while the keyboard
// is up the screen follows the visual viewport: its top and height track what is on screen, the footer sits on the
// keyboard, and the scroll goes to the end once as it rises (lib/hub-page.ts:628-642). A new post starts at its top;
// `toEnd` scrolls to the newest reply.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type Ref } from 'react';
import { useTapTarget, type TapTarget } from '../primitives/tap-target';
import { cn } from '../lib/cn';

/** A keyboard is up when the visual viewport is this much shorter than the window, unzoomed (lib/hub-page.ts:634). */
const KEYBOARD = 120;

export interface PushScreenProps {
  open: boolean;
  /** A NavBar. */
  bar: ReactNode;
  children: ReactNode;
  /** Pinned under the scroll, such as the answer strip. */
  footer?: ReactNode;
  /** The id of the element that names the screen (usually its title). */
  labelledBy?: string;
  /** Inside a frame (the catalog) the screen fills its parent instead of the window. */
  contained?: boolean;
  /** What is shown: when it changes, the scroll starts again at the top. */
  scrollKey?: string;
  /** Bumped to scroll to the end (a reply was sent). */
  toEnd?: number;
  /** Slide in from the right. Open posts can instead grow from the row or appear immediately (motion/grow.ts). */
  slide?: boolean;
  /** For keyboard navigation, fade in over 160 ms and fade out on close. */
  fade?: boolean;
  /** Protect controls that can change during a press, including when the press starts in the body. */
  pressTarget?: (target: Element) => TapTarget | null;
  ref?: Ref<HTMLElement>;
}

export function PushScreen({ open, bar, children, footer, labelledBy, contained = false, scrollKey, toEnd = 0, slide = true, fade = false, pressTarget, ref }: PushScreenProps): ReactElement {
  const capture = useTapTarget(pressTarget);
  const body = useRef<HTMLDivElement>(null);
  const [kb, setKb] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!open || contained || !vv) {
      setKb(null);
      return undefined;
    }
    let was = false;
    const fit = (): void => {
      const up = vv.scale < 1.01 && window.innerHeight - vv.height > KEYBOARD;
      setKb(up ? { top: vv.offsetTop, height: vv.height } : null);
      if (up && !was && body.current) body.current.scrollTop = body.current.scrollHeight;
      was = up;
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
    };
  }, [open, contained]);
  // Each open first draws the closed state of how it opens, with no transition so it is there at once: off to the
  // right to slide, in place at opacity 0 to fade. The style is flushed, then the open state is drawn, so the move
  // has a start even when the last close went the other way (a key-opened profile fades out in place; Forward then
  // slides it in). Set before paint, so no frame shows the step between.
  const [shown, setShown] = useState(open);
  useLayoutEffect(() => {
    if (!open) { setShown(false); return; }
    if (shown) return;
    void document.body.getBoundingClientRect();
    setShown(true);
  }, [open]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [scrollKey]);
  useLayoutEffect(() => {
    if (toEnd && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [toEnd]);
  return (
    <section
      {...(pressTarget ? capture : {})}
      ref={ref}
      data-slot="push-screen"
      aria-labelledby={labelledBy}
      aria-hidden={!open}
      inert={!open}
      style={kb ? ({ '--vv-top': kb.top, '--vv-height': kb.height } as CSSProperties) : undefined}
      className={cn(
        'push-screen inset-0 z-(--z-pushed) flex flex-col bg-bg-primary',
        contained ? 'absolute' : 'fixed wide:left-rail-offset',
        !slide && 'is-static',
        !slide ? (open ? 'visible' : 'invisible')
          : fade ? (shown ? 'visible opacity-100 transition-push-fade-open' : open ? 'invisible opacity-0 transition-none' : 'invisible opacity-0 transition-push-fade')
            : shown ? 'visible translate-x-0 transition-push-open' : open ? 'invisible translate-x-full transition-none' : 'invisible translate-x-full transition-push',
        kb && 'is-kb',
      )}
    >
      {bar}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-24">
        <div className="wide:mx-auto wide:max-w-column">{children}</div>
      </div>
      {footer}
    </section>
  );
}
