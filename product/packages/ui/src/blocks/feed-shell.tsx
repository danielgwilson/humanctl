// The feed shows a large title and date, optional filter, post list and tab bar. The inline title takes
// over as the large title scrolls off screen. From 900 px, center the 640 px column beside a 232 px rail.
// Show more reveals the next batch of posts. An observer starts loading within 1,200 px of the viewport
// and requests one more batch per frame while the button remains in range.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode, type TouchEvent } from 'react';
import { Pressable } from '../primitives/pressable';
import { PullMark } from '../ios/pull-mark';
import { useTapTarget, type TapTarget } from '../primitives/tap-target';
import { cn } from '../lib/cn';
import { usePull } from './feed-pull';

/** The large title's scale on a pull past the top is 1 + pull / TITLE_GROW (lib/hub-page.ts:970). */
const TITLE_GROW = 520;
/** How far below the screen the list's end starts drawing more (lib/hub-list-page.ts:96). */
const MORE_REACH = 1200;

/** A Feed digit is safe to use only while the matching choice is visible.
 * Focus can stay on a post the reader has scrolled past. Reveal a clipped
 * choice on a visible post for a fresh press. Don't pull a stale post back. */
export function feedChoiceReady(row: HTMLElement, target: EventTarget | null, number: number): boolean {
  const shell = row.closest('[data-slot="feed-shell"]');
  if (!shell || document.querySelector('[data-slot="key-sheet"][aria-hidden="false"]')) return false;
  const choices = row.querySelectorAll<HTMLButtonElement>(`[data-slot="answer-buttons"] button[aria-keyshortcuts="${number}"]`);
  const button = choices[0];
  if (choices.length !== 1 || !button || button.disabled || (target !== row && target !== button)) return false;
  return visibleChoice(shell, button, row);
}

function visibleChoice(shell: Element, button: HTMLButtonElement, revealIn?: HTMLElement): boolean {
  // The fixed title and the fade can cover text while letting pointers through.
  const top = shell.querySelector('.feed-inline-title')?.getBoundingClientRect().bottom ?? 0;
  const bottom = window.innerHeight - (shell.querySelector('.feed-fade')?.getBoundingClientRect().height ?? 0);
  const r = button.getBoundingClientRect();
  if (revealIn && (r.top < top || r.bottom > bottom)) {
    const post = revealIn.getBoundingClientRect();
    if (post.bottom > top && post.top < bottom) {
      button.scrollIntoView({ block: 'center' });
      button.focus({ preventScroll: true });
    }
    return false;
  }
  // At high zoom a focused button can be taller than the available space.
  const y = r.top + r.height / 2;
  return y >= top && y < bottom && button.contains(document.elementFromPoint(r.left + r.width / 2, y));
}

// Enter activates on keydown, Space on release. Scrolling can take a focused
// answer away during a Space press or bring it back while Enter repeats.
function guardAnswerKey(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const button = e.target;
  if (!(button instanceof HTMLButtonElement) || !button.matches('[data-slot="post-card"][data-variant="row"] [data-slot="answer-buttons"] button')) return;
  if (e.repeat || !visibleChoice(e.currentTarget, button)) e.preventDefault();
}

export interface FeedShellProps {
  /** A LargeTitle. */
  header: ReactNode;
  /** The title the inline bar shows once the large title has scrolled under it. */
  inlineTitle: string;
  /** A SegmentedControl shown while the feed is narrowed, for instance. */
  filter?: ReactNode;
  /** The Filter button at the right end of the row. */
  filterEnd?: ReactNode;
  /** The posts, an EmptyState, or a loading line. */
  children: ReactNode;
  /** An open post covers this list. Leave the desktop navigation available. */
  covered?: boolean;
  /** A TabBar. */
  tabBar: ReactNode;
  /** Inside a frame (the catalog) the shell scrolls in its parent and its bars sit in it. */
  contained?: boolean;
  /** The id of the large title, which names the region. */
  labelledBy?: string;
  /** Posts left undrawn: the button's words ("Show 40 more of 152") and what draws them. */
  more?: { label: string; onMore: () => void };
  /** Bumped when a tap narrows or widens the feed: the list settles in (lib/hub-identity-page.ts:67-68). */
  settle?: number;
  /** A pull past the top reloads (blocks/feed-pull.ts); the mark pulses until this settles. Off when unset. */
  onRefresh?: () => Promise<void>;
}

