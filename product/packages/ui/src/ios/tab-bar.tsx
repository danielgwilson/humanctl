// The tabs: a floating glass bar at the bottom of a phone, a glass rail at the top left from 900 px
// (lib/hub-page.ts:232-238, :286-289). One platter slides to the selected tab (lib/hub-motion-page.ts:39-42).
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import type { CSSProperties, ReactElement } from 'react';
import { TabGlyph, type TabGlyphName } from '../icons/tab-glyph';
import { cn } from '../lib/cn';
import { CountBadge } from './count-badge';

export interface TabBarItem {
  id: string;
  label: string;
  glyph: TabGlyphName;
  /** A red count on the tab, such as cards waiting on the Taste tab. */
  badge?: { count: number; label: string };
}

export interface TabBarProps {
  tabs: TabBarItem[];
  current: string;
  onSelect: (id: string) => void;
  /** Inside a frame (the catalog) the bar sits in its parent instead of the window. */
  contained?: boolean;
  /**
   * Search is open (lib/hub-search-page.ts:107-118): below 900 px the bar draws back to one round button holding the
   * selected tab, left of the widened search field; a tap on it ends the search (the screen's onSelect decides).
   */
  collapsed?: boolean;
  /** On a board, the rail's row after a hairline: All cards, or Swipe cards in the grid (lib/hub-taste-host.ts:286-289).
   *  From 900 px only; never the current tab. */
  extra?: TabBarItem;
  /** The board grid below 900 px: the extra row is a third tab in the bottom bar, today's .hc-rail there
   *  (lib/hub-taste-host.ts:89-94). */
  extraOnPhone?: boolean;
}

export function TabBar({ tabs, current, onSelect, contained = false, collapsed = false, extra, extraOnPhone = false }: TabBarProps): ReactElement {
  const at = Math.max(0, tabs.findIndex((t) => t.id === current));
  const third = Boolean(extra && extraOnPhone);
  const style = { '--tabs': tabs.length + (third ? 1 : 0), '--at': at } as CSSProperties;
  return (
    <nav
      data-slot="tab-bar"
      aria-label="Tabs"
      style={style}
      className={cn(
        'tab-bar glass z-(--z-tab-bar) grid gap-2 rounded-capsule p-4',
        collapsed && 'is-collapsed',
        third && 'has-extra-tab',
        contained ? 'absolute' : 'fixed',
        'left-1/2 h-tab-bar-height w-tab-bar-width -translate-x-1/2',
        'wide:left-16 wide:h-auto wide:w-rail-width wide:translate-x-0 wide:rounded-rail wide:p-6',
      )}
    >
      <span className="tab-platter" aria-hidden="true" />
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <ButtonPrimitive
            key={t.id}
            type="button"
            aria-current={on ? 'page' : undefined}
            onClick={() => onSelect(t.id)}
            className={cn(
              'relative flex flex-col items-center justify-center gap-px rounded-capsule type-tab-label transition-hover',
              on ? 'font-semibold text-tint-text' : 'text-label-secondary pointer-hover:bg-fill-default pointer-hover:text-label-primary',
              'wide:h-tap-target wide:flex-row wide:justify-start wide:gap-10 wide:rounded-panel wide:px-12 wide:type-subheadline-medium',
              on && 'wide:font-semibold',
            )}
          >
            <TabGlyph name={t.glyph} selected={on} className="size-glyph-tab wide:size-glyph" />
            <span>{t.label}</span>
            {t.badge && t.badge.count > 0 ? (
              <span className="tab-badge absolute top-2 wide:static wide:ml-auto">
                <CountBadge count={t.badge.count} label={t.badge.label} />
              </span>
            ) : null}
          </ButtonPrimitive>
        );
      })}
      {extra ? (
        <>
          <span className="tab-sep" aria-hidden="true" />
          <ButtonPrimitive
            type="button"
            onClick={() => onSelect(extra.id)}
            className={cn(
              'relative items-center text-label-secondary transition-hover pointer-hover:bg-fill-default pointer-hover:text-label-primary',
              'wide:flex wide:h-tap-target wide:flex-row wide:justify-start wide:gap-10 wide:rounded-panel wide:px-12 wide:type-subheadline-medium',
              third ? 'flex flex-col justify-center gap-px rounded-capsule type-tab-label' : 'hidden',
            )}
          >
            <TabGlyph name={extra.glyph} selected={false} className="size-glyph-tab wide:size-glyph" />
            <span>{extra.label}</span>
          </ButtonPrimitive>
        </>
      ) : null}
    </nav>
  );
}
