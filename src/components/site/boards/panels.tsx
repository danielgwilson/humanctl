/*
 * Two pieces of the app beside the board: a finished round's predictions on another board, and the top of
 * the Taste tab (port of the Live mock's tasteHTML, matched to the app's Taste screen). Invented demo data.
 */

import type { CSSProperties, ReactNode } from "react";
import { G } from "@/components/app-ui/icons";
import type { Answer, Dir, Scored } from "./board-data";
import { PredictionsBlock } from "./predictions";
import { Reveal } from "./reveal";
import b from "./board.module.css";
import t from "./panels.module.css";

/* ---------- A finished round on "Tidepool app icon": 9 of 14 matched, 4 one away, 1 further off ---------- */

const ICON_ANSWERS: Dir[] = ["right", "right", "down", "up", "right", "left", "right", "down", "up", "right", "left", "right", "down", "right"];
const ICON_PREDICT: Dir[] = ["right", "right", "right", "up", "right", "down", "right", "down", "right", "right", "left", "left", "left", "right"];
const ICON_ITEMS: Scored[] = ICON_ANSWERS.map((a: Answer, i) => ({
  answer: a,
  predict: ICON_PREDICT[i],
  section: i < 8 ? "Shape" : "Color",
}));

export function PredictionsPanel() {
  return (
    <Reveal className={`a-app a-dark ${t.win}`}>
      <div
        className={t.inner}
        role="img"
        aria-label="The end of a round on the board Tidepool app icon: Claude's predictions matched 9 of 14 answers, 4 were one answer away and 1 further off."
      >
        <div className={`${b.nav} ${t.nav}`}>
          <span className={b.back}>
            <G name="chevLeft" />
            Taste
          </span>
          <span className={b.title}>
            Tidepool app icon <span>· 14 / 14</span>
          </span>
          <span className={b.res}>Results</span>
        </div>
        <div className={`${b.prog} ${t.prog}`}>
          <i style={{ transform: "scaleX(1)" }} />
        </div>
        <div className={t.body}>
          <p className={b.endMeta}>14 of 14 answered</p>
          <p className={b.endH}>That&rsquo;s the board.</p>
          <PredictionsBlock items={ICON_ITEMS} />
          <span className={`${b.again} ${t.btn}`}>See each prediction</span>
        </div>
      </div>
    </Reveal>
  );
}

/* ---------- The Taste tab ---------- */

const SQ =
  "M13.76 0L26.24 0C30.2 0 32.18 0 34.32 0.67C36.64 1.52 38.48 3.36 39.33 5.68C40 7.82 40 9.8 40 13.76L40 26.24C40 30.2 40 32.18 39.33 34.32C38.48 36.64 36.64 38.48 34.32 39.33C32.18 40 30.2 40 26.24 40L13.76 40C9.8 40 7.82 40 5.68 39.33C3.36 38.48 1.52 36.64 0.67 34.32C0 32.18 0 30.2 0 26.24L0 13.76C0 9.8 0 7.82 0.67 5.68C1.52 3.36 3.36 1.52 5.68 0.67C7.82 0 9.8 0 13.76 0Z";

/** A Taste row's tile, drawn as the app's avatar-tile marks: profile ring, Up next's play, a board. */
function Tile({ mark, hue }: { mark: "profile" | "run" | "board"; hue: string }) {
  return (
    <svg className={t.tile} viewBox="0 0 40 40" aria-hidden="true">
      <path d={SQ} fill={hue} />
      <g fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        {mark === "run" ? <path d="M15.2 12.4v15.2l12.4-7.6Z" fill="#fff" stroke="none" /> : null}
        {mark === "profile" ? (
          <>
            <circle cx={20} cy={20} r={10.4} />
            <path d="M20 14.8a5.2 5.2 0 1 1-5.2 5.2" />
          </>
        ) : null}
        {mark === "board" ? (
          <>
            <rect x={9.6} y={14.6} width={20.8} height={15.4} rx={3.2} />
            <path d="M13 10.8h14M16.2 7.2h7.6" />
          </>
        ) : null}
      </g>
    </svg>
  );
}

function Row({ tile, title, lines, bar }: { tile: ReactNode; title: string; lines: ReactNode[]; bar?: number }) {
  return (
    <div className={t.row}>
      {tile}
      <span className={t.rowX}>
        <b>{title}</b>
        {lines.map((l, i) => (
          <span key={i}>{l}</span>
        ))}
        {bar !== undefined ? (
          <span className={t.bar}>
            <i style={{ width: `${bar}%` }} />
          </span>
        ) : null}
      </span>
      <G name="chev" className={t.chev} />
    </div>
  );
}

/*
 * 22 weeks, Sunday to Saturday, ending the week of Friday Dec 4. Votes on 11 days since Monday Nov 9:
 * [column, row, level].
 */
const VOTED: [number, number, number][] = [
  [18, 1, 2],
  [18, 3, 3],
  [18, 4, 1],
  [19, 2, 2],
  [19, 5, 4],
  [19, 6, 3],
  [20, 0, 2],
  [20, 3, 4],
  [20, 4, 1],
  [21, 4, 3],
  [21, 5, 4],
];
const MONTHS: [number, string][] = [
  [0, "Jul"],
  [4, "Aug"],
  [9, "Sep"],
  [13, "Oct"],
  [17, "Nov"],
];

