// The ring shows seven days clockwise, oldest first, and lights only the active streak. A broken streak
// empties the ring and turns the flame and count gray. Show Best for a streak longer than one day.
// The calendar uses Sunday-first week columns, the newest on the right. Shade active days in four levels
// and outline today. Tap or point to a day for its caption. Tap again, tap outside or move the pointer
// away to clear it. On the first vote of the day, draw the new arc and check, pulse the ring and roll
// the count forward (`closing`). Reduce Motion shows the final state immediately.
import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';

export interface TasteStreak {
  /** Number of days in the active streak. */
  count: number;
  /** Seven arcs, oldest day first, today last: lit for a day of the run. */
  arcs: boolean[];
  /** "12 days in a row", "No streak right now", "No streak yet". */
  title: string;
  /** "Voted today", "Vote today to keep it", "Your 9 day run ended Nov 27. Answer a card to start again." */
  sub: string;
  /** voted: with a check; warn: in the streak's color; plain: gray. */
  tone: 'voted' | 'warn' | 'plain';
  /** The longest run; shown when over one day. */
  best: number;
}

/** One square: its day (YYYY-MM-DD), its shade (0 none, 1 to 4), today's outline; null for a day still to come. */
export type TasteDayCell = { key: string; level: 0 | 1 | 2 | 3 | 4; today: boolean } | null;

export interface TasteTopProps {
  streak: TasteStreak;
  /** Week columns: a month name over a column (or ''), and the cells down each column, then across. */
  days: { cols: number; months: string[]; cells: TasteDayCell[] };
  /** The line under the grid: the picked day, else the whole record. `more` keeps its place when the line is cut. */
  caption: { head: string; line: string; more?: string };
  picked: string | null;
  onPick: (day: string | null) => void;
  /** The box's inner width, so the owner can fit the week columns to it (8 to 53). */
  onWidth?: (width: number) => void;
  /** Today's arc closes, the ring pulses and the number rolls up from `from`. Once a day. */
  closing?: { from: number; first: boolean } | null;
  /** On a board's end screen: no side margin, a shorter box, and on a laptop the ring alone, without the days. */
  compact?: boolean;
}

const R = 27.5;
const C = 2 * Math.PI * R;

/** Seven arcs on one circle with 11 units of gap between them, today's ending back at the top (topRing :195-206). */
function Ring({ arcs }: { arcs: boolean[] }): ReactElement {
  const len = C / 7 - 11;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      {arcs.map((on, i) => (
        <circle
          key={i}
          className={cn(on ? 'is-on' : 'is-off', i === 6 && 'is-today')}
          cx={32}
          cy={32}
          r={R}
          strokeWidth={6.5}
          pathLength={C}
          strokeDasharray={`${len.toFixed(2)} ${C.toFixed(2)}`}
          transform={`rotate(${(-90 + (i * 360) / 7 + (5.5 / C) * 360).toFixed(2)} 32 32)`}
          style={{ '--len': len.toFixed(2), '--c': C.toFixed(2) } as CSSProperties}
        />
      ))}
    </svg>
  );
}

/** The streak's flame, as Duolingo draws one: in color while the run is alive, gray once it is lost. */
function Flame(): ReactElement {
  return (
    <svg className="taste-top-flame" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12.4 1.8c.3 2.9 1.9 4.7 3.5 6.6 1.6 1.9 3.1 3.9 3.1 6.8a7 7 0 0 1-14 0c0-2.3 1-4.2 2.4-5.7.2 1.4.9 2.5 1.9 3.1-.3-4 .9-7.9 3.1-10.8Z" />
      <path className="taste-top-flame-core" d="M12.1 13c1.6 1.5 2.7 2.8 2.7 4.5a2.8 2.8 0 0 1-5.6 0c0-1.8 1.2-3 2.9-4.5Z" />
    </svg>
  );
}

