// The board's end screen (board.template.html:3546-3660 dRenderEnd; .pd-end :658-734): a line that counts the
// round's answers, the heading ("That's the board."), three figures (answered, notes, minutes), a grid of the
// round's cards in their answers' colors with the words for those colors, the predictions once shown (a count, a
// line, one ring per section), then the buttons, full width, the first one filled, each with what leads to it
// (the sealed predictions' line, the cards one more pass brings back). After a hairline, what comes next: the
// board's next round (lib/hub-taste-host.ts:358-375 hostNext, .hc-next :191-193).
// The figures rise and count up and the squares fill in card order the first time the screen draws; the marks
// land and the rings close when the predictions are first shown. Reduced Motion shows them still.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent, type ReactElement, type RefObject } from 'react';
import { Button } from '../primitives/button';
import { SegmentedControl } from '../primitives/segmented-control';
import { cn } from '../lib/cn';
import { ANSWER_COLOR, type BoardTone } from '../lib/board-types';

export interface BoardEndAction {
  label: string;
  /** A second line under the label: "3 skipped, 2 in the middle with no note". */
  detail?: string;
  /** The accent fill; the first button on the screen has it. */
  fill?: boolean;
  disabled?: boolean;
  onClick: () => void;
  /** What leads to the button, drawn above it: a line, or a heading over a few cards. */
  before?: { text?: string; heading?: string; rows?: BoardEndRow[]; more?: number };
}

/** A card in a short list: "#4  Pricing page  Skipped". */
export interface BoardEndRow { n: number | null; title: string; answer?: { label: string; tone: BoardTone } }

export interface BoardEndSquare { tone: BoardTone | null; title: string; mark?: 'near' | 'far'; tip?: BoardEndTip }
/** Each square’s tooltip shows the card number, family, title and answer. After reveal, it also compares the prediction. */
export interface BoardEndTip { head: string; title: string; you: { label: string; tone: BoardTone | null } | null; call?: { text: string; word?: string } }
export interface BoardEndKey { tone: BoardTone | null; word: string; mark?: 'near' | 'far' }
export interface BoardEndRing { label: string; matched: number; of: number; hue: number }

export interface BoardEndProps {
  /** "Round 1 · 10 of 10 answered". */
  kicker: string;
  /** "That's the board.", "Round 1 is done." */
  heading: string;
  /** The streak and voting calendar above the round totals. */
  top?: ReactNode;
  /** `top` is a stand-in that only holds the box's space (hidden, inert) while its data loads; `gone` shrinks the space to nothing. */
  topHold?: 'loading' | 'gone';
  /** Answered, Notes, Minutes. */
  stats?: Array<{ label: string; value: number; unit: string }>;
  /** The round's cards in order, each in its answer's color. */
  grid?: { squares: BoardEndSquare[]; label: string };
  /** The words for the grid's colors and marks. */
  legend?: BoardEndKey[];
  /** The predictions once shown: whose, how many matched, the rest, and one ring per section. */
  predictions?: { title: string; matched: number; of: number; whose: string; text: string; note?: string; rings: BoardEndRing[];
    /** Two or more agents predicted: one segment each; picking one moves the marks, the count and the rings to its
     *  predictions (board.template.html:3605-3616). */
    agents?: { names: string[]; current: number; onPick: (i: number) => void } };
  actions?: BoardEndAction[];
  /** The board's next round: "Round 2 has 12 more cards." and "Start round 2". */
  next?: { text: string; action: BoardEndAction };
  /** Plays the fill (the first draw) and the reveal (the predictions' first showing). */
  play?: { fill: boolean; reveal: boolean };
  /** The parent tracks deck_end_tip once per page when a tooltip appears. */
  onTip?: () => void;
}

const STAT_TONE = ['tint', 'teal', 'label'] as const;
const RING_HUES = ['var(--color-system-teal)', 'var(--color-system-indigo)', 'var(--color-system-purple)', 'var(--color-system-blue)', 'var(--color-system-brown)', 'var(--color-system-cyan)'];

