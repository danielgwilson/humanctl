import type { ReactNode } from "react";
import { PicturesTile } from "./pictures-tile";
import { CheckTile, DiffTile } from "./tiles";
import s from "./feed.module.css";

type Item = { key: string; caption: string; tile: (delay: number) => ReactNode };

/* Three kinds of proof, one row on a laptop. The hero phone already shows a chart, progress and a question. */
const ITEMS: Item[] = [
  { key: "check", caption: "The tests it ran, and how they did.", tile: (d) => <CheckTile delay={d} /> },
  { key: "diff", caption: "The code it changed. Tap a file to read it.", tile: (d) => <DiffTile delay={d} /> },
  { key: "images", caption: "The screens it made, to swipe through.", tile: (d) => <PicturesTile delay={d} /> },
];
const DELAYS = [500, 1900, 3300];

export function FeedSection() {
  return (
    <section id="feed" className="section alt" aria-labelledby="feed-h">
      <div className="wrap">
        <header className={s.head}>
          <span className="kicker">Feed</span>
          <h2 id="feed-h" className="h2">
            Every agent posts to one feed.
          </h2>
          <p className="lede">
            Each agent posts with one command. A post shows that the work is done. A dot marks anything that needs
            you.
          </p>
        </header>
        <ul className={s.grid}>
          {ITEMS.map((it, i) => (
            <li key={it.key} className={s.item}>
              {it.tile(DELAYS[i])}
              <p className={s.cap}>{it.caption}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
