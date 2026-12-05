import type { ReactNode } from "react";
import { ChartTile } from "./chart-tile";
import { PicturesTile } from "./pictures-tile";
import { CheckTile, DiffTile, ProgressTile, QuestionTile } from "./tiles";
import s from "./feed.module.css";

type Item = { key: string; type: string; caption: string; tile: (delay: number) => ReactNode };

/* Row by row on a laptop: check, diff, chart; progress, pictures, question. The delays stagger the loops. */
const ITEMS: Item[] = [
  { key: "check", type: "check", caption: "A check says what ran and what it returned.", tile: (d) => <CheckTile delay={d} /> },
  { key: "diff", type: "diff", caption: "A diff lists files and counts; tap a file for its lines.", tile: (d) => <DiffTile delay={d} /> },
  { key: "chart", type: "chart", caption: "A chart takes up to 31 values and calls out the latest.", tile: (d) => <ChartTile delay={d} /> },
  { key: "progress", type: "progress", caption: "Progress counts steps done out of the total.", tile: (d) => <ProgressTile delay={d} /> },
  { key: "images", type: "images", caption: "Pictures come one at a time or as a set to swipe.", tile: (d) => <PicturesTile delay={d} /> },
  { key: "choices", type: "choices", caption: "A question carries options and the agent's pick.", tile: (d) => <QuestionTile delay={d} /> },
];
const DELAYS = [500, 1900, 3300, 1200, 2600, 4000];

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
            Claude Code, Codex and any script post with one command. A post carries its proof: the check that passed,
            the diff, screenshots, a chart. Anything waiting on you carries a dot.
          </p>
        </header>
        <ul className={s.grid}>
          {ITEMS.map((it, i) => (
            <li key={it.key} className={s.item}>
              {it.tile(DELAYS[i])}
              <p className={s.cap}>
                <span>{it.caption}</span>
                <code>{`"type": "${it.type}"`}</code>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
