// Expand the selected answer across the row and collapse the remaining buttons. Pulse the selection
// while waiting. Once the server confirms, fade out the button, draw a check and fade in the answer
// summary. The transition takes about 700 ms.

import { motionTokens } from '../tokens/values';
import { clock } from './clock';

const bezier = (b: readonly number[]): string => `cubic-bezier(${b.join(',')})`;
const CURVE = bezier(motionTokens.easing.standard);
const EASE_OUT = bezier(motionTokens.easing.easeOut);
const EASE_IN_OUT = bezier(motionTokens.easing.easeInOut);
/** The tapped button takes the row, the others fold (lib/hub-settle-page.ts:86-96). */
const TAKE = 260;
const FILL = 160;
const FOLD_FADE = 150;
/** A slow answer: the held button breathes (lib/hub-settle-page.ts:102). */
const PULSE = 700;
const PULSE_DELAY = 600;
const PULSE_LOW = 0.55;
/** The landing starts no sooner than 220 ms in (lib/hub-settle-page.ts:108). */
const LAND_AT = 220;
/** The row down to the line; the button out; the check; the words (lib/hub-settle-page.ts:111-114). */
const LAND = 320;
const HELD_OUT_DELAY = 50;
const HELD_OUT = 200;
const CHECK_DELAY = 180;
const CHECK = 300;
const WORDS_DELAY = 230;
const WORDS = 250;

export interface Settle {
  /** The server holds the answer: the row comes down to the line. Resolves when the motion has played. */
  land: () => Promise<void>;
  release: () => void;
}

/**
 * zone: the answer's buttons (data-slot="button") and the settled line (data-slot="settled-answer") under them, as
 * laid out at rest; chosen: the index of the tapped button.
 */
export function settleStart(zone: HTMLElement, chosen: number): Settle {
  const btns = [...zone.querySelectorAll<HTMLElement>(':scope > [data-slot="button"]')];
  const line = zone.querySelector<HTMLElement>(':scope > [data-slot="settled-answer"]');
  const check = line?.querySelector<SVGPathElement>('svg path') ?? null;
  const words = line?.querySelector<HTMLElement>(':scope > span') ?? null;
  const A = zone.getBoundingClientRect();
  const R = btns.map((b) => b.getBoundingClientRect());
  const side = R.length > 1 && Math.abs((R[0]?.top ?? 0) - (R[1]?.top ?? 0)) < 2;
  const idx = Math.min(Math.max(0, chosen), btns.length - 1);
  const held = btns[idx];
  const c = clock();
  zone.style.height = `${A.height}px`;
  zone.classList.add('is-settling');
  btns.forEach((el, i) => {
    const r = R[i];
    if (!r) return;
    Object.assign(el.style, { left: `${r.left - A.left}px`, top: `${r.top - A.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  });
  check?.setAttribute('pathLength', '1');
  const root = getComputedStyle(document.documentElement);
  const tint = root.getPropertyValue('--color-tint-fill').trim();
  const ink = root.getPropertyValue('--color-tint-on').trim();
  btns.forEach((el, i) => {
    const r = R[i];
    if (!r) return;
    const x = r.left - A.left;
    if (i === idx) {
      c.add(el.animate([{ left: `${x}px`, top: `${r.top - A.top}px`, width: `${r.width}px` }, { left: '0px', top: '0px', width: `${A.width}px` }], { duration: TAKE, easing: CURVE, fill: 'both' }));
      c.add(el.animate([{}, { backgroundColor: tint, color: ink }], { duration: FILL, easing: EASE_OUT, fill: 'both' }));
    } else {
      if (side) c.add(el.animate([{ left: `${x}px`, width: `${r.width}px` }, { left: `${i < idx ? 0 : A.width}px`, width: '0px' }], { duration: TAKE, easing: CURVE, fill: 'both' }));
      c.add(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FOLD_FADE, easing: EASE_OUT, fill: 'both' }));
    }
  });
  const heldH = R[idx]?.height ?? A.height;
  // A stack comes down to the one held button while the answer is on its way.
  if (!side && R.length > 1) c.add(zone.animate([{ height: `${A.height}px` }, { height: `${heldH}px` }], { duration: TAKE, easing: CURVE, fill: 'both' }));
  const from = !side && R.length > 1 ? heldH : A.height;
  void c.run();
  let pulse: Animation | null = held ? held.animate([{ opacity: 1 }, { opacity: PULSE_LOW }], { duration: PULSE, delay: PULSE_DELAY, iterations: Infinity, direction: 'alternate', easing: EASE_IN_OUT }) : null;
  const margin = parseFloat(getComputedStyle(zone).marginTop) || 0;
  const lineMargin = line ? parseFloat(getComputedStyle(line).marginTop) || 0 : 0;
  return {
    land: () => {
      pulse?.cancel();
      pulse = null;
      const d = Math.max(LAND_AT, c.time());
      const lineH = line?.offsetHeight || 20;
      if (held) {
        held.style.height = '100%';
        c.add(held.animate([{ opacity: 1 }, { opacity: 0 }], { delay: d + HELD_OUT_DELAY, duration: HELD_OUT, easing: EASE_OUT, fill: 'both' }));
      }
      c.add(zone.animate([{ height: `${from}px`, marginTop: `${margin}px` }, { height: `${lineH}px`, marginTop: `${lineMargin}px` }], { delay: d, duration: LAND, easing: CURVE, fill: 'both' }));
      if (check) c.add(check.animate([{ strokeDashoffset: 1, opacity: 1 }, { strokeDashoffset: 0, opacity: 1 }], { delay: d + CHECK_DELAY, duration: CHECK, easing: EASE_OUT, fill: 'both' }));
      if (words) c.add(words.animate([{ opacity: 0 }, { opacity: 1 }], { delay: d + WORDS_DELAY, duration: WORDS, easing: EASE_OUT, fill: 'both' }));
      return c.run();
    },
    release: () => {
      pulse?.cancel();
      c.cancel();
    },
  };
}
