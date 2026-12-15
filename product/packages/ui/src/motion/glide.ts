// Measure rows before a tap changes the list, then animate from those positions after rendering.
// Moving rows glide for 420 ms. Folding or unfolding a snoozed row takes 360 ms. Apply keyboard actions,
// reloads and server updates immediately. Skip animations with Reduce Motion.

import { motionTokens } from '../tokens/values';
import { reducedMotion } from './input';

const bezier = (b: readonly number[]): string => `cubic-bezier(${b.join(',')})`;
/** .post.tl-flip: transform over 420 ms on the page's curve (lib/hub-tools-page.ts:97). */
const MOVE_MS = 420;
/** .post.tl-anim: height over 360 ms on the page's curve (lib/hub-tools-page.ts:96). */
const FOLD_MS = 360;

export interface RowBox {
  top: number;
  height: number;
  folded: boolean;
}

/** Where each row is, by its data-id, and whether it is a folded snoozed line. */
export function measureRows(rows: Iterable<HTMLElement>): Map<string, RowBox> {
  const out = new Map<string, RowBox>();
  for (const n of rows) {
    const id = n.getAttribute('data-id');
    if (!id) continue;
    const r = n.getBoundingClientRect();
    out.set(id, { top: r.top, height: r.height, folded: n.hasAttribute('data-snoozed') });
  }
  return out;
}

/** After the change is drawn: the rows that moved glide from where they were; a row that folded or unfolded glides its height. */
export function glideRows(rows: Iterable<HTMLElement>, before: Map<string, RowBox>): void {
  if (reducedMotion()) return;
  const easing = bezier(motionTokens.easing.standard);
  for (const n of rows) {
    const id = n.getAttribute('data-id');
    const b = id ? before.get(id) : undefined;
    if (!b) continue;
    const r = n.getBoundingClientRect();
    const folded = n.hasAttribute('data-snoozed');
    if (folded !== b.folded && Math.abs(r.height - b.height) >= 1) {
      // Animate height changes caused by tapping a row to fold it.
      n.style.overflow = 'hidden';
      const a = n.animate([{ height: `${b.height}px` }, { height: `${r.height}px` }], { duration: FOLD_MS, easing });
      const done = (): void => { n.style.overflow = ''; };
      a.finished.then(done, done);
    }
    const dy = b.top - r.top;
    if (Math.abs(dy) >= 1) n.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing });
  }
}