function Action({ a }: { a: BoardEndAction }): ReactElement {
  return (
    <>
      {a.before?.text ? <p className="board-end-line">{a.before.text}</p> : null}
      {a.before?.heading ? <small className="board-end-kicker board-end-pass-heading">{a.before.heading}</small> : null}
      {a.before?.rows ? (
        <div className="board-end-rows" role="list" aria-label={a.before.heading}>
          {a.before.rows.map((r, i) => (
            <div key={`${r.n ?? ''}-${i}`} className="board-end-row" role="listitem">
              <span className="board-end-row-n">{`#${r.n ?? ''}`}</span>
              <span className="board-end-row-t">{r.title}</span>
              <span className="board-end-row-a" style={r.answer ? ({ '--c': ANSWER_COLOR[r.answer.tone] } as CSSProperties) : undefined}>{r.answer ? r.answer.label : 'Skipped'}</span>
            </div>
          ))}
          {a.before.more ? <div className="board-end-row is-more" role="listitem">{`and ${a.before.more} more`}</div> : null}
        </div>
      ) : null}
      <Button variant={a.fill ? 'fill' : 'gray'} width="full" disabled={a.disabled} onClick={a.onClick} {...(a.detail ? { detail: a.detail } : {})}>
        {a.label}
      </Button>
    </>
  );
}

/** One word of the legend with its swatch. */
function KeyEntry({ k }: { k: BoardEndKey }): ReactElement {
  return (
    <span>
      <i className={cn(!k.tone && !k.mark && 'is-none', k.mark && `is-${k.mark}`)} style={k.tone ? ({ '--c': ANSWER_COLOR[k.tone] } as CSSProperties) : undefined} />
      {k.word}
    </span>
  );
}

/** A ring that fills with the share of a section's cards where the prediction matched (dRing :3521). */
function Ring({ r }: { r: BoardEndRing }): ReactElement {
  const R = 21.5;
  const C = 2 * Math.PI * R;
  const frac = r.of ? r.matched / r.of : 0;
  return (
    <div className="board-end-ring" style={{ '--c': RING_HUES[r.hue % RING_HUES.length], '--i': r.hue } as CSSProperties}>
      <svg viewBox="0 0 54 54" aria-hidden="true">
        <circle className="board-end-ring-track" cx={27} cy={27} r={R} strokeWidth={8} />
        {frac > 0 ? <circle className="board-end-ring-arc" cx={27} cy={27} r={R} strokeWidth={8} strokeDasharray={`${(C * frac).toFixed(2)} ${C.toFixed(2)}`} style={{ '--from': (C * frac + 10).toFixed(2) } as CSSProperties} /> : null}
      </svg>
      <span className="board-end-ring-x">
        <b>{r.label}</b>
        <span>{`${r.matched} of ${r.of} matched`}</span>
      </span>
      <em>{`${Math.round(frac * 100)}%`}</em>
    </div>
  );
}

