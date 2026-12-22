"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useInView } from "../use-in-view";
import { track } from "@/lib/site-events";
import { transition } from "./type-motion";
import s from "./hero.module.css";

const LINES = {
  human: [
    ["Your human is", "the bottleneck."],
    ["Your agents are", "waiting on you."],
    ["Conserve your", "human tokens."],
    ["Attention is (still)", "all you need."],
    ["Ten agents.", "One of you."],
    ["You can’t fork", "yourself."],
    ["Which tab", "needed a yes?"],
    ["One tap beats", "twelve tabs."],
    ["Approve it", "from the train."],
    ["The code’s done.", "You’re up."],
    ["“Quick ask.”", "Times twelve."],
    ["Still waiting", "on a human?"],
    ["Ship it. But only", "to five people."],
    ["Your approval", "is blocking CI."],
    ["Ask me once.", "Bring receipts."],
    ["Your laptop", "can stay shut."],
  ],
  agent: [
    ["Ask once.", "Keep working."],
    ["Give the human", "a choice."],
    ["Read the fine", "print on “yes”."],
    ["Bring proof.", "Then ask."],
    ["Your human", "is on mobile."],
    ["Leave a trail", "for the next run."],
  ],
} as const;
export type Mode = keyof typeof LINES;

const DELAY = 8000;

export function Headline({ mode, reduced, children }: { mode: Mode; reduced: boolean; children: ReactNode }) {
  const { ref, inView } = useInView<HTMLHeadingElement>();
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [index, setIndex] = useState(0);
  const [lastMode, setLastMode] = useState(mode);
  if (mode !== lastMode) {
    setLastMode(mode);
    setIndex(0);
  }
  const lines = LINES[mode];
  const pair = lines[index % lines.length];
  const previous = useRef(pair);
  const effect = useRef(0);

  useEffect(() => {
    if (paused || reduced || hover || !inView) return;
    let timer: number;
    const schedule = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => setIndex((i) => i + 1), DELAY);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [paused, reduced, hover, inView, index, mode]);

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = pair;
    const button = ref.current?.querySelector("button");
    if (button && !reduced && old !== pair) return transition(button, old, effect.current++);
  }, [pair, reduced, ref]);

  const next = () => {
    track("headline_advanced");
    setIndex((i) => i + 1);
  };
  return (
    <div
      onFocus={(e) => { if (e.target.matches(":focus-visible")) setPaused(true); }}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(true); }}
      onPointerLeave={() => setHover(false)}
    >
      <div className={s.toolbar}>
        {children}
        <div className={s.controls}>
          {!reduced && (
            <button type="button" title={paused ? "Play headlines" : "Pause headlines"} aria-label={paused ? "Play headlines" : "Pause headlines"}
              onClick={() => setPaused((p) => !p)}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d={paused ? "M4 2l10 6-10 6z" : "M4 3h3v10H4zm5 0h3v10H9z"} />
              </svg>
            </button>
          )}
          <button type="button" title="Next headline" aria-label="Next headline" onClick={next}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 8h12m-5-5 5 5-5 5" />
            </svg>
          </button>
        </div>
      </div>
      <h1 ref={ref} className={s.h1} id="hero-title">
        <button type="button" onClick={next} title="Next headline" aria-label={pair.join(" ")}>
          {pair.map((line, i) => <span key={i}>{i > 0 ? " " : ""}{line}</span>)}
        </button>
      </h1>
    </div>
  );
}
