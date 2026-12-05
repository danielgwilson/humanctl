"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * True while the element is on screen. With `once`, it stays true after the first time.
 * Starts false on the server and on the first client render, so markup matches.
 */
export function useInView<T extends Element>(options: { threshold?: number; rootMargin?: string; once?: boolean } = {}) {
  const { threshold = 0.15, rootMargin = "0px", once = false } = options;
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        const on = entries.some((e) => e.isIntersecting);
        if (on && once) {
          setInView(true);
          io.disconnect();
          return;
        }
        if (!once) setInView(on);
      },
      { threshold, rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold, rootMargin, once]);
  return { ref, inView };
}

/** True when the visitor asked for less motion. False on the server. */
export function useReducedMotion() {
  return useSyncExternalStore(subscribeMotion, readMotion, () => false);
}
const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeMotion(onChange: () => void) {
  const mq = window.matchMedia(MOTION_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
function readMotion() {
  return window.matchMedia(MOTION_QUERY).matches;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
