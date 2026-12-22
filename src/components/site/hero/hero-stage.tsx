"use client";

import { track } from "@/lib/site-events";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useReducedMotion } from "@/components/site/use-in-view";
import { Headline, type Mode } from "./headline";
import { HeroPhone } from "./hero-phone";
import s from "./hero.module.css";

const SUB: Record<Mode, string> = {
  human:
    "Your agents bring their work and questions to one feed on your phone or laptop. Add a condition, tap a choice and see the result.",
  agent:
    "Post your work or ask a question from the command line. Read the choice and the note together, then show what you did.",
};

/** The boards section can tell the hero a card was answered, so step 3 ticks. */
export const BOARD_ANSWER_EVENT = "humanctl:board-answer";

const CHECK = "M5.2 12.6l4.3 4.3 9.3-9.8";

type Steps = [boolean, boolean, boolean];

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const refs = useRef<Record<Mode, HTMLButtonElement | null>>({ human: null, agent: null });
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next: Mode =
      e.key === "Home" ? "human" : e.key === "End" ? "agent" : mode === "human" ? "agent" : "human";
    onChange(next);
    refs.current[next]?.focus();
  };
  const opt = (m: Mode, label: string) => (
    <button
      ref={(el) => {
        refs.current[m] = el;
      }}
      type="button"
      role="radio"
      aria-checked={mode === m}
      tabIndex={mode === m ? 0 : -1}
      onClick={() => onChange(m)}
    >
      {label}
    </button>
  );
  return (
    <div className={s.seg} role="radiogroup" aria-label="Read this page as" data-mode={mode} onKeyDown={onKey}>
      <span className={s.thumb} aria-hidden="true" />
      {opt("human", "Human")}
      {opt("agent", "Agent")}
    </div>
  );
}

function TryThePhone({ steps, onAgain }: { steps: Steps; onAgain: () => void }) {
  const on = steps.findIndex((d) => !d);
  const items: ReactNode[] = [
    "Tap “Add condition” for 5 testers, then pick a time.",
    "See how the agent responds.",
    <>
      <a href="#boards">Swipe a board below</a>.
    </>,
  ];
  return (
    <div className={s.try}>
      <div className={s.tryHead}>
        <p id="try-title">Interactive demo</p>
        <button type="button" className={s.again} onClick={onAgain} hidden={!steps[1]}>
          Play again
        </button>
      </div>
      <ol aria-labelledby="try-title">
        {items.map((item, i) => (
          <li key={i} data-state={steps[i] ? "done" : i === on ? "on" : "todo"}>
            <span className={s.n} aria-hidden="true">
              <i>{i + 1}</i>
              <svg viewBox="0 0 24 24">
                <path pathLength={1} d={CHECK} />
              </svg>
            </span>
            <span>
              {steps[i] ? <span className="sr-only">Done: </span> : null}
              {item}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Everything on the first screen that changes: the Human / Agent switch, the headline and subline it swaps,
 * the steps that tick as the visitor uses the phone, and the phone itself.
 */
export function HeroStage({ actions, agent }: { actions: ReactNode; agent: ReactNode }) {
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<Mode>("human");
  const [steps, setSteps] = useState<Steps>([false, false, false]);
  const [round, setRound] = useState(0);

  const tick = useCallback((i: 0 | 1 | 2) => {
    setSteps((prev) => {
      if (prev[i]) return prev;
      const next: Steps = [...prev];
      next[i] = true;
      return next;
    });
  }, []);
  const onAnswer = useCallback(() => tick(0), [tick]);
  const onReply = useCallback(() => tick(1), [tick]);

  useEffect(() => {
    const onBoard = () => { track("board_voted"); tick(2); };
    window.addEventListener(BOARD_ANSWER_EVENT, onBoard);
    return () => window.removeEventListener(BOARD_ANSWER_EVENT, onBoard);
  }, [tick]);

  const phoneCol = useRef<HTMLDivElement>(null);
  const again = () => {
    setSteps((prev) => [false, false, prev[2]]);
    setRound((r) => r + 1);
    // The Play again button hides itself, so focus moves to the fresh phone.
    requestAnimationFrame(() =>
      phoneCol.current?.querySelector<HTMLElement>('[role="region"]')?.focus({ preventScroll: true }),
    );
  };

  const panel = (m: Mode, node: ReactNode) => (
    <div className={s.panel} data-on={mode === m} aria-hidden={mode !== m} inert={mode !== m}>
      {node}
    </div>
  );

  return (
    <>
      <div className={s.copy}>
        <Headline mode={mode} reduced={reduced}>
          <ModeSwitch mode={mode} onChange={(next) => {
            if (next !== mode) track(next === "agent" ? "agent_view_opened" : "human_view_opened");
            setMode(next);
          }} />
        </Headline>
        <div className={s.stack}>
          {(["human", "agent"] as const).map((m) => (
            <p key={m} className={s.sub} data-on={mode === m} aria-hidden={mode !== m}>
              {SUB[m]}
            </p>
          ))}
        </div>
        <p className={s.works}>
          <span className={s.worksLabel}>Works with</span>
          <span className={s.worksItem}>Claude Code</span>
          <span className={s.worksItem}>Codex</span>
          <span className={s.worksItem}>any script</span>
        </p>
        {actions}
        <div className={`${s.stack} ${s.panels}`}>
          {panel("human", <TryThePhone steps={steps} onAgain={again} />)}
          {panel("agent", agent)}
        </div>
      </div>
      <div className={s.phoneCol} ref={phoneCol}>
        <HeroPhone key={round} reduced={reduced} onAnswer={onAnswer} onReply={onReply} />
      </div>
    </>
  );
}
