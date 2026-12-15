"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FeedHeader, StatusBar, TabBar } from "@/components/app-ui/phone";
import { useInView } from "../use-in-view";
import { useLoop } from "../feed/use-loop";
import { Laptop } from "./laptop";
import { BASE_NEED_YOU, BASE_POSTS } from "./screens-data";
import { FeedList, needYou, type Phase, type Sync } from "./sync-feed";
import s from "./screens.module.css";

/*
 * A laptop with the phone in front of its lower right corner. One state drives both screens: a question arrives at
 * the top of both feeds, the recommended answer is tapped on the phone and settles on both, the laptop opens the
 * post and the agent's reply lands in its thread (the phone counts it), the laptop goes back to the feed, and the
 * next question comes in. With reduced motion, or without scripts, both feeds show the first question settled with
 * its reply.
 */
const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const FINISHED: Sync = { cur: 0, arrived: [0], phase: "back", instant: true };
const START: Sync = { cur: -1, arrived: [], phase: "back", instant: false };

/** After the arrival: the tap, the settle, the laptop opening the post, the reply landing, the way back. */
const STEPS: [Phase, number][] = [
  ["tap", 360],
  ["settled", 1400],
  ["open", 1000],
  ["replied", 3600],
  ["back", 1000],
];

type Fit = { wide: boolean; mac: number; pw: number; left: number; top: number; pb: number };

/*
 * Sizes from the stage's width. Wide: the phone's right edge meets the stage's, it covers the laptop screen's right
 * 80 px from a little past halfway down, and the laptop takes the rest. Narrow: the laptop fills the width and the
 * phone overlaps only its bottom edge.
 */
const BEZEL_X = 0.017; // the lid's side bezel, as a share of the laptop's width
const LID_Y = 0.017 + 0.026; // top and bottom bezel
const BASE_H = 0.021;
const OVERHANG = 0.05; // the base reaches past the lid on each side
function fit(w: number): Fit {
  const wide = w >= 620;
  const pad = wide ? 10 : 6;
  const pw = Math.round(wide ? Math.min(228, Math.max(160, w * 0.19)) : w * 0.5);
  const pf = pw + 2 * pad;
  const mac = wide ? (w - pf + 80) / (1 + OVERHANG - BEZEL_X) : w / (1 + 2 * OVERHANG);
  const laptopH = (mac * (1 - 2 * BEZEL_X)) / 1.6 + mac * (LID_Y + BASE_H);
  const phoneH = (pw * 956) / 440 + 2 * pad;
  const top = Math.round(wide ? laptopH * 0.56 : laptopH - 34);
  return { wide, mac: Math.round(mac), pw, left: Math.round(w - pf), top, pb: Math.max(0, Math.round(top + phoneH - laptopH)) };
}
const DEFAULT_FIT = fit(1180);

export function ScreensStage() {
  const { ref, inView } = useInView<HTMLDivElement>({ threshold: 0.3 });
  const screenRef = useRef<HTMLDivElement>(null);
  const [sync, setSync] = useState<Sync>(FINISHED);
  const [still, setStill] = useState(true);
  const [f, setF] = useState<Fit>(DEFAULT_FIT);
  const [k, setK] = useState(0);

  useEffect(() => {
    if (window.matchMedia(MOTION_QUERY).matches) return;
    // Below the first screen: the empty feed is drawn before anyone scrolls here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSync(START);
    setStill(false);
  }, []);

  useEffect(() => {
    const stage = ref.current;
    const screen = screenRef.current;
    if (!stage || !screen) return;
    const ro = new ResizeObserver(() => {
      setF(fit(stage.clientWidth));
      const lw = stage.clientWidth >= 620 ? 1280 : 900;
      setK(screen.clientWidth / lw);
    });
    ro.observe(stage);
    ro.observe(screen);
    return () => ro.disconnect();
  }, [ref]);

  useLoop(
    6,
    (step) => {
      if (step === 0) {
        setSync((x) => ({ cur: x.cur + 1, arrived: [x.cur + 1, ...x.arrived].slice(0, 3), phase: "in", instant: false }));
        return 3000;
      }
      const [phase, wait] = STEPS[step - 1];
      setSync((x) => ({ ...x, phase }));
      return wait;
    },
    inView && !still,
    700,
  );

  const vars = {
    "--pw": f.pw,
    "--mac": `${f.mac}px`,
    "--pleft": `${f.left}px`,
    "--ptop": `${f.top}px`,
    "--pb": `${f.pb}px`,
    ...(k ? { "--k": k } : {}),
  } as CSSProperties;

  return (
    <div ref={ref} className={s.stage} data-wide={f.wide ? "1" : "0"} style={k ? vars : undefined}>
      <Laptop sync={sync} screenRef={screenRef} />
      <div className={`a-phone ${s.phone}`}>
        <div className="a-screen a-app">
          <span className="a-island" />
          <StatusBar />
          <FeedHeader posts={BASE_POSTS + sync.cur + 1} needYou={needYou(sync, BASE_NEED_YOU)} />
          <FeedList sync={sync} touch />
          <TabBar on="feed" badge={1} />
        </div>
      </div>
    </div>
  );
}
