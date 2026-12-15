// The post menu: every action on a post in one glass pull-down anchored to the button that opened it, never a sheet
// and never over a dimmed page (lib/hub-tools-page.ts:266-330). Rows run in groups with a thin gap between them; a
// sub view (Snooze's times) swaps the rows in place under a back row, and can end in a time picker whose last row
// says the picked time back before it is set. It opens with the menu's scale for a tap and at once for a key.
// Escape, a tap outside it, a row, a scroll or a resize closes it (a scroll in its first 300 ms moves it with its
// button instead). ArrowUp and ArrowDown move between rows, and other keys are held while it is open, so they never
// act on the post behind it.
import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { Glyph, type GlyphName } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface MenuRow {
  id: string;
  label: string;
  glyph?: GlyphName;
  /** Quiet words at the row's end (a snooze time). */
  hint?: string;
  /** The row opens a sub view. */
  opens?: boolean;
  /** One choice of several, and this is the chosen one: a check at its end, read as checked (a group or sort pick). */
  checked?: boolean;
  onSelect: () => void;
}

export interface PostMenuProps {
  open: boolean;
  /** The button it hangs from. */
  anchor: HTMLElement | null;
  /** Rows in groups, a gap between groups. */
  groups: MenuRow[][];
  /** A sub view: its back row. */
  back?: { label: string; onBack: () => void };
  /** A time picker under the rows, and the row that sets it. */
  picker?: { value: string; min: string; label: string; onChange: (value: string) => void; setLabel: string; disabled: boolean; onSet: () => void };
  /** A key opened it: no motion, and the first row takes focus. */
  byKey?: boolean;
  onClose: () => void;
  label?: string;
}

const GAP = 8;

/** Under the button when it fits, else over it; never past the window's edges (placeMenu, :307-314). */
function placeMenu(m: HTMLElement, anchor: HTMLElement): void {
  const a = anchor.getBoundingClientRect();
  const w = m.offsetWidth;
  const h = m.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.round(Math.max(GAP, Math.min(vw - w - GAP, a.right - w)));
  const below = a.bottom + 6 + h <= vh - GAP || a.top - 6 - h < GAP;
  const top = Math.round(below ? Math.max(GAP, Math.min(a.bottom + 6, vh - h - GAP)) : a.top - 6 - h);
  m.style.setProperty('--menu-x', String(left));
  m.style.setProperty('--menu-y', String(top));
  m.style.setProperty('--menu-ox', String(Math.round(Math.max(0, Math.min(w, a.left + a.width / 2 - left)))));
  m.dataset.side = below ? 'below' : 'above';
}

export function PostMenu({ open, anchor, groups, back, picker, byKey = false, onClose, label = 'Post actions' }: PostMenuProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  // The view the menu shows: its main rows, or a sub view under its back row (Snooze's times).
  const view = back?.label ?? '';
  // When it opened: a scroll in the next 300 ms is the tail of one still gliding when the button was tapped.
  const openedAt = useRef(0);
  // Placed when it opens or its view changes, and while it follows its button: typing in the time field must not move
  // the focus back to the first row.
  useLayoutEffect(() => {
    const m = box.current;
    if (!open || !m || !anchor) return;
    openedAt.current = performance.now();
    placeMenu(m, anchor);
    if (byKey) m.querySelector<HTMLElement>('[role="menuitem"]:not([data-back]), [role="menuitemradio"]')?.focus({ preventScroll: true });
    // Placed once per opening and per view; the rows' own changes do not move it.
  }, [open, anchor, byKey, view]);
  // A scroll anywhere puts it away, except in its first 300 ms, when it follows its button; a resize puts it away
  // (menuScroll, lib/hub-tools-page.ts:541-552).
  useEffect(() => {
    if (!open || !anchor) return undefined;
    const onScroll = (): void => {
      const m = box.current;
      if (m && performance.now() - openedAt.current < 300 && anchor.isConnected) placeMenu(m, anchor);
      else onClose();
    };
    const onResize = (): void => onClose();
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
    };
  }, [open, anchor, onClose]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e: PointerEvent): void => {
      if (e.target instanceof Node && (box.current?.contains(e.target) || anchor?.contains(e.target))) return;
      onClose();
    };
    // Keys while it is open (lib/hub-tools-page.ts:561-569): Escape closes it (focus back on the button, unless a sub
    // view was showing); the time field keeps its own keys; ArrowDown and ArrowUp move between rows, round the end;
    // Tab, Enter and Space do their own work; every other key is held, so a one-key action (S, B, J) does not act on
    // the post behind the menu.
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
        if (!back) anchor?.focus({ preventScroll: true });
        return;
      }
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const rows = [...(box.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])];
        const i = rows.indexOf(document.activeElement as HTMLElement);
        const next = rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length] ?? rows[0];
        next?.focus({ preventScroll: true });
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ') e.stopImmediatePropagation();
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open, anchor, onClose, back]);
  return (
    <div ref={box} data-slot="post-menu" role="menu" aria-label={label} aria-hidden={!open} inert={!open} className={cn('post-menu', open ? 'is-open transition-menu-open' : 'transition-menu', byKey && 'is-key')}>
      {back ? (
        <Pressable type="button" role="menuitem" data-back="" onClick={back.onBack} className="post-menu-row post-menu-back type-body">
          <Glyph name="chevLeft" className="size-glyph-compact text-label-secondary" />
          <span>{back.label}</span>
        </Pressable>
      ) : null}
      {groups.map((rows, g) => (
        <div key={g} className={cn('post-menu-group', g > 0 && 'is-gapped')}>
          {rows.map((r) => (
            <Pressable key={r.id} type="button" role={r.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={r.checked} aria-haspopup={r.opens ? 'menu' : undefined} onClick={r.onSelect} className="post-menu-row type-body">
              <span className="min-w-0 truncate">{r.label}</span>
              {r.hint ? <span className="post-menu-hint type-subheadline tabular-nums">{r.hint}</span> : r.checked ? <Glyph name="check" className="size-glyph-row text-tint-text" /> : r.glyph ? <Glyph name={r.glyph} className="size-glyph-row" /> : null}
            </Pressable>
          ))}
        </div>
      ))}
      {picker ? (
        <>
          <div className="post-menu-pick">
            <input type="datetime-local" aria-label={picker.label} min={picker.min} value={picker.value} onChange={(e) => picker.onChange(e.currentTarget.value)} className="type-body" />
          </div>
          <Pressable type="button" role="menuitem" disabled={picker.disabled} onClick={picker.onSet} className="post-menu-set type-subheadline-emphasized">
            {picker.setLabel}
          </Pressable>
        </>
      ) : null}
    </div>
  );
}
