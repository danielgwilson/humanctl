// Below 1000 px, show a bottom sheet with a grip and a round close button. Base UI’s Drawer manages
// focus, Escape and swipe-to-dismiss (shadcn base-nova `drawer`, shadcn 4.13.0). From 1000 px, show
// a panel beside the content like a Mac inspector.
import { Drawer } from '@base-ui/react/drawer';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { breakpoints } from '../tokens/values';
import { IconButton } from '../primitives/icon-button';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sheet's accessible name. */
  title: string;
  /** A drawer can show media the panel's adjacent card already draws. Use the resolved presentation. */
  children: ReactNode | ((mode: 'sheet' | 'panel') => ReactNode);
  /** Pinned under the scroll: a note field, answer buttons. */
  footer?: ReactNode;
  closeLabel?: string;
  /** auto: a sheet below 1000 px, a panel from 1000 px. */
  presentation?: 'auto' | 'sheet' | 'panel';
}

function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const sync = (): void => setOn(m.matches);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, [query]);
  return on;
}

/** The software keyboard's height, from the visual viewport: how far its bottom edge sits above the layout viewport's
 *  bottom. It does not wait on focus: tapping Send moves focus off the field, and a layout that dropped back then would
 *  move Send out from under the finger before the tap ends. A pinch zoom also shrinks the visual viewport, so a scaled
 *  one is not a keyboard. */
function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) { setInset(0); return; }
    const measure = (): void => {
      const next = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
      // A few pixels is browser chrome, not a keyboard.
      setInset(next > 80 && Math.abs(vv.scale - 1) < 0.01 ? next : 0);
    };
    measure();
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    };
  }, [active]);
  return inset;
}

/** Ignore backdrop clicks immediately after opening because the opening tap can also land on the backdrop. */
const BACKDROP_GRACE_MS = 450;

export function Sheet({ open, onOpenChange, title, children, footer, closeLabel = 'Close', presentation = 'auto' }: SheetProps): ReactElement | null {
  const wide = useMinWidth(breakpoints.panel);
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  const popup = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardInset(open);
  // When the keyboard rises, falls or the view pans, the field being typed in (with the buttons beside it, if it
  // sits in a [data-keep-visible] box) stays in the scroll's visible part. This is the one place that follows the keyboard.
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (!keyboard || !(at instanceof HTMLElement) || !popup.current?.contains(at)) return;
    (at.closest('[data-keep-visible]') ?? at).scrollIntoView({ block: 'nearest' });
  }, [keyboard]);
  const panel = presentation === 'panel' || (presentation === 'auto' && wide);
  if (panel && !open) return null;
  const content = typeof children === 'function' ? children(panel ? 'panel' : 'sheet') : children;
  if (panel) {
    return (
      <aside data-slot="sheet" data-presentation="panel" aria-label={title} className="sheet-panel z-(--z-board) flex flex-col">
        <div className="absolute top-8 right-8 z-(--z-above)">
          <IconButton variant="close" glyph="close" label={closeLabel} onClick={() => onOpenChange(false)} />
        </div>
        <div className="sheet-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-gutter pt-panel-top pb-16">{content}</div>
        {footer ? <div className="flex-none">{footer}</div> : null}
      </aside>
    );
  }
  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next: boolean, details: Drawer.Root.ChangeEventDetails) => {
        if (!next && details.reason === 'outside-press' && performance.now() - openedAt.current < BACKDROP_GRACE_MS) return;
        onOpenChange(next);
      }}
      swipeDirection="down"
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="sheet-backdrop fixed inset-0 z-(--z-board)" />
        <Drawer.Viewport className="fixed inset-0 z-(--z-board)">
          <Drawer.Popup
            ref={popup}
            data-slot="sheet"
            data-presentation="sheet"
            {...(keyboard ? { 'data-keyboard': '' } : {})}
            style={{ '--sheet-keyboard-inset': `${keyboard}px` } as CSSProperties}
            className="sheet-popup flex flex-col bg-bg-sheet outline-0"
          >
            <div className="sheet-grip h-sheet-grip flex-none" aria-hidden="true" />
            <div className="absolute top-6 right-6 z-(--z-above)">
              <IconButton variant="close" glyph="close" label={closeLabel} onClick={() => onOpenChange(false)} />
            </div>
            <Drawer.Title className="sr-only">{title}</Drawer.Title>
            <Drawer.Content className="sheet-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-gutter pb-16">{content}</Drawer.Content>
            {footer ? <div className={keyboard ? 'flex-none' : 'flex-none pb-safe-bottom'}>{footer}</div> : null}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
