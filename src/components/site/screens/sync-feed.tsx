"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Post, SettledLine } from "@/components/app-ui/post";
import { BASE, QUESTIONS, type Question } from "./screens-data";
import s from "./screens.module.css";

/*
 * The feed both screens draw from one state, so a post lands on both in the same frame and an answer settles on
 * both in the same frame. `cur` is the question now in play (a running count; QUESTIONS[cur % 3] is its post),
 * `arrived` the questions in the feed, newest first. `open` and `replied` have the laptop showing the post in place
 * of its column; `back` returns it to the feed.
 */
export type Phase = "in" | "tap" | "settled" | "open" | "replied" | "back";
export type Sync = { cur: number; arrived: number[]; phase: Phase; instant: boolean };

export const questionAt = (n: number): Question => QUESTIONS[((n % QUESTIONS.length) + QUESTIONS.length) % QUESTIONS.length];

/** Where one question stands: still asking, the tap, settled, or settled with the agent's reply in its thread. */
export function standing(sync: Sync, n: number): "ask" | "tap" | "settled" | "replied" {
  if (n < sync.cur) return "replied";
  if (sync.phase === "in") return "ask";
  if (sync.phase === "tap") return "tap";
  if (sync.phase === "settled" || sync.phase === "open") return "settled";
  return "replied";
}

export function needYou(sync: Sync, base: number) {
  return base + (sync.cur >= 0 && (sync.phase === "in" || sync.phase === "tap") ? 1 : 0);
}

/** The recommended option, the one the loop taps. */
export const pick = (q: Question) => q.options.find((o) => o.recommended) ?? q.options[0];

/** A new post opens its row and drops in, as the app's arrive motion does. Rows there from the start skip it. */
function Arrive({ instant, children }: { instant: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(instant);
  useEffect(() => {
    if (open) return;
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
    return () => cancelAnimationFrame(r);
  }, [open]);
  return (
    <div className={`a-arr${open ? " a-open" : ""}${instant ? ` ${s.still}` : ""}`}>
      <div>{children}</div>
    </div>
  );
}

/** The answer row: the two options, the tap on the recommended one, then "You chose" with its check drawn. */
function Answer({
  q,
  state,
  touch,
  draw,
}: {
  q: Question;
  state: "ask" | "tap" | "settled" | "replied";
  touch?: boolean;
  draw: boolean;
}) {
  const rec = pick(q);
  const done = state === "settled" || state === "replied";
  return (
    <div className={s.ans} data-done={done ? "1" : "0"}>
      <div className={`a-askb ${s.btns}`}>
        {q.options.map((o) => (
          <span key={o.id} className={`${s.btn}${o.recommended ? " a-pri" : ""}${touch && state === "tap" && o === rec ? ` ${s.press}` : ""}`}>
            <b>{o.label}</b>
            {touch && o === rec ? <i className={s.touch} data-on={state === "tap" ? "1" : "0"} /> : null}
          </span>
        ))}
      </div>
      <div className={s.settled}>{done ? <SettledLine text={`You chose ${rec.label}`} draw={draw} /> : null}</div>
    </div>
  );
}

/** The feed rows under the large title: arrived questions first, then the posts already there. */
export function FeedList({ sync, touch }: { sync: Sync; touch?: boolean }) {
  return (
    <div className={`a-feed ${s.list}`}>
      {sync.arrived.map((n) => {
        const q = questionAt(n);
        const st = standing(sync, n);
        const done = st === "settled" || st === "replied";
        return (
          <Arrive key={n} instant={sync.instant || n !== sync.cur}>
            <Post
              post={q.post}
              dotGone={done}
              replies={st === "replied" ? 1 : 0}
              blocks={<Answer q={q} state={st} touch={touch} draw={!sync.instant && n === sync.cur} />}
            />
          </Arrive>
        );
      })}
      {BASE.map((p) => (
        <Post key={p.id} post={p} />
      ))}
    </div>
  );
}
