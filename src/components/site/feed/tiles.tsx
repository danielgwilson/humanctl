"use client";

import type { CSSProperties } from "react";
import { SettledLine } from "@/components/app-ui/post";
import { CHECK_POST, CHECK_ROWS, CHECK_RUN, DIFF, DIFF_POST, PROGRESS_CHECK, PROGRESS_POST, QUESTION_CHECK, QUESTION_OPTIONS, QUESTION_POST } from "./feed-data";
import { Frag, useTile } from "./tile-frame";
import { useLoop } from "./use-loop";
import s from "./feed.module.css";

/* A check: the unit tests row goes from running to its result when the agent updates the post. */
export function CheckTile({ delay }: { delay: number }) {
  const t = useTile<"run" | "done">("done", "run");
  useLoop(
    2,
    (step) => {
      t.setState(step === 0 ? "done" : "run");
      return step === 0 ? 4600 : 2800;
    },
    t.live,
    delay,
  );
  return (
    <Frag
      post={CHECK_POST}
      frameRef={t.ref}
      live={t.live}
      label={`A post from Codex with three checks: typecheck 0 errors, lint 0 warnings, unit tests ${CHECK_RUN.done}.`}
    >
      <div className={s.rows}>
        {CHECK_ROWS.map((r) => (
          <div key={r.what} className={s.row}>
            <span>{r.what}</span>
            <span className={s.val}>{r.result}</span>
          </div>
        ))}
        <div className={s.row}>
          <span>{CHECK_RUN.what}</span>
          <span className={`${s.val} ${s.swap}`} data-on={t.state === "done" ? "1" : "0"}>
            <span>{CHECK_RUN.running}</span>
            <span>{CHECK_RUN.done}</span>
          </span>
        </div>
      </div>
    </Frag>
  );
}

/* Progress: the running segment fills and the count moves from 4 of 9 to 5 of 9. */
export function ProgressTile({ delay }: { delay: number }) {
  const t = useTile<number>(5, 4);
  useLoop(
    2,
    (step) => {
      t.setState(step === 0 ? 5 : 4);
      return step === 0 ? 4800 : 3000;
    },
    t.live,
    delay,
  );
  const done = t.state;
  const total = 9;
  return (
    <Frag
      post={PROGRESS_POST}
      frameRef={t.ref}
      live={t.live}
      title={`Importer: ${done} of ${total} bank formats`}
      label={`A post from Codex with progress: ${done} of ${total} bank formats, ${Math.round((done / total) * 100)}%.`}
    >
      <div className={s.prog}>
        <div className={s.progTop}>
          <b>{Math.round((done / total) * 100)}%</b>
          <span>
            {done} of {total} · formats
          </span>
        </div>
        <div className={s.segs} style={{ "--n": total } as CSSProperties}>
          {Array.from({ length: total }, (_, i) => (
            <i key={i} data-s={i < done ? "on" : i === done ? "run" : "off"}>
              <b />
            </i>
          ))}
        </div>
      </div>
      <div className={s.rows}>
        <div className={s.row}>
          <span>{PROGRESS_CHECK.what}</span>
          <span className={s.val}>{PROGRESS_CHECK.result}</span>
        </div>
      </div>
    </Frag>
  );
}