/** The figures count up from 0 over 0.9 s, 150 ms apart (countUp :3509). One requestAnimationFrame chain per draw. */
function useCountUp(root: { current: HTMLElement | null }, on: boolean): void {
  useEffect(() => {
    const el = root.current;
    if (!on || !el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const nodes = [...el.querySelectorAll<HTMLElement>('[data-count]')];
    const to = nodes.map((b) => Number(b.dataset.count) || 0);
    const t0 = performance.now() + 150;
    let raf = 0;
    const step = (t: number): void => {
      let busy = false;
      nodes.forEach((b, k) => {
        const p = Math.max(0, Math.min(1, (t - t0 - k * 150) / 900));
        if (p < 1) busy = true;
        b.textContent = String(Math.round(to[k]! * (1 - (1 - p) ** 3)));
      });
      if (busy) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      nodes.forEach((b, k) => { b.textContent = String(to[k]); });
    };
  }, [on]);
}

export function BoardEnd({ kicker, heading, top, topHold, stats, grid, legend, predictions, actions = [], next, play, onTip }: BoardEndProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useCountUp(box, Boolean(play?.fill && stats));
  const tip = useSquareTip(box, onTip);
  const n = grid?.squares.length ?? 0;
  const per = n ? Math.min(12, 1200 / n) : 12;
  let m = 0;
  return (
    <div ref={box} data-slot="board-end" className={cn('board-end', play?.fill && 'is-fill', play?.reveal && 'is-rev')}>
      <div className="board-end-main">
      <small className="board-end-kicker">{kicker}</small>
      <h2 className="board-end-heading">{heading}</h2>
      {top && topHold ? <div className={cn('board-end-top-hold', topHold === 'gone' && 'is-gone')} aria-hidden="true" inert data-slot="streak-hold"><div>{top}</div></div> : null}
      {top && !topHold ? <div className="board-end-top">{top}</div> : null}
      {stats ? (
        <div className="board-end-stats">
          {stats.map((s, i) => (
            <div key={s.label} className={`board-end-stat is-${STAT_TONE[i % 3]}`} style={{ '--i': i } as CSSProperties}>
              <span>{s.label}</span>
              <b data-count={s.value}>{s.value}</b>
              <i>{s.unit}</i>
            </div>
          ))}
        </div>
      ) : null}
      {grid ? (
        <div
          className={cn('board-end-grid', n > 150 && 'is-dense')}
          role="img"
          aria-label={grid.label}
          style={{ '--per': `${per.toFixed(2)}ms` } as CSSProperties}
          onPointerOver={tip.over}
          onPointerOut={tip.out}
          onPointerDown={tip.down}
          onPointerMove={tip.move}
        >
          {grid.squares.map((q, i) => (
            <i
              key={i}
              data-sq={i}
              {...(q.tip ? { 'aria-label': q.title } : { title: q.title })}
              className={cn(!q.tone && 'is-none', q.mark && `is-${q.mark}`, tip.at === i && 'is-tip')}
              style={{ '--i': i, ...(q.tone ? { '--c': ANSWER_COLOR[q.tone] } : {}), ...(q.mark ? { '--m': m++ } : {}) } as CSSProperties}
            />
          ))}
        </div>
      ) : null}
      {grid && tip.at !== null && grid.squares[tip.at]?.tip ? <SquareTip tip={grid.squares[tip.at]!.tip!} square={tip.el} /> : null}
      {legend?.length ? (
        <div className="board-end-key">
          {legend.filter((k) => !k.mark).map((k) => <KeyEntry key={k.word} k={k} />)}
          {legend.some((k) => k.mark) ? (
            <span className="board-end-key-marks">
              {legend.filter((k) => k.mark).map((k) => <KeyEntry key={k.word} k={k} />)}
            </span>
          ) : null}
        </div>
      ) : null}
      {predictions ? (
        <div className="board-end-pred">
          <small>{predictions.title}</small>
          {predictions.agents && predictions.agents.names.length > 1 ? (
            <div className="board-end-agents">
              <SegmentedControl
                label="Whose predictions"
                value={String(predictions.agents.current)}
                onChange={(v) => predictions.agents?.onPick(Number(v))}
                segments={predictions.agents.names.map((n, i) => ({ id: String(i), label: n }))}
              />
            </div>
          ) : null}
          <h3 className="board-end-pred-heading"><b>{predictions.matched}</b>{` of ${predictions.of} matched ${predictions.whose}`}</h3>
          <p>{predictions.text}</p>
          {predictions.note ? <p className="board-end-ring-note">{predictions.note}</p> : null}
          {predictions.rings.map((r) => <Ring key={`${r.label}-${r.hue}`} r={r} />)}
        </div>
      ) : null}
      </div>
      <div className="board-end-side">
        {actions.map((a) => <Action key={a.label} a={a} />)}
        {next ? (
          <div className="board-end-next">
            <p className="board-end-text">{next.text}</p>
            <Action a={next.action} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Which square's tip shows (lib/hub-end-host.ts endWire): a mouse over a square shows it at once; a finger shows it on
 *  touch down and a slide along the row moves it; it goes on a press elsewhere, a scroll, or the mouse leaving. One
 *  capture pointerdown on the document while a tip shows, and the end screen's scroll. */
function useSquareTip(box: RefObject<HTMLDivElement | null>, onTip?: () => void) {
  const [at, setAt] = useState<number | null>(null);
  const el = useRef<HTMLElement | null>(null);
  const sq = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-slot="board-end"] .board-end-grid i[data-sq]') : null);
  const show = (s: HTMLElement | null): void => {
    if (!s) return;
    el.current = s;
    seen.current = spot();
    setAt(Number(s.dataset.sq));
    onTip?.();
  };
  const hide = (): void => { el.current = null; setAt(null); };
  // Where the page and the end screen were scrolled when the tip last showed. A scroll event that arrives late (a
  // scrollIntoView or reflow queued before the pointer move, delivered after it) leaves this unchanged and must not close the tip.
  const seen = useRef('');
  const spot = (): string => `${window.scrollX},${window.scrollY},${box.current?.scrollLeft ?? 0},${box.current?.scrollTop ?? 0}`;
  useEffect(() => {
    if (at === null) return undefined;
    const off = (e: PointerEvent): void => { if (!sq(e.target)) hide(); };
    const scroller = box.current;
    const moved = (): void => { if (spot() !== seen.current) hide(); };
    document.addEventListener('pointerdown', off, true);
    scroller?.addEventListener('scroll', moved, { passive: true });
    window.addEventListener('scroll', moved, { passive: true, capture: true });
    return () => {
      document.removeEventListener('pointerdown', off, true);
      scroller?.removeEventListener('scroll', moved);
      window.removeEventListener('scroll', moved, true);
    };
  }, [at === null]);
  return {
    at,
    el: el.current,
    over: (e: ReactPointerEvent<HTMLDivElement>): void => { if (e.pointerType !== 'mouse') return; const s = sq(e.target); if (s) show(s); else hide(); },
    out: (e: ReactPointerEvent<HTMLDivElement>): void => { if (e.pointerType === 'mouse' && !sq(e.relatedTarget)) hide(); },
    down: (e: ReactPointerEvent<HTMLDivElement>): void => { if (e.pointerType !== 'mouse') show(sq(e.target)); },
    // A finger sliding along a row: the square under it, which is not the event's target once the touch has begun.
    move: (e: ReactPointerEvent<HTMLDivElement>): void => {
      if (e.pointerType === 'mouse' || at === null) return;
      const s = sq(document.elementFromPoint(e.clientX, e.clientY));
      if (s && s !== el.current) show(s);
    },
  };
}

/** The tip, above the square and centered on it; below when there is no room above; kept 12 px inside the window. */
function SquareTip({ tip, square }: { tip: BoardEndTip; square: HTMLElement | null }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [xy, setXy] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t || !square) return;
    const r = square.getBoundingClientRect();
    const w = t.offsetWidth;
    const h = t.offsetHeight;
    const x = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2));
    let y = r.top - h - 8;
    if (y < 12) y = r.bottom + 8;
    setXy({ x: Math.round(x), y: Math.round(y) });
  }, [square, tip]);
  return (
    <div ref={ref} role="tooltip" data-slot="board-end-tip" className="board-end-tip" style={{ '--x': `${xy?.x ?? 0}px`, '--y': `${xy?.y ?? 0}px`, visibility: xy ? 'visible' : 'hidden' } as CSSProperties}>
      <small>{tip.head}</small>
      {tip.title ? <b>{tip.title}</b> : null}
      <span>
        <i style={tip.you?.tone ? ({ '--c': ANSWER_COLOR[tip.you.tone] } as CSSProperties) : undefined} />
        {tip.you ? `You: ${tip.you.label}` : 'No answer'}
      </span>
      {tip.call ? (
        <span>
          <i />
          {tip.call.text}
          {tip.call.word ? <em>{tip.call.word}</em> : null}
        </span>
      ) : null}
    </div>
  );
}
