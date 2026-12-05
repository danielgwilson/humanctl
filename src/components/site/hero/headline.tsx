"use client";

import { useLayoutEffect, useRef } from "react";
import s from "./hero.module.css";

export const LINES = {
  human: "Your agents are waiting on you.",
  agent: "Your human is the bottleneck.",
} as const;
export type Mode = keyof typeof LINES;

const PREFIX = "Your ";
/** Random letters come from the final letter's width class, so a wide one never spills over a narrow slot. */
const NARROW = "ijlrtf";
const WIDE = "mw";
const MEDIUM = "abcdeghknopqsuvxyz";
const DOTS = ".,:;";
/** The whole change, first letter to last, in about 450 ms. */
const RUN_MS = 450;
/** The first letter resolves this far in; the rest follow left to right. */
const FIRST_MS = 110;
/** How often an unresolved letter picks a new random character. */
const TICK_MS = 45;

function noise(final: string): string {
  const set = DOTS.includes(final) ? DOTS : NARROW.includes(final) ? NARROW : WIDE.includes(final) ? WIDE : MEDIUM;
  return set[Math.floor(Math.random() * set.length)] ?? final;
}

/** The ending after "Your ", split into words of single letters, so the scramble can run letter by letter. */
function Ending({ text }: { text: string }) {
  let i = 0;
  return text
    .slice(PREFIX.length)
    .split(" ")
    .map((word, w) => (
      <span key={`${text}-${w}`}>
        {w > 0 ? " " : null}
        <span className={s.word}>
          {[...word].map((ch) => {
            const n = i++;
            return (
              <span key={n} data-i={n}>
                {ch}
              </span>
            );
          })}
        </span>
      </span>
    ));
}

/**
 * The headline. Both lines are laid out invisibly in the same cell, so the box keeps the taller one's height
 * and switching never moves what is below. The visible line is drawn in its final layout from the first frame;
 * unresolved letters show a random character over their own slot, so nothing reflows while it runs.
 */
export function Headline({ mode, reduced }: { mode: Mode; reduced: boolean }) {
  const live = useRef<HTMLSpanElement>(null);
  const last = useRef<Mode>(mode);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = mode;
    const el = live.current;
    if (!el || from === mode || reduced) return undefined;
    const slots = [...el.querySelectorAll<HTMLElement>("[data-i]")];
    const finals = slots.map((slot) => slot.textContent ?? "");
    const n = slots.length;
    slots.forEach((slot, i) => {
      slot.dataset.r = noise(finals[i] ?? "");
      slot.classList.add(s.scr);
    });
    const t0 = performance.now();
    let lastTick = t0;
    let raf = 0;
    const frame = (now: number) => {
      const t = now - t0;
      const tick = now - lastTick >= TICK_MS;
      if (tick) lastTick = now;
      let left = 0;
      slots.forEach((slot, i) => {
        if (!slot.classList.contains(s.scr)) return;
        const at = FIRST_MS + ((RUN_MS - FIRST_MS) * i) / Math.max(1, n - 1);
        if (t >= at) {
          slot.classList.remove(s.scr);
          delete slot.dataset.r;
          return;
        }
        left++;
        if (tick) slot.dataset.r = noise(finals[i] ?? "");
      });
      if (left) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      slots.forEach((slot) => {
        slot.classList.remove(s.scr);
        delete slot.dataset.r;
      });
    };
  }, [mode, reduced]);

  return (
    <h1 className={s.h1} id="hero-title">
      <span className="sr-only">{LINES[mode]}</span>
      <span className={s.h1Stack} aria-hidden="true">
        <span className={s.h1Size}>{LINES.human}</span>
        <span className={s.h1Size}>{LINES.agent}</span>
        <span className={s.h1Live} ref={live}>
          {PREFIX}
          <Ending text={LINES[mode]} />
        </span>
      </span>
    </h1>
  );
}