function ListEnd({ label, onMore, contained }: { label: string; onMore: () => void; contained: boolean }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const press = useRef(onMore);
  press.current = onMore;
  useEffect(() => {
    const el = box.current;
    if (!el || contained || typeof IntersectionObserver !== 'function') return undefined;
    const io = new IntersectionObserver((recs) => {
      if (recs.some((r) => r.isIntersecting)) press.current();
    }, { rootMargin: `0px 0px ${MORE_REACH}px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [contained]);
  // A batch of short rows can leave the end in reach after it draws: one more batch per frame until it is not.
  useEffect(() => {
    if (contained) return undefined;
    const raf = requestAnimationFrame(() => {
      const el = box.current;
      if (el && el.getBoundingClientRect().top < window.innerHeight + MORE_REACH) press.current();
    });
    return () => cancelAnimationFrame(raf);
  }, [label, contained]);
  return (
    <div ref={box} data-slot="feed-more" className="grid place-items-center px-16 pt-8">
      <Pressable
        type="button"
        onClick={onMore}
        className="min-h-tap-target rounded-capsule bg-fill-default px-list-more-x type-subheadline-emphasized text-tint-text transition-press active:opacity-(--number-press-opacity)"
      >
        {label}
      </Pressable>
    </div>
  );
}

// A post can move under another tap or replace its own controls. Match a
// child icon or label to its real control, otherwise to the row that opens.
function postTarget(target: Element): TapTarget | null {
  const row = target.closest('[data-slot="post-card"][data-variant="row"]');
  if (!row) return null;
  const control = target.closest('button, a[href], [role="button"], textarea, input') ?? row;
  // A reaction's label also counts other people. Only our own toggle state matters.
  const meaning = control.getAttribute('aria-pressed') ?? control.getAttribute('href') ?? control.getAttribute('aria-label') ?? '';
  return { control, meaning };
}

// A late run or profile can move a row during a press. The run button
// is also keyed by the Board and ordered cards, even on equal titles.
function tasteTarget(target: Element): TapTarget | null {
  const control = target.closest('.board-list-row, .board-tile, [data-slot="taste-row"] button');
  // Filtering a group down to one Board can turn the same row into a link.
  return control ? { control, meaning: control.hasAttribute('aria-expanded') ? 'group' : 'open' } : null;
}

const SEARCH_BARS = '.search-bar.is-open .search-bar-clear, [data-slot="search-bar"].is-open, [data-slot="tab-bar"].is-collapsed';
type Press = { id: number; x: number; y: number; bounds: DOMRect | undefined };

// A resize or incoming post can move Search under or away from a finger. The browser directs
// touchend to the original control but can send its click to the one now underneath.
function cancelMovedSearchTap(e: TouchEvent<HTMLDivElement>, start: Press | null): void {
  if (!start || !e.cancelable || e.touches.length || e.changedTouches.length !== 1) return;
  if (e.changedTouches[0]?.identifier !== start.id || !(e.target instanceof Element)) return;
  // A slight slip can put the finger on another button while the browser still clicks the start.
  const atRelease = document.elementFromPoint(start.x, start.y);
  const bar = e.target.closest(SEARCH_BARS);
  if (bar === (atRelease?.closest(SEARCH_BARS) ?? null)) return;
  // A browser can choose a button slightly outside its box. Honor it if the bar stayed put.
  if (bar && start.bounds) {
    const { left, top, right, bottom } = bar.getBoundingClientRect();
    const b = start.bounds;
    if (left === b.left && top === b.top && right === b.right && bottom === b.bottom) return;
  }
  e.preventDefault();
}

export function FeedShell({ covered, header, inlineTitle, filter, filterEnd, children, tabBar, contained = false, labelledBy, more, settle = 0, onRefresh }: FeedShellProps): ReactElement {
  const [t, setT] = useState(0);
  const shell = useRef<HTMLDivElement>(null);
  const tap = useTapTarget((target) => postTarget(target) ?? tasteTarget(target));
  const press = useRef<Press | null>(null);
  const rememberPress = (e: TouchEvent<HTMLDivElement>): void => {
    const finger = e.touches[0];
    press.current = e.touches.length === 1 && finger && e.target instanceof Element ? {
      id: finger.identifier, x: finger.clientX, y: finger.clientY, bounds: e.target.closest(SEARCH_BARS)?.getBoundingClientRect(),
    } : null;
  };
  const finishPress = (e: TouchEvent<HTMLDivElement>): void => {
    const start = press.current;
    press.current = null;
    if (e.type === 'touchend') cancelMovedSearchTap(e, start);
  };
  const main = useRef<HTMLElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const refreshing = usePull(shell, main, mark, contained ? undefined : onRefresh);
  useEffect(() => {
    if (contained) return undefined;
    const onScroll = (): void => {
      const y = window.scrollY;
      setT(Math.max(0, Math.min(1, (y - 44) / 16)));
      // iOS reports negative scrollY during overscroll. Grow the large title from its bottom left corner.
      main.current?.style.setProperty('--title-grow', String(y < 0 ? 1 - y / TITLE_GROW : 1));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [contained]);
  return (
    <div
      ref={shell} data-slot="feed-shell" className={cn('feed-shell', contained && 'is-contained')}
      {...(contained ? {} : tap)}
      onKeyDown={guardAnswerKey}
      onKeyUp={guardAnswerKey}
      onTouchStartCapture={contained ? undefined : rememberPress}
      onTouchEnd={contained ? undefined : finishPress}
      onTouchCancel={contained ? undefined : finishPress}
    >
      {onRefresh && !contained ? <PullMark ref={mark} /> : null}
      {onRefresh && !contained ? <span role="status" className="sr-only">{refreshing ? 'Refreshing' : ''}</span> : null}
      <header aria-hidden="true" className="feed-inline-title hairline-b" style={{ '--t': t } as CSSProperties}>
        <div className="flex h-nav-bar items-center justify-center type-headline wide:pl-rail-offset">
          <span className="feed-inline-title-text wide:max-w-column">{inlineTitle}</span>
        </div>
      </header>
      <main ref={main} inert={covered} aria-hidden={covered || undefined} aria-labelledby={labelledBy} className="feed-main">
        <div className="feed-column">
          {header}
          {filter ? <div className="mx-gutter mt-4 mb-8 flex items-center gap-8"><div className="min-w-0 flex-1">{filter}</div>{filterEnd}</div> : null}
          <div key={settle} className={settle ? 'animate-settle' : undefined}>
            {children}
          </div>
          {more ? <ListEnd label={more.label} onMore={more.onMore} contained={contained} /> : null}
        </div>
      </main>
      <div className="feed-fade" aria-hidden="true" />
      {tabBar}
    </div>
  );
}
