"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Runs a looping picture one step at a time while `active` is true. `run(step)` draws that step and returns how
 * long to wait before the next one. Off screen the loop stops where it is and picks up from the same step when it
 * comes back. `delay` is the wait before the very first step (the stagger between tiles); `startAt` is that step.
 * Returns `goto(step, wait)`, which jumps the loop, for a visitor's own tap.
 */
export function useLoop(steps: number, run: (step: number) => number, active: boolean, delay = 0, startAt = 0) {
  const runRef = useRef(run);
  const at = useRef(startAt);
  const started = useRef(false);
  const schedule = useRef<(wait: number) => void>(() => {});
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const wait = runRef.current(at.current);
      at.current = (at.current + 1) % steps;
      timer = setTimeout(tick, wait);
    };
    schedule.current = (wait) => {
      clearTimeout(timer);
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, started.current ? 700 : delay);
    started.current = true;
    return () => {
      clearTimeout(timer);
      schedule.current = () => {};
    };
  }, [active, steps, delay]);
  return useCallback((step: number, wait: number) => {
    at.current = step;
    started.current = true;
    schedule.current(wait);
  }, []);
}
