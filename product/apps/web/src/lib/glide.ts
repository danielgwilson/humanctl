// For tap actions, setMark measures rows before the change and the feed animates them into their new
// positions afterward using @humanctl/ui/motion/glide.
import { useLayoutEffect } from 'react';
import { glideRows, measureRows, type RowBox } from '@humanctl/ui/motion/glide';

const ROWS = '[data-slot="feed-shell"] [data-slot="post-card"][data-variant="row"]';
const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(ROWS)];

let before: Map<string, RowBox> | null = null;

/** Before a tapped mark is drawn: where the rows are now. */
export function markGlide(): void {
  if (typeof document === 'undefined') return;
  before = measureRows(rows());
}

/** In the feed: after each draw, a measured change glides once. */
export function useGlide(): void {
  useLayoutEffect(() => {
    const b = before;
    if (!b) return;
    before = null;
    glideRows(rows(), b);
  });
}
