// A key, as the page names one: a filled cap in the palette, the key sheet and Settings (kbd.tl-k,
// lib/hub-palette-page.ts:57), or a ringed one inside the laptop's search field (.tl-kbd, lib/hub-search-page.ts:73).
import type { ReactElement } from 'react';
import { cn } from '../lib/cn';

export interface KeyCapProps {
  /** What the key says: "K", "⌘", "esc", "1 to 9". */
  children: string;
  /** fill: a gray cap (default). ring: a hairline ring, the search field's "/" hint. */
  variant?: 'fill' | 'ring';
}

export function KeyCap({ children, variant = 'fill' }: KeyCapProps): ReactElement {
  return (
    <kbd
      data-slot="key-cap"
      className={cn(
        'inline-grid place-items-center rounded-small px-6 tabular-nums',
        variant === 'fill' ? 'key-cap-fill bg-fill-default type-footnote-emphasized text-label-secondary' : 'key-cap-ring type-footnote text-label-secondary',
      )}
    >
      {children}
    </kbd>
  );
}
