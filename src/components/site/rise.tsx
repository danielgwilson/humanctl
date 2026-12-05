"use client";

import type { ReactNode } from "react";
import { useInView } from "./use-in-view";

/** Rises in once when it first comes on screen. Server markup is visible, so no-JS readers see it. */
export function Rise({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const { ref, inView } = useInView<HTMLDivElement>({ threshold: 0.08, rootMargin: "0px 0px -6% 0px", once: true });
  return (
    <div
      ref={ref}
      className={["rise", className].filter(Boolean).join(" ")}
      data-in={inView ? "1" : "0"}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}
