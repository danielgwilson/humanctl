// Motion presets for script-driven animation (the motion package), in one place. CSS transitions are in
// motion.css. Every duration and curve here is a token (../tokens/values.ts) or a value the board engine uses
// today, with its line.

import { motionTokens, numberTokens } from '../tokens/values';

type Bezier = readonly [number, number, number, number];

export interface SpringPreset {
  type: 'spring';
  stiffness: number;
  damping: number;
  mass: number;
}

export interface TweenPreset {
  type: 'tween';
  /** Seconds, as the motion package takes them. */
  duration: number;
  ease: Bezier;
}

/** A spring given as iOS does, by response (seconds) and damping ratio, turned into stiffness and damping for mass 1. */
function iosSpring(response: number, dampingRatio: number): SpringPreset {
  const w0 = (2 * Math.PI) / response;
  return { type: 'spring', stiffness: w0 * w0, damping: 2 * dampingRatio * w0, mass: 1 };
}

const tween = (ms: number, ease: Bezier): TweenPreset => ({ type: 'tween', duration: ms / 1000, ease });

const n = numberTokens;
const d = motionTokens.duration;
const e = motionTokens.easing;

export const springs = {
  /** The board's main curve: cards rising, the progress bar, the drawer. board.template.html:2919. */
  board: iosSpring(n.springBoardResponse, n.springBoardDampingRatio),
  /** The answer badge pop. board.template.html:2919. */
  pop: iosSpring(n.springPopResponse, n.springPopDampingRatio),
  /** A card let go before the answer line returns to rest. board.template.html:3290. */
  cardReturn: { type: 'spring', stiffness: n.springReturnStiffness, damping: n.springReturnDamping, mass: 1 } satisfies SpringPreset,
} as const;

export const tweens = {
  /** A pushed screen. lib/hub-page.ts:241. */
  push: tween(d.push, e.standard),
  /** The lift when a finger holds a card. board.template.html:3196. */
  lift: tween(d.lift, e.lift),
  /** An answer button drives the card to the answer line first. board.template.html:3438. */
  toLine: tween(d.fast, e.toLine),
  /** A move made at once, where reduced motion is asked for. */
  instant: tween(d.instant, e.linear),
  /** Expand a tapped picture into the viewer, then return it to its original position. */
  grow: tween(d.grow, e.standard),
  /** The viewer's ground under that flight, opening and closing. lib/hub-zoom-page.ts:68. */
  zoomFadeIn: tween(d.zoomFadeIn, e.easeOut),
  zoomFadeOut: tween(d.zoomFadeOut, e.easeOut),
} as const;

/** A committed card flies out; faster flings leave sooner. board.template.html:3417. */
export function flyOut(speedPxPerMs: number): TweenPreset {
  const ms = Math.max(d.flyOutMin, Math.min(d.push, n.flyOutReach / Math.max(n.flyOutMinSpeed, speedPxPerMs)));
  return tween(ms, e.flyOut);
}

/** The lift scale while a card is held. board.template.html:3348. */
export const HELD_SCALE = n.heldScale;
