"use client";

import { CHECK_POST, CHECK_ROWS, CHECK_RUN, DIFF, DIFF_POST } from "./feed-data";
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
