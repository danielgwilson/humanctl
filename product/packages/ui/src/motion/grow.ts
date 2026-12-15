// A tap or click grows a post from its feed row over 380 ms. Expand the clip to the screen edges,
// move shared elements into place, fade in details and dim the feed. Back reverses the transition.
// Keyboard input, links and history open the post in place (motion/input.ts).
//
// Match .post-tile and the children marked data-grow or data-slot by name and order. A shared
// requestAnimationFrame loop keeps the edges, background and moving elements in sync and stops
// when the transition ends.

import { motionTokens } from '../tokens/values';
import { clock } from './clock';

const GROW_MS = motionTokens.duration.grow;
const bezier = (b: readonly number[]): string => `cubic-bezier(${b.join(',')})`;
const CURVE = bezier(motionTokens.easing.standard);
const EASE_OUT = bezier(motionTokens.easing.easeOut);
/** The card's ground fades in over the row at the start, and out as it lands (lib/hub-motion-page.ts:226). */
const GROUND_IN = 80;
const GROUND_OUT = 150;
/** Beside the rail there is no card edge: the ground fades (lib/hub-motion-page.ts:218). */
const WIDE_IN = 120;
const WIDE_OUT = 200;
/** What only the open post has: in over 240 ms after 110, out over 120 (lib/hub-motion-page.ts:241). */
const LOOSE_IN = 240;
const LOOSE_DELAY = 110;
const LOOSE_OUT = 120;
/** The open post scrolled away from its top fades as a whole while its card shrinks (lib/hub-motion-page.ts:229). */
const WHOLE_OUT = 200;
/** Reduce Motion, or a row with nothing to grow from: a fade in (lib/hub-motion-page.ts:279) or out (:310). */
export const FADE_IN_MS = 200;
export const FADE_OUT_MS = 160;
/** The row's corner as the card leaves it (lib/hub-motion-page.ts:223). */
const ROW_RADIUS = 16;

/** A row can be grown from, or shrunk into, when some of it is on screen and it is not folded (a snoozed line). */
export function growRow(row: Element | null): HTMLElement | null {
  if (!(row instanceof HTMLElement) || row.hasAttribute('data-snoozed') || row.querySelector('[data-snoozed]')) return null;
  const r = row.getBoundingClientRect();
  return r.height && r.bottom > 0 && r.top < window.innerHeight ? row : null;
}

/** The card's ground: a plain sheet with today's shadow under the growing clip (.zb, lib/hub-motion-page.ts:51-53). */
function ground(): HTMLElement {
  let g = document.querySelector<HTMLElement>('body > .grow-ground');
  if (!g) {
    g = document.createElement('div');
    g.className = 'grow-ground';
    g.setAttribute('aria-hidden', 'true');
    document.body.appendChild(g);
  }
  return g;
}

type Box = { top: number; left: number; right: number; bottom: number };

/** The parts a row and the open post share, paired by what they are (growPairs, lib/hub-motion-page.ts:184-196). */
function pairs(row: Element, card: Element): { pairs: Array<[HTMLElement, HTMLElement]>; loose: HTMLElement[] } {
  const out: Array<[HTMLElement, HTMLElement]> = [];
  const tileA = row.querySelector<HTMLElement>(':scope > .post-tile');
  const tileB = card.querySelector<HTMLElement>(':scope > .post-tile');
  if (tileA && tileB) out.push([tileA, tileB]);
  const name = (el: Element): string => el.getAttribute('data-grow') ?? el.getAttribute('data-slot') ?? '';
  const parts = (el: Element): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(':scope > div > [data-grow], :scope > div > [data-slot]')].filter((x) => name(x) !== 'reactions');
  const theirs = parts(card);
  const used = new Set<HTMLElement>();
  for (const a of parts(row)) {
    const b = theirs.find((x) => !used.has(x) && name(x) === name(a));
    if (b) {
      used.add(b);
      out.push([a, b]);
    }
  }
  // What only the open post has: blocks the row leaves out, the settled answer, Details, the thread.
  const loose = [...card.querySelectorAll<HTMLElement>(':scope > div > *')].filter((x) => !used.has(x) && !out.some(([, b]) => b.contains(x)));
  return { pairs: out, loose };
}

export interface GrowRun {
  /** Resolves when the motion has played (or was cut short). */
  done: Promise<void>;
  /** Lets go of every frame the motion holds: call it once the screen has opened, or has closed. */
  release: () => void;
}

/**
 * Plays the grow (opening) or the shrink (closing) between a feed row and the pushed screen that holds the open
 * post. parts: false when the open post is scrolled, so its shared parts are off screen; it fades as a whole.
 * feed and tabs fade back behind it.
 */
