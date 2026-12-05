/*
 * The pictures on the board's cards: sections an agent mocked for a pottery studio's homepage (invented demo
 * data), ported from the Native mock's MOCK set and the Live mock's palette and picture faces.
 */

import type { CSSProperties, ReactNode } from "react";
import type { Face } from "./board-data";
import f from "./faces.module.css";

const gz = (c: string) => ({ "--gz": c }) as CSSProperties;

function Bar({ name = "Studio" }: { name?: string }) {
  return (
    <div className={f.bar}>
      <b>{name}</b>
      <span>Classes</span>
      <span>Shop</span>
      <span>Visit</span>
    </div>
  );
}

function Pad({ eye, h, p, children }: { eye: string; h: string; p?: string; children?: ReactNode }) {
  return (
    <div className={f.pad}>
      <div className={f.eye}>{eye}</div>
      <div className={f.h}>{h}</div>
      {p ? <div className={f.p}>{p}</div> : null}
      {children}
    </div>
  );
}

const TIMES: [string, string, boolean?][] = [
  ["Tue 6 PM", "4 of 10 open"],
  ["Thu 6 PM", "Full", true],
  ["Sat 10 AM", "7 of 10 open"],
  ["Sun 2 PM", "2 of 8 open"],
];

function Times() {
  return (
    <div className={f.times}>
      {TIMES.map(([d, s, full]) => (
        <div key={d}>
          {d}
          <em className={full ? f.full : undefined}>{s}</em>
        </div>
      ))}
    </div>
  );
}

