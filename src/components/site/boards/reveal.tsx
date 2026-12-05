"use client";

import type { ReactNode } from "react";
import { useInView, useReducedMotion } from "../use-in-view";

/**
 * Marks its children data-reveal="1" the first time they come on screen, so CSS can play a one-time
 * reveal. With reduced motion nothing waits for it.
 */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const { ref, inView } = useInView<HTMLDivElement>({ threshold: 0.3, once: true });
  return (
    <div ref={ref} className={className} data-reveal={reduce ? undefined : inView ? "1" : "0"}>
      {children}
    </div>
  );
}
