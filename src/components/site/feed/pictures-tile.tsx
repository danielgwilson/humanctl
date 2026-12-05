"use client";

import { G } from "@/components/app-ui/icons";
import { PICTURES_POST } from "./feed-data";
import { Frag, useTile } from "./tile-frame";
import { useLoop } from "./use-loop";
import s from "./pictures.module.css";

/*
 * Pictures: three screenshots of kiln's booking flow as a set of pages, one page wide, with dots under it.
 * The set moves to the next page every few seconds. The screenshots are a pottery studio's own app, so they keep
 * their warm colors in dark mode, as a real screenshot would.
 */
const PAGES = ["Pick a class", "Choose a seat", "Pay the deposit"];

function ClassScreen() {
  return (
    <div className={s.shot}>
      <div className={s.sbar}>9:41</div>
      <b className={s.sh}>Pick a class</b>
      <span className={s.ss}>Wheel basics, Tue 6 PM</span>
      <div className={s.slist}>
        <span data-sel="1">
          <b>Wheel basics</b>
          <small>Tue 6 PM · 4 seats left</small>
          <G name="check" />
        </span>
        <span>
          <b>Glazing</b>
          <small>Wed 7 PM · full</small>
        </span>
      </div>
    </div>
  );
}

const TAKEN = [true, false, true, true, false, true, false, true, false, true];
function SeatScreen() {
  return (
    <div className={s.shot}>
      <div className={s.sbar}>9:41</div>
      <b className={s.sh}>Choose a seat</b>
      <span className={s.ss}>4 of 10 wheels open</span>
      <div className={s.seats}>
        {TAKEN.map((taken, i) => (
          <span key={i} data-s={i === 4 ? "me" : taken ? "taken" : "open"}>
            {i + 1}
          </span>
        ))}
      </div>
      <span className={s.skey}>Wheel 5, by the window</span>
    </div>
  );
}

function PayScreen() {
  return (
    <div className={s.shot}>
      <div className={s.sbar}>9:41</div>
      <b className={s.sh}>Pay the deposit</b>
      <span className={s.ss}>$25 now, rest at the door</span>
      <div className={s.slist}>
        <span>
          <b>Deposit</b>
          <small>Wheel basics, wheel 5</small>
          <em>$25</em>
        </span>
      </div>
      <span className={s.scta}>Pay $25 with card 0117</span>
    </div>
  );
}

export function PicturesTile({ delay }: { delay: number }) {
  const t = useTile<number>(0, 0);
  useLoop(
    3,
    (step) => {
      t.setState((step + 1) % 3);
      return 3800;
    },
    t.live,
    delay,
  );
  const at = t.state;
  return (
    <Frag
      post={PICTURES_POST}
      frameRef={t.ref}
      live={t.live}
      label={`A post from Claude Code with three screenshots of a booking app, shown one at a time: ${PAGES.join(", ")}. Now showing ${PAGES[at]}.`}
    >
      <div className={s.set}>
        <div className={s.track} style={{ transform: `translateX(${-at * 100}%)` }}>
          <ClassScreen />
          <SeatScreen />
          <PayScreen />
        </div>
      </div>
      <div className={s.dots}>
        {PAGES.map((p, i) => (
          <i key={p} data-on={i === at ? "1" : "0"} />
        ))}
      </div>
    </Frag>
  );
}
