// On phones the search button expands into a field while TabBar collapses to one button, as in iOS Music,
// News and the App Store. From 900 px, show a persistent field below the rail with a “/” shortcut hint.
//
// The iOS keyboard leaves the layout viewport at full height. Track the visual viewport with --search-kb.
// Before focus, place the bar at the expected keyboard height to prevent Safari from panning. Use the last
// height from localStorage or 40% of the window. For 900 ms after focus, allow the bar to rise only.
// Save the new keyboard height once it settles.
import { useEffect, useRef, type KeyboardEvent, type ReactElement, type Ref } from 'react';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';
import { breakpoints } from '../tokens/values';
import { KeyCap } from './key-cap';

/** Reuse the last keyboard height between visits. */
const KB_KEY = 'hub:kb';
/** While the keyboard is on its way up after a focus, the sizes Safari reports are too small: the bar only rises. */
const KB_RISE_MS = 900;
const KB_MIN = 120;

const wide = (): boolean => window.innerWidth >= breakpoints.wide;
/** A phone: narrow and touch, so an on-screen keyboard will cover the bottom. */
const phone = (): boolean => !wide() && window.matchMedia('(pointer: coarse)').matches;
const root = (): HTMLElement => document.documentElement;
const setKb = (px: number): void => root().style.setProperty('--search-kb', `${px}px`);
const kbGuess = (): number => {
  let h = 0;
  try { h = Number(window.localStorage.getItem(KB_KEY)) || 0; } catch { /* storage off: guess */ }
  return h > KB_MIN && h < window.innerHeight ? h : Math.round(window.innerHeight * 0.4);
};

const kb = { focusAt: 0, now: 0, saved: 0 };

/**
 * Puts the cursor in the field. On a phone the bar first moves to where the keyboard's top will be, at once, so the
 * field is already above the keyboard when Safari decides whether to pan the page.
 */
export function focusSearchField(field: HTMLInputElement | null): void {
  if (!field) return;
  // A hidden field cannot take focus. Show it synchronously before focusing. The next render keeps the same class.
  field.closest('[data-slot="search-bar"]')?.classList.add('is-open');
  if (phone()) {
    kb.focusAt = performance.now();
    kb.now = kbGuess();
    root().classList.add('search-kb-now');
    setKb(kb.now);
    void field.offsetTop;
    requestAnimationFrame(() => root().classList.remove('search-kb-now'));
  }
  field.focus({ preventScroll: true });
  field.select();
}

/** How much of the layout viewport the keyboard covers, from the visual viewport (srFit). */
function fit(open: boolean, field: HTMLInputElement | null): void {
  const v = window.visualViewport;
  let h = v && open && v.scale < 1.01 ? Math.round(window.innerHeight - v.height - v.offsetTop) : 0;
  h = h > KB_MIN ? h : 0;
  if (open && kb.focusAt && performance.now() - kb.focusAt < KB_RISE_MS && document.activeElement === field) {
    if (h > kb.now) { kb.now = h; setKb(h); }
    return;
  }
  if (h && phone() && h !== kb.saved) {
    kb.saved = h;
    try { window.localStorage.setItem(KB_KEY, String(h)); } catch { /* storage off */ }
  }
  if (h !== kb.now) { kb.now = h; setKb(h); }
}

export interface SearchBarProps {
  /** The search is open: on a phone the button has widened into the field. */
  open: boolean;
  value: string;
  onChange: (value: string) => void;
  /** The round button was pressed (a phone); byKey when Enter or Space pressed it. */
  onOpen: (byKey: boolean) => void;
  onClear: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** The field, so the screen can put the cursor in it ("/", the palette). */
  fieldRef?: Ref<HTMLInputElement>;
  /** Inside a frame (the catalog) the bar sits in its parent instead of the window. */
  contained?: boolean;
  /** What the button and the field say to assistive tech: "Search the feed", or on Taste "Search boards". */
  label?: string;
}

export function SearchBar({ open, value, onChange, onOpen, onClear, onKeyDown, onFocus, onBlur, fieldRef, contained = false, label = 'Search the feed' }: SearchBarProps): ReactElement {
  const own = useRef<HTMLInputElement | null>(null);
  const setRef = (el: HTMLInputElement | null): void => {
    own.current = el;
    if (typeof fieldRef === 'function') fieldRef(el);
    else if (fieldRef) (fieldRef as { current: HTMLInputElement | null }).current = el;
  };
  // The bar rides the keyboard while the search is open; closed, it sits at the bottom again.
  useEffect(() => {
    if (contained) return undefined;
    const v = window.visualViewport;
    const on = (): void => fit(open, own.current);
    on();
    if (!open) { kb.focusAt = 0; return undefined; }
    v?.addEventListener('resize', on);
    v?.addEventListener('scroll', on);
    return () => {
      v?.removeEventListener('resize', on);
      v?.removeEventListener('scroll', on);
    };
  }, [open, contained]);
  // Every change reads the keyboard again, so a field focused with no on-screen keyboard settles.
  useEffect(() => {
    if (!contained && open && phone()) fit(open, own.current);
  });

  return (
    <div data-slot="search-bar" role="search" className={cn('search-bar glass', contained ? 'absolute' : 'fixed', open && 'is-open')}>
      <span className="search-bar-glyph">
        <Glyph name="search" />
      </span>
      <button
        type="button"
        className="search-bar-go"
        aria-label={label}
        tabIndex={open ? -1 : 0}
        onClick={(e) => {
          onOpen(e.detail === 0);
          focusSearchField(own.current);
        }}
      />
      <label className="search-bar-field">
        <input
          ref={setRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Search"
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onBlur={onBlur}
          className="type-body text-label-primary placeholder:text-label-secondary"
        />
        {value ? (
          <button
            type="button"
            className="search-bar-clear"
            aria-label="Clear search"
            onClick={() => {
              onClear();
              own.current?.focus({ preventScroll: true });
            }}
          >
            <i>
              <Glyph name="close" className="search-bar-clear-glyph" />
            </i>
          </button>
        ) : null}
        <span className="search-bar-hint" aria-hidden="true">
          <KeyCap variant="ring">/</KeyCap>
        </span>
      </label>
    </div>
  );
}