/* A diff: two files and their counts; the first file is open and its lines appear one by one. */
export function DiffTile({ delay }: { delay: number }) {
  const n = DIFF.lines.length;
  const t = useTile<number>(n, 0);
  useLoop(
    n + 1,
    (step) => {
      if (step < n) {
        t.setState(step + 1);
        return step === n - 1 ? 4200 : 520;
      }
      t.setState(0);
      return 1500;
    },
    t.live,
    delay,
  );
  const o = DIFF.open;
  const sh = DIFF.shut;
  return (
    <Frag
      post={DIFF_POST}
      frameRef={t.ref}
      live={t.live}
      label={`A post from Codex with a diff: ${DIFF.files} files, ${DIFF.plus} lines added, ${DIFF.minus} removed. In ${o.dir}${o.name} the return value now rounds to quarters.`}
    >
      <div className={s.diff}>
        <div className={`${s.drow} ${s.dsum}`}>
          <span>{DIFF.files} files</span>
          <span className={s.dcount}>
            <b className={s.plus}>+{DIFF.plus}</b>
            <b className={s.minus}>−{DIFF.minus}</b>
          </span>
        </div>
        <div className={s.dfile}>
          <div className={s.drow}>
            <span className={s.dpath}>
              <span>{o.dir}</span>
              <b>{o.name}</b>
            </span>
            <span className={s.dcount}>
              <b className={s.plus}>+{o.plus}</b>
              <b className={s.minus}>−{o.minus}</b>
            </span>
          </div>
          <div className={s.dhunk}>
            <span>{o.hunk}</span>
            <code>{o.ctx}</code>
          </div>
          <div className={s.dlines}>
            {DIFF.lines.map((l, i) => (
              <div key={i} className={s.dline} data-k={l.kind} data-in={i < t.state ? "1" : "0"}>
                {l.text}
              </div>
            ))}
          </div>
        </div>
        <div className={s.dfile}>
          <div className={s.drow}>
            <span className={s.dpath}>
              <span>{sh.dir}</span>
              <b>{sh.name}</b>
            </span>
            <span className={s.dcount}>
              <b className={s.plus}>+{sh.plus}</b>
            </span>
          </div>
        </div>
      </div>
    </Frag>
  );
}

type Ask = { phase: "ask" | "press" | "take" | "settled"; chosen: string };
const REC = QUESTION_OPTIONS.find((o) => o.recommended)?.id ?? QUESTION_OPTIONS[0].id;

/* A question: the agent's pick is tapped, takes the row, and settles into "You chose". A visitor can tap too. */
export function QuestionTile({ delay }: { delay: number }) {
  const t = useTile<Ask>({ phase: "settled", chosen: REC }, { phase: "ask", chosen: REC });
  const set = t.setState;
  const goto = useLoop(
    4,
    (step) => {
      if (step === 0) {
        set((a) => (a.phase === "ask" ? { phase: "press", chosen: REC } : a));
        return 320;
      }
      if (step === 1) {
        set((a) => (a.phase === "press" ? { ...a, phase: "take" } : a));
        return 460;
      }
      if (step === 2) {
        set((a) => ({ ...a, phase: "settled" }));
        return 4800;
      }
      set({ phase: "ask", chosen: REC });
      return 3600;
    },
    t.live,
    delay,
  );
  const choose = (id: string) => {
    if (t.state.phase !== "ask") return;
    if (t.still) {
      set({ phase: "settled", chosen: id });
      return;
    }
    set({ phase: "press", chosen: id });
    goto(1, 320);
  };
  const { phase, chosen } = t.state;
  const label = QUESTION_OPTIONS.find((o) => o.id === chosen)?.label ?? "";
  const open = phase === "ask";
  return (
    <Frag post={QUESTION_POST} frameRef={t.ref} live={t.live} dotGone={phase === "take" || phase === "settled"}>
      <div className={s.rows}>
        <div className={s.row}>
          <span>{QUESTION_CHECK.what}</span>
          <span className={s.val}>{QUESTION_CHECK.result}</span>
        </div>
      </div>
      <div className={s.ans} data-phase={phase}>
        <div className={s.btns} role="group" aria-label={QUESTION_POST.title} aria-hidden={open ? undefined : true}>
          {QUESTION_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              tabIndex={open ? 0 : -1}
              className={o.recommended ? s.pri : undefined}
              data-me={o.id === chosen ? "1" : "0"}
              onClick={() => choose(o.id)}
            >
              <span>{o.label}</span>
              <i className={s.touch} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className={s.settled} aria-live="polite">
          {phase === "settled" ? <SettledLine text={`You chose ${label}`} draw={!t.still} /> : null}
        </div>
      </div>
    </Frag>
  );
}
