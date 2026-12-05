/*
 * The predictions part of a round's end, as the app draws it: one square per card in the answer's color,
 * a ring where the agent's sealed prediction was one answer away and a dot where it was further off, the
 * count that matched, and one ring per section.
 */

import type { CSSProperties } from "react";
import { ANSWER, markOf, scoreOf, type Scored } from "./board-data";
import p from "./predictions.module.css";

const RING_HUE = ["var(--p-teal)", "var(--p-purple)", "var(--p-orange)", "var(--p-pink)"];
const C = 2 * Math.PI * 20;

function were(n: number) {
  return n === 1 ? "was" : "were";
}

export function restLine(near: number, far: number) {
  if (near && far) return `Of the rest, ${near} ${were(near)} one answer away and ${far} further off.`;
  if (near) return `The other ${near} ${were(near)} one answer away.`;
  if (far) return `The other ${far} ${were(far)} further off.`;
  return "Every prediction matched.";
}

export function PredictionsBlock({ items, agent = "Claude" }: { items: readonly Scored[]; agent?: string }) {
  const s = scoreOf(items);
  return (
    <>
      <div className={p.strip} aria-hidden="true">
        {items.map((it, k) => {
          const m = markOf(it.predict, it.answer);
          const c = it.answer && it.answer !== "skip" ? ANSWER[it.answer].color : undefined;
          return (
            <i
              key={k}
              className={m === "near" ? p.near : m === "far" ? p.far : undefined}
              style={{ "--c": c, "--k": k } as CSSProperties}
            />
          );
        })}
      </div>
      <div className={p.legend} aria-hidden="true">
        {(["up", "right", "down", "left"] as const).map((d) => (
          <span key={d}>
            <i style={{ "--c": ANSWER[d].color } as CSSProperties} />
            {ANSWER[d].word}
          </span>
        ))}
        <span>
          <i className={p.keyNear} />
          {agent} one answer away
        </span>
        <span>
          <i className={p.keyFar} />
          {agent} further off
        </span>
      </div>
      <div className={p.rule} />
      <p className={p.k}>{agent}&rsquo;s predictions</p>
      <p className={p.big}>
        {s.answered ? `${s.matched} of ${s.answered} matched your answer` : "No answers to compare"}
      </p>
      {s.answered ? <p className={p.rest}>{restLine(s.near, s.far)}</p> : null}
      <p className={p.note}>
        One ring per section. It fills with the share of that section&rsquo;s cards where {agent}&rsquo;s prediction
        matched your answer.
      </p>
      <div className={p.rings}>
        {s.sections.map((sec, i) => {
          const share = sec.answered ? sec.matched / sec.answered : 0;
          return (
            <div
              key={sec.name}
              className={p.ring}
              style={{ "--c": RING_HUE[i % RING_HUE.length], "--i": i } as CSSProperties}
            >
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <circle className={p.track} cx="24" cy="24" r="20" />
                <circle
                  className={p.arc}
                  cx="24"
                  cy="24"
                  r="20"
                  strokeDasharray={C.toFixed(1)}
                  style={{ "--off": (C * (1 - share)).toFixed(1), "--full": C.toFixed(1) } as CSSProperties}
                />
              </svg>
              <div>
                <b>{sec.name}</b>
                <span>
                  {sec.matched} of {sec.answered} matched
                </span>
              </div>
              <em>{Math.round(share * 100)}%</em>
            </div>
          );
        })}
      </div>
    </>
  );
}
