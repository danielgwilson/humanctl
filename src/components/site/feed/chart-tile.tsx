"use client";

import type { CSSProperties } from "react";
import { CHART_POST, DAYS, DEPLOYS } from "./feed-data";
import { Frag, useTile } from "./tile-frame";
import { useLoop } from "./use-loop";
import s from "./chart.module.css";

/*
 * A chart as the app draws it: bars from zero, gridlines at 0, 5, 10 and 15, the latest bar in the accent with its
 * value called out. Each turn a new day comes in: the bars move one place left and the new latest bar grows.
 */
const SHOWN = 14;
const TOP = 15;
const GRID = [0, 5, 10, 15];

type Chart = { off: number; phase: "rest" | "slide" | "snap"; grown: boolean };

const valueAt = (i: number) => DEPLOYS[i % DEPLOYS.length];
const dayAt = (i: number) => DAYS[i % DAYS.length];

export function ChartTile({ delay }: { delay: number }) {
  const rest: Chart = { off: 0, phase: "rest", grown: true };
  const t = useTile<Chart>(rest, rest);
  useLoop(
    3,
    (step) => {
      if (step === 0) {
        t.setState((c) => ({ ...c, phase: "slide" }));
        return 680;
      }
      if (step === 1) {
        t.setState((c) => ({ off: c.off + 1, phase: "snap", grown: false }));
        return 60;
      }
      t.setState((c) => ({ ...c, phase: "rest", grown: true }));
      return 4300;
    },
    t.live,
    delay,
  );
  const { off, phase, grown } = t.state;
  const latest = off + SHOWN - 1;
  const tinted = phase === "slide" ? latest + 1 : latest;
  const v = valueAt(latest);
  const shown = grown && phase === "rest";
  const bars = Array.from({ length: SHOWN + 1 }, (_, k) => off + k);
  const heightOf = (i: number) => (i > latest || (i === latest && !grown) ? 0 : valueAt(i) / TOP);
  return (
    <Frag
      post={CHART_POST}
      frameRef={t.ref}
      live={t.live}
      label={`A post from Claude Code with a bar chart of deploys per day over 14 days; the latest, ${dayAt(latest)}, is ${v}.`}
    >
      <div className={s.chart} data-phase={phase}>
        <div className={s.unit}>Deploys</div>
        <div className={s.plot}>
          {GRID.map((g) => (
            <span key={g} className={s.gline} style={{ "--f": g / TOP } as CSSProperties}>
              <em>{g}</em>
            </span>
          ))}
          <div className={s.clip}>
            <div className={s.bars}>
              {bars.map((i) => (
                <i
                  key={i}
                  className={i === tinted ? s.on : undefined}
                  style={{ "--f": heightOf(i) } as CSSProperties}
                />
              ))}
            </div>
          </div>
          <div className={s.rule} data-on={shown ? "1" : "0"} style={{ "--f": shown ? v / TOP : 0 } as CSSProperties} />
          <div className={s.call} data-on={shown ? "1" : "0"}>
            <b>{v}</b>
            <span>{dayAt(latest)}</span>
          </div>
        </div>
        <div className={s.axis}>
          <div className={s.bars}>
            {bars.map((i) => (
              <span key={i}>{i % 5 === 0 ? dayAt(i) : ""}</span>
            ))}
          </div>
        </div>
      </div>
    </Frag>
  );
}