export function growPost({ row, screen, opening, parts = true, feed, tabs }: { row: HTMLElement; screen: HTMLElement; opening: boolean; parts?: boolean; feed?: HTMLElement | null; tabs?: HTMLElement | null }): GrowRun {
  const c = clock();
  const g = ground();
  const D = screen.getBoundingClientRect();
  const R = row.getBoundingClientRect();
  const W = window.innerWidth;
  const H = window.innerHeight;
  const wide = D.left > 1;
  g.classList.toggle('is-flat', wide);
  g.classList.add('is-on');
  screen.classList.add('is-growing');
  const go = (el: HTMLElement, from: Keyframe, to: Keyframe): void => {
    c.add(el.animate(opening ? [from, to] : [to, from], { duration: GROW_MS, easing: CURVE, fill: 'both' }));
  };
  const fade = (el: HTMLElement, inMs: number, inDelay: number, outMs: number): void => {
    c.add(el.animate(opening ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: opening ? inMs : outMs, delay: opening ? inDelay : 0, easing: EASE_OUT, fill: 'both' }));
  };
  const inset = (b: Box, rad: number): string => `inset(${b.top - D.top}px ${D.right - b.right}px ${D.bottom - b.bottom}px ${b.left - D.left}px round ${rad}px)`;
  const box = (b: Box, rad: number): Keyframe => ({ top: `${b.top}px`, left: `${b.left}px`, right: `${W - b.right}px`, bottom: `${H - b.bottom}px`, borderRadius: `${rad}px` });
  // The row's box, kept inside the screen the post opens into.
  const r: Box = { top: Math.max(D.top, R.top), left: Math.max(D.left, R.left), right: Math.min(D.right, R.right), bottom: Math.min(D.bottom, R.bottom) };
  if (wide) {
    Object.assign(g.style, { top: `${D.top}px`, left: `${D.left}px`, right: `${W - D.right}px`, bottom: `${H - D.bottom}px`, borderRadius: '0px' });
    c.add(g.animate(opening ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: opening ? WIDE_IN : WIDE_OUT, delay: opening ? 0 : GROW_MS - WIDE_OUT, easing: EASE_OUT, fill: 'both' }));
  } else {
    g.removeAttribute('style');
    go(screen, { clipPath: inset(r, ROW_RADIUS) }, { clipPath: inset(D, 0) });
    go(g, box(r, ROW_RADIUS), box(D, 0));
    c.add(g.animate(opening ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: opening ? GROUND_IN : GROUND_OUT, delay: opening ? 0 : GROW_MS - GROUND_OUT, easing: EASE_OUT, fill: 'both' }));
  }
  const card = screen.querySelector<HTMLElement>('[data-slot="post-card"][data-variant="open"]');
  if (!parts || !card) fade(screen, 0, 0, WHOLE_OUT);
  else {
    let lastDy = R.top - D.top;
    const p = pairs(row, card);
    for (const [a, b] of p.pairs) {
      const f = a.getBoundingClientRect();
      const l = b.getBoundingClientRect();
      const dx = f.left - l.left;
      const dy = f.top - l.top;
      lastDy = dy;
      // A set of pictures sizes itself from its width, so it is scaled as one picture.
      if (b.getAttribute('data-slot') === 'post-media' && Math.abs(f.width - l.width) > 1) {
        b.style.transformOrigin = '0 0';
        go(b, { transform: `translate(${dx}px,${dy}px) scale(${(f.width / l.width).toFixed(4)})` }, { transform: 'none' });
      } else if (Math.abs(f.width - l.width) > 1) go(b, { transform: `translateY(${dy}px)`, marginLeft: `${dx}px`, marginRight: `${l.right - f.right}px` }, { transform: 'none', marginLeft: '0px', marginRight: '0px' });
      else go(b, { transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' });
    }
    // Parts only the open post has ride with the content and fade, and so does what follows the card (the thread).
    const after = [...(card.parentElement?.children ?? [])].filter((x): x is HTMLElement => x instanceof HTMLElement && x !== card);
    for (const x of [...p.loose, ...after]) {
      go(x, { transform: `translateY(${lastDy}px)` }, { transform: 'none' });
      fade(x, LOOSE_IN, LOOSE_DELAY, LOOSE_OUT);
    }
    for (const x of [...screen.querySelectorAll<HTMLElement>(':scope > [data-slot="nav-bar"], :scope > [data-slot="answer-strip"]')]) fade(x, LOOSE_IN, LOOSE_DELAY, LOOSE_OUT);
  }
  // The feed behind fades back, and the tab bar with it where the post covers it.
  if (feed) {
    const fr = feed.getBoundingClientRect();
    feed.style.transformOrigin = `${(D.left + D.right) / 2 - fr.left}px ${H / 2 - fr.top}px`;
    go(feed, { opacity: 1, transform: 'none' }, { opacity: 0.3, transform: 'scale(.96)' });
  }
  if (tabs) {
    const tr = tabs.getBoundingClientRect();
    if (tr.right > D.left + 1 && tr.left < D.right && tr.bottom > D.top && tr.top < D.bottom) go(tabs, { opacity: 1 }, { opacity: 0 });
  }
  if (parts) row.classList.add('is-grow-src');
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    c.cancel();
    g.classList.remove('is-on', 'is-flat');
    g.removeAttribute('style');
    screen.classList.remove('is-growing');
    row.classList.remove('is-grow-src');
    if (feed) feed.style.transformOrigin = '';
    for (const el of screen.querySelectorAll<HTMLElement>('[style*="transform-origin"]')) el.style.transformOrigin = '';
  };
  return { done: c.run(), release };
}

/** A fade of the whole screen: in where it will sit (Reduce Motion, a folded row), or out with nothing to land in. */
export function fadeScreen(screen: HTMLElement, opening: boolean): GrowRun {
  const a = screen.animate(opening ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: opening ? FADE_IN_MS : FADE_OUT_MS, easing: EASE_OUT, fill: opening ? 'none' : 'both' });
  return { done: a.finished.then(() => undefined, () => undefined), release: () => a.cancel() };
}