function Calendar() {
  const cells: ReactNode[] = ["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <b key={`h${i}`}>{d}</b>);
  cells.push(
    <span key="p30" className={f.dim}>
      30
    </span>,
  );
  for (let d = 1; d <= 34; d += 1) {
    const day = d <= 31 ? d : d - 31;
    const cls = d > 31 ? f.dim : d % 7 === 4 ? f.on : undefined;
    cells.push(
      <span key={d} className={cls}>
        {day}
      </span>,
    );
  }
  return <div className={f.cal}>{cells}</div>;
}

const BLOCKS: [number, number, number, number][] = [
  [16, 12, 62, 40],
  [118, 12, 116, 40],
  [274, 12, 94, 40],
  [16, 90, 62, 52],
  [274, 90, 94, 40],
  [118, 250, 116, 40],
];

function Picture({ face }: { face: Face }) {
  switch (face) {
    case "gift":
      return (
        <>
          <Bar />
          <Pad eye="Gift cards" h="Give a class">
            <div className={f.gift}>
              <b>Studio</b>
              <i />
              <i />
              <small>Wheel, glaze or open studio</small>
              <span>$50</span>
            </div>
            <div className={f.chips}>
              <span className={f.on}>$50</span>
              <span>$120</span>
              <span>Any amount</span>
            </div>
            <div className={f.cta}>Buy a gift card</div>
          </Pad>
        </>
      );
    case "map":
      return (
        <>
          <Bar />
          <div className={f.map}>
            {BLOCKS.map(([l, t, w, h]) => (
              <div key={`${l}-${t}`} className={f.blk} style={{ left: l, top: t, width: w, height: h }} />
            ))}
            <div className={f.river} />
            <div className={`${f.st} ${f.h1}`} />
            <div className={`${f.st} ${f.h2}`} />
            <div className={`${f.st} ${f.v1}`} />
            <div className={`${f.st} ${f.v2}`} />
            <div className={f.pin} />
            <div className={f.pk} style={{ left: 206, top: 46 }}>
              P
            </div>
            <div className={f.pk} style={{ left: 62, top: 206 }}>
              P
            </div>
          </div>
          <div className={f.note}>
            <b>Parking</b>Elm Street is free after 6 PM. The lot behind the studio is for staff.
          </div>
        </>
      );
    case "palette":
      return (
        <div className={f.pal}>
          {(
            [
              ["Shino", "#E9D9C4", "#3B2A22"],
              ["Iron red", "#9C4A2F", "#F6EFE6"],
              ["Ash", "#8FA3B5", "#1E2630"],
              ["Tenmoku", "#3B2A22", "#E9D9C4"],
              ["Clay", "#B9886A", "#2A1C14"],
            ] as const
          ).map(([nm, bg, fg]) => (
            <span key={nm} style={{ background: bg, color: fg }}>
              {nm}
              <em>{bg}</em>
            </span>
          ))}
        </div>
      );
    case "times":
      return (
        <>
          <Bar />
          <Pad eye="Next classes" h="Wheel basics" p="Six weeks, on the wheel from the first night.">
            <Times />
            <div className={f.cta}>Book a seat</div>
          </Pad>
        </>
      );
    case "wall":
      return (
        <>
          <Bar />
          <Pad eye="Student pieces" h="From the wheel">
            <div className={f.wall}>
              {["#9DB8A0", "#6B3E26", "#E8C9A8", "#3D5A80", "#C9C3B6", "#B0553A"].map((c, i) => (
                <div key={c}>
                  <span className={`${f.bowl}${i % 3 === 1 ? ` ${f.tall}` : ""}`} style={gz(c)} />
                </div>
              ))}
            </div>
          </Pad>
        </>
      );
    case "wordmark":
      return (
        <div className={f.mark}>
          <span className={f.markRing} />
          <b>Wheel &amp; Kiln</b>
          <small>Pottery classes · Elm Street</small>
        </div>
      );
    case "calendar":
      return (
        <>
          <Bar />
          <Pad eye="Open studio" h="December" p="Fridays, 7 to 10 PM. Members bring their own clay.">
            <Calendar />
          </Pad>
        </>
      );
    case "classFirst":
      return (
        <div className={f.hero}>
          <Bar name="Wheel & Kiln" />
          <div className={f.heroTop}>
            <b>Wheel basics, Tuesday 6 PM</b>
            <p>Two hours on the wheel, clay and firing included.</p>
          </div>
          <div className={f.pad}>
            <Times />
            <div className={f.cta}>Book a wheel</div>
          </div>
        </div>
      );
    case "bios":
      return (
        <>
          <Bar />
          <Pad eye="Wheel basics" h="Who teaches it">
            {(
              [
                ["#9DB8A0", "Tuesday and Thursday", "Twelve years at the wheel. Teaches centering first."],
                ["#D9A774", "Saturday", "Glaze chemist. Runs the kiln schedule."],
                ["#3D5A80", "Sunday", "Handbuilding and trimming."],
              ] as const
            ).map(([c, b, s]) => (
              <div key={b} className={f.bio}>
                <i style={gz(c)} />
                <span>
                  <b>{b}</b>
                  <small>{s}</small>
                </span>
              </div>
            ))}
          </Pad>
        </>
      );
    case "evening":
      return (
        <div className={f.evening}>
          <Bar />
          <Pad eye="Evening classes" h="After work, on the wheel" p="Doors at 6. Tea and the kiln are on.">
            <Times />
            <div className={f.cta}>Book an evening</div>
          </Pad>
        </div>
      );
    case "sign":
      return (
        <div className={f.sign}>
          <div className={f.signBoard}>
            <small>Est. on Elm Street</small>
            <b>Kiln Street</b>
            <span>Studio</span>
          </div>
          <div className={f.signRow}>
            <span>Classes</span>
            <span>Open studio</span>
            <span>Gift cards</span>
          </div>
        </div>
      );
    case "buttons":
      return (
        <>
          <Bar />
          <Pad eye="Buttons" h="Pick a class">
            <div className={f.btns}>
              <span style={gz("#9C4A2F")}>Book a seat</span>
              <span style={gz("#3D5A80")}>Gift cards</span>
              <span style={gz("#9DB8A0")}>Open studio</span>
            </div>
            <div className={f.btnsRow}>
              <span style={gz("#B9886A")}>Visit</span>
              <span style={gz("#3B2A22")}>Shop</span>
            </div>
          </Pad>
        </>
      );
    default:
      return null;
  }
}

/** The picture area of a card. Text-only cards have none. */
export function CardPicture({ face }: { face: Face }) {
  return (
    <div className={f.media}>
      <div className={`${f.win}${face === "palette" || face === "wordmark" || face === "sign" ? ` ${f.bare}` : ""}`}>
        <Picture face={face} />
      </div>
    </div>
  );
}