function Heat() {
  const cells: ReactNode[] = [];
  for (let w = 0; w < 22; w += 1)
    for (let d = 0; d < 7; d += 1) {
      const v = VOTED.find(([c, r]) => c === w && r === d);
      const future = w === 21 && d === 6;
      const today = w === 21 && d === 5;
      cells.push(
        <i
          key={`${w}-${d}`}
          className={[v ? t[`l${v[2]}`] : "", today ? t.today : "", future ? t.future : ""].filter(Boolean).join(" ") || undefined}
          style={{ gridColumn: w + 2, gridRow: d + 2, "--w": w } as CSSProperties}
        />,
      );
    }
  return (
    <div className={t.heat}>
      {MONTHS.map(([c, m]) => (
        <span key={m} className={t.month} style={{ gridColumn: `${c + 2} / span 3` }}>
          {m}
        </span>
      ))}
      {(
        [
          [3, "Mon"],
          [5, "Wed"],
          [7, "Fri"],
        ] as const
      ).map(([r, d]) => (
        <span key={d} className={t.day} style={{ gridRow: r }}>
          {d}
        </span>
      ))}
      {cells}
    </div>
  );
}

function Flame() {
  return (
    <svg className={t.flame} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12.6 2.6c.4 3-1.2 4.6-2.7 6.2C8.4 10.4 7 12 7 14.6a5 5 0 0 0 10 0c0-2.2-1-3.8-2-5-.2 1.4-.9 2.4-2 2.8.6-3.4-.1-7-.4-9.8Z"
      />
    </svg>
  );
}

export function TastePanel() {
  return (
    <Reveal className={`a-app a-dark ${t.win}`}>
      <div
        className={t.inner}
        role="img"
        aria-label="The Taste tab: a 2-day streak, 186 cards on 11 days since Nov 9, the taste profile, Up next on Studio homepage, and the boards from the last 7 days."
      >
        <div className={t.head}>
          <p className={t.meta}>Dec 4 · 12 boards</p>
          <h4 className={t.title}>Taste</h4>
          <div className={t.hbs}>
            <span className={t.hb}>
              <svg viewBox="0 0 24 24">
                <g fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="4" y="4" width="6.6" height="6.6" rx="1.8" />
                  <rect x="13.4" y="4" width="6.6" height="6.6" rx="1.8" />
                  <rect x="4" y="13.4" width="6.6" height="6.6" rx="1.8" />
                  <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.8" />
                </g>
              </svg>
            </span>
            <span className={t.hb}>
              <svg viewBox="0 0 24 24">
                <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M4.5 7h15M7.5 12h9M10.5 17h3" />
              </svg>
            </span>
            <span className={t.hb}>
              <G name="eyeOff" />
              <i className={t.rd} />
            </span>
            <span className={t.hb}>
              <G name="gear" />
            </span>
          </div>
        </div>

        <div className={t.card}>
          <div className={t.streak}>
            <svg className={t.ring} viewBox="0 0 52 52" aria-hidden="true">
              <circle cx="26" cy="26" r="22" fill="none" stroke="rgba(255,159,10,.28)" strokeWidth="4" strokeDasharray="8 3.6" />
              <circle
                className={t.ringArc}
                cx="26"
                cy="26"
                r="22"
                fill="none"
                stroke="#FF9F0A"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="20 200"
                transform="rotate(-90 26 26)"
              />
              <text x="26" y="33.5" textAnchor="middle" fill="#fff" fontSize="21" fontWeight="700">
                2
              </text>
            </svg>
            <div>
              <b>
                <Flame />2 days in a row
              </b>
              <small>
                <G name="check" />
                Voted today
              </small>
            </div>
            <div className={t.best}>
              Best
              <b>3 days</b>
            </div>
          </div>
          <Heat />
          <div className={t.heatFoot}>
            <span>
              <b>186 cards on 11 days</b>
              Since Nov 9
            </span>
            <span className={t.less}>
              Less
              <i />
              <i className={t.l1} />
              <i className={t.l2} />
              <i className={t.l3} />
              <i className={t.l4} />
              More
            </span>
          </div>
        </div>

        <Row
          tile={<Tile mark="profile" hue="var(--p-indigo)" />}
          title="Taste profile"
          lines={[
            <>
              Next board: about <b className={t.fig}>61%</b> of predictions should match · no clear change
            </>,
          ]}
        />
        <Row
          tile={<Tile mark="run" hue="var(--a-tint-fill)" />}
          title="Up next: Studio homepage"
          lines={["Look", "4 cards · then 88 on 2 more boards"]}
        />
        <p className={t.sec}>Previous 7 Days</p>
        <div className={t.list}>
          <Row tile={<Tile mark="board" hue="var(--p-blue)" />} title="Tidepool app icon" lines={["14 cards · Done · last vote Dec 3"]} bar={100} />
          <Row tile={<Tile mark="board" hue="var(--p-pink)" />} title="Glaze names" lines={["24 cards · Not started"]} bar={0} />
        </div>
        <div className={t.fade} />
      </div>
    </Reveal>
  );
}