export function TasteTop({ streak, days, caption, picked, onPick, onWidth, closing = null, compact = false }: TasteTopProps): ReactElement {
  const box = useRef<HTMLElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !onWidth) return undefined;
    const report = (): void => onWidth(el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight));
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onWidth]);

  // One control: the day under the finger or the pointer (hmPick :317-334).
  const dayAt = (e: ReactPointerEvent): string | null => {
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const cell = hit instanceof Element ? hit.closest<HTMLElement>('[data-day]') : null;
    return cell && grid.current?.contains(cell) ? (cell.dataset.day ?? null) : null;
  };
  const onDown = (e: ReactPointerEvent): void => {
    const k = dayAt(e);
    if (e.pointerType !== 'mouse' && k && k === picked) { onPick(null); return; }
    if (k && k !== picked) onPick(k);
  };
  const onMove = (e: ReactPointerEvent): void => {
    if (e.pointerType !== 'mouse' && !e.buttons && !(e.pressure > 0)) return;
    const k = dayAt(e);
    if (k && k !== picked) onPick(k);
  };
  // A touch anywhere outside the grid clears the pick.
  useLayoutEffect(() => {
    if (!picked) return undefined;
    const off = (e: PointerEvent): void => { if (!(e.target instanceof Node && box.current?.querySelector('[data-slot="taste-days"]')?.contains(e.target))) onPick(null); };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  }, [picked, onPick]);

  const dead = !streak.count;
  const n = { '--n': days.cols } as CSSProperties;
  return (
    <section ref={box} data-slot="taste-top" aria-label="Voting days" className={cn('taste-top', compact && 'is-compact', closing && 'is-closing', closing?.first && 'is-first')}>
      <div className="taste-top-streak">
        <div className={cn('taste-top-ring', dead && 'is-dead')}>
          <Ring arcs={streak.arcs} />
          <b>
            {closing ? <span className="taste-top-was">{closing.from}</span> : null}
            <span className="taste-top-now">{streak.count}</span>
          </b>
        </div>
        <div className="min-w-0">
          <p className="taste-top-title">
            <span className={cn('taste-top-fl', dead && 'is-dead')}><Flame /></span>
            <span>{streak.title}</span>
          </p>
          <p className={cn('taste-top-sub', streak.tone === 'warn' && 'is-warn')}>
            {streak.tone === 'voted' ? <Glyph name="check" className="taste-top-check" /> : null}
            <span>{streak.sub}</span>
          </p>
        </div>
        {streak.best > 1 ? (
          <p className="taste-top-best">
            Best
            <b>{`${streak.best} days`}</b>
          </p>
        ) : null}
      </div>
      <div className="taste-top-div" />
      <div data-slot="taste-days" className="taste-days" onPointerDown={onDown} onPointerMove={onMove}>
        <div className="taste-days-months" style={n} aria-hidden="true">
          {days.months.map((m, i) => <span key={i}>{m}</span>)}
        </div>
        <div className="taste-days-week" aria-hidden="true">
          <span />
          <span>Mon</span>
          <span />
          <span>Wed</span>
          <span />
          <span>Fri</span>
          <span />
        </div>
        {/* The mouse leaving the squares clears the pick, onto the month or weekday labels too (hm-g pointerout, :334). */}
        <div ref={grid} className="taste-days-grid" style={n} role="img" aria-label={`Cards answered each day, ${days.cols} weeks`} onPointerLeave={(e) => { if (e.pointerType === 'mouse' && picked) onPick(null); }}>
          {days.cells.map((c, i) => (c ? (
            <i key={c.key} data-day={c.key} data-level={c.level || undefined} className={cn(c.today && 'is-today', c.key === picked && 'is-picked')} />
          ) : <i key={`x${i}`} className="is-future" />))}
        </div>
      </div>
      <div className="taste-days-foot">
        <p className="taste-days-caption" aria-live="polite">
          <b>{caption.head}</b>
          <span>
            <span className="taste-days-line">{caption.line}</span>
            {caption.more ? <span className="taste-days-more">{caption.more}</span> : null}
          </span>
        </p>
        <p className="taste-days-key" aria-hidden="true">
          <span>Less</span>
          <i />
          <i data-level="1" />
          <i data-level="2" />
          <i data-level="3" />
          <i data-level="4" />
          <span>More</span>
        </p>
      </div>
    </section>
  );
}
