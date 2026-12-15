// Show six reactions above the button in a Messages-style capsule. Tap a reaction to add or remove it.
// Escape, a tap elsewhere or a scroll dismisses the capsule.
import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export const TAPBACK = ['❤️', '👍', '👎', '😂', '‼️', '❓'] as const;

export interface TapbackProps {
  open: boolean;
  anchor: HTMLElement | null;
  /** Show reactions already selected by the user as pressed. */
  mine: readonly string[];
  onPick: (emoji: string) => void;
  onClose: () => void;
}

export function Tapback({ open, anchor, mine, onPick, onClose }: TapbackProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  // Over the button, its right edge on the button's, inside the window; under it when there is no room above.
  useLayoutEffect(() => {
    const b = box.current;
    if (!open || !b || !anchor) return;
    const a = anchor.getBoundingClientRect();
    const w = b.offsetWidth;
    const h = b.offsetHeight;
    b.style.setProperty('--tap-x', String(Math.max(8, Math.min(window.innerWidth - w - 8, a.right - w))));
    b.style.setProperty('--tap-y', String(a.top - h - 6 < 8 ? a.bottom + 6 : a.top - h - 6));
    b.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [open, anchor]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e: PointerEvent): void => {
      if (e.target instanceof Node && (box.current?.contains(e.target) || anchor?.contains(e.target))) return;
      onClose();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', onClose, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', onClose);
    };
  }, [open, anchor, onClose]);
  return (
    <div ref={box} data-slot="tapback" role="menu" aria-label="React" hidden={!open} className={cn('tapback', open && 'animate-pop')}>
      {TAPBACK.map((e) => {
        const on = mine.includes(e);
        return (
          <Pressable key={e} type="button" role="menuitemcheckbox" aria-checked={on} aria-pressed={on} onClick={() => onPick(e)} className="tapback-pick">
            {e}
          </Pressable>
        );
      })}
    </div>
  );
}
