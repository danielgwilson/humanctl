// The Taste profile shows voting activity, prediction trends, a forecast for the next board and breakdowns
// by card type, agent or machine. A two-tone ring summarizes answers, followed by section and board results.
// The chart acts as one control. Touch or point to a board to show its name below. The copy comes from
// packages/board/src/profile.ts.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface Split2 { same: number; near: number; called: number }
export type TrendGlyph = 'up' | 'down' | 'flat' | 'unknown' | 'rose' | 'fell';
export interface ProfileRow { id: string; title: string; sub: string; value: string | null; split: Split2; boardId?: string }
export interface ProfileGroupRow { label: string; value: string; exact: number; close: number; sub: string; sub2?: string }
export interface ChartPoint { title: string; at: string; exact: number; close: number; line: number; lineClose: number; chance: number; expected?: { lo: number; hi: number }; caption: string }
export interface ProfileView {
  tiles: Array<{ tone: 'cards' | 'notes' | 'time'; label: string; value: number | null; text: string; unit?: string; sub: string }>;
  noReads?: string;
  trend?: {
    glyph: TrendGlyph; title: string; sub: string;
    cells: Array<{ label: string; value: string; now: boolean }>;
    cellsLabel: string;
    lines: string[];
    chart?: { points: ChartPoint[]; next?: { mid: number; lo: number; hi: number }; label: string; idle: { head: string; line: string }; key: Array<{ kind: 'exact' | 'close' | 'blind' | 'line' | 'next'; bold: string; text: string }> };
    next: { rows: Array<{ value: string; text: string; sub: string; close: boolean }>; note: string };
    groups: Array<{ title: string; cap: string; rows: ProfileGroupRow[] }>;
  };
  every?: { pct: number; split: Split2; legend: Array<{ tone: 'same' | 'near' | 'far'; label: string; pct: number; count: string }>; note: string };
  best?: { cap: string; rows: ProfileRow[] };
  worst?: { rows: ProfileRow[] };
  boards?: { cap: string; rows: ProfileRow[] };
  foot: { text: string; command: string };
}

export interface TasteProfileProps {
  view: ProfileView;
  /** A section's or a board's row was tapped: open that board. */
  onOpenBoard: (boardId: string) => void;
  /** The screen is showing: the figures count up and the rings and lines draw, once per opening. */
  open: boolean;
}

/** Two-tone ring: the solid arc is the share matched, the pale arc after it the share one step off (ring2 :337). */
function Ring({ size, w, split }: { size: number; w: number; split: Split2 }): ReactElement {
  const r = (size - w) / 2;
  const c = size / 2;
  const same = split.called ? (split.same / split.called) * 100 : 0;
  const near = split.called ? (split.near / split.called) * 100 : 0;
  const gap = (w / (2 * Math.PI * r)) * 100;
  const arc = (cls: string, v: number): ReactElement | null => (v > 0.5 ? <circle className={cls} cx={c} cy={c} r={r} strokeWidth={w} pathLength={100} strokeDasharray={`${Math.max(0.01, v - gap).toFixed(2)} 100`} /> : null);
  return (
    <svg className="taste-profile-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <g transform={`rotate(-90 ${c} ${c})`}>
        <circle className="is-track" cx={c} cy={c} r={r} strokeWidth={w} />
        {arc('is-near', same + near)}
        {arc('is-same', same)}
      </g>
    </svg>
  );
}

/** A bar: the share matched, then the share close (bar3 :340). */
function Bar({ exact, close, label }: { exact: number; close: number; label: string }): ReactElement {
  return (
    <span className="taste-profile-bar" role="img" aria-label={label} style={{ '--a': exact, '--b': Math.max(0, close - exact) } as CSSProperties}>
      <i />
      <i className="is-near" />
    </span>
  );
}

// Arrows say the direction (TR_DIR, lib/hub-taste-trend-page.ts:75-81).
const ARROW: Record<TrendGlyph, string> = {
  up: 'M7.5 16.5l9-9M9.5 7.5h7v7', down: 'M7.5 7.5l9 9M16.5 9.5v7h-7', flat: 'M5.5 12h13M14 7.5l4.5 4.5-4.5 4.5',
  unknown: 'M5.5 12h.1M12 12h.1M18.5 12h.1', rose: 'M4.5 16.5l5.5-7h9.5', fell: 'M4.5 7.5l5.5 7h9.5',
};

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const f = (v: number): string => v.toFixed(1);

/** One dot per board, oldest left, evenly spaced; the capsule on the right is the next board (trendChart :85-115). */
function Chart({ chart, width, picked, onPick }: { chart: NonNullable<NonNullable<ProfileView['trend']>['chart']>; width: number; picked: number | null; onPick: (i: number | null) => void }): ReactElement {
  const pts = chart.points;
  const n = pts.length;
  const W = width;
  const H = 188;
  const T = 20;
  const B = 28;
  const L = 42;
  const R = W - (chart.next ? 50 : 8);
  const ph = H - T - B;
  const xf = W - 22;
  const x = (i: number): number => L + 8 + (i * (R - L - 16)) / Math.max(1, n - 1);
  const y = (v: number): number => T + (1 - v) * ph;
  let blind = `M${f(x(0) - 5)} ${f(y(pts[0]?.chance ?? 0))}`;
  pts.forEach((_, i) => { blind += `H${f(i < n - 1 ? (x(i) + x(i + 1)) / 2 : x(i) + 5)}${i < n - 1 ? `V${f(y(pts[i + 1]!.chance))}` : ''}`; });
  const line = (k: 'line' | 'lineClose'): string => pts.map((p, i) => `${f(x(i))},${f(y(p[k]))}`).join(' ');
  const svg = useRef<SVGSVGElement>(null);
  const indexAt = (e: ReactPointerEvent): number => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return 0;
    const step = x(1) - x(0);
    return Math.max(0, Math.min(n - 1, Math.round((e.clientX - box.left - x(0)) / (step || 1))));
  };
  const sel = picked !== null ? pts[picked] : undefined;
  const next = chart.next;
  return (
    <svg
      ref={svg}
      className="taste-profile-chart"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={chart.label}
      onPointerDown={(e) => { const i = indexAt(e); if (e.pointerType !== 'mouse' && i === picked) onPick(null); else if (i !== picked) onPick(i); }}
      onPointerMove={(e) => { if (e.pointerType !== 'mouse' && !e.buttons && !(e.pressure > 0)) return; const i = indexAt(e); if (i !== picked) onPick(i); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse' && picked !== null) onPick(null); }}
    >
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line className="is-grid" x1={L} x2={W} y1={f(y(v))} y2={f(y(v))} strokeWidth={1} />
          <text className="is-axis" x={L - 8} y={f(y(v) + 4.5)} textAnchor="end">{`${v * 100}%`}</text>
        </g>
      ))}
      <path className="is-blind" d={blind} strokeWidth={1.5} />
      {pts.map((p, i) => <circle key={`c${i}`} className="is-close-dot" cx={f(x(i))} cy={f(y(p.close))} r={2.5} />)}
      <polyline className="is-close-line" pathLength={100} points={line('lineClose')} strokeWidth={2} />
      {pts.map((p, i) => <circle key={`e${i}`} className="is-exact-dot" cx={f(x(i))} cy={f(y(p.exact))} r={3} />)}
      <polyline className="is-exact-line" pathLength={100} points={line('line')} strokeWidth={2.5} />
      {next ? (
        <g>
          <path className="is-next-line" d={`M${f(x(n - 1))} ${f(y(pts[n - 1]!.line))}L${f(xf)} ${f(y(next.mid))}`} strokeWidth={2} />
          <rect className="is-band" x={xf - 7} y={f(y(next.hi) - 5)} width={14} height={f(y(next.lo) - y(next.hi) + 10)} rx={7} />
          <circle className="is-next-mid" cx={xf} cy={f(y(next.mid))} r={4.5} strokeWidth={2.5} />
          <text className="is-axis" x={xf} y={f(y(next.hi) - 11)} textAnchor="middle">{pct(next.hi)}</text>
          {y(next.lo) + 21 < H - B - 2 ? <text className="is-axis" x={xf} y={f(y(next.lo) + 21)} textAnchor="middle">{pct(next.lo)}</text> : null}
          <text className="is-axis" x={xf} y={H - 6} textAnchor="middle">Next</text>
        </g>
      ) : null}
      <text className="is-axis" x={f(x(0) - 5)} y={H - 6}>{pts[0]?.at}</text>
      <text className="is-axis" x={f(x(n - 1) + 5)} y={H - 6} textAnchor="end">{pts[n - 1]?.at}</text>
      {sel && picked !== null ? (
        <g className="is-pick">
          <line x1={f(x(picked))} x2={f(x(picked))} y1={T} y2={H - B} strokeWidth={1} />
          {sel.expected ? <rect x={f(x(picked) - 5)} y={f(y(sel.expected.hi))} width={10} height={f(y(sel.expected.lo) - y(sel.expected.hi))} rx={5} /> : null}
          <circle className="is-close" cx={f(x(picked))} cy={f(y(sel.close))} r={4.5} strokeWidth={2} />
          <circle cx={f(x(picked))} cy={f(y(sel.exact))} r={5} strokeWidth={2} />
        </g>
      ) : null}
    </svg>
  );
}

function Row({ row, onOpen }: { row: ProfileRow; onOpen: (boardId: string) => void }): ReactElement {
  const body = (
    <>
      <Ring size={40} w={6} split={row.split} />
      <span className="min-w-0">
        <span className="taste-profile-row-t">{row.title}</span>
        <span className="taste-profile-row-s">{row.sub}</span>
      </span>
      <b className={cn(row.value === null && 'is-none')}>{row.value ?? '–'}</b>
    </>
  );
  return row.boardId
    ? <Pressable type="button" className="taste-profile-row w-full text-left" onClick={() => onOpen(row.boardId!)}>{body}</Pressable>
    : <div className="taste-profile-row">{body}</div>;
}

/** The figures count up from 0 over at most 700 ms when the screen opens (countUp :393-403). */
function useCountUp(root: { current: HTMLElement | null }, open: boolean): void {
  useEffect(() => {
    const el = root.current;
    if (!open || !el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const nodes = [...el.querySelectorAll<HTMLElement>('[data-count]')];
    const to = nodes.map((b) => Number(b.dataset.count) || 0);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number): void => {
      const p = Math.min(1, (t - t0) / 700);
      const e = 1 - (1 - p) ** 3;
      nodes.forEach((b, k) => { b.textContent = Math.round(to[k]! * e).toLocaleString('en-US'); });
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      nodes.forEach((b, k) => { b.textContent = to[k]!.toLocaleString('en-US'); });
    };
  }, [open]);
}

export function TasteProfile({ view, onOpenBoard, open }: TasteProfileProps): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useCountUp(root, open);
  // The chart is drawn at its box's own width in pixels, so a dot stays round and a label stays 13 px.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = (): void => setWidth(el.clientWidth);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view.trend?.chart ? 1 : 0]);
  // A touch outside the trend's box clears the pick.
  useEffect(() => {
    if (picked === null) return undefined;
    const off = (e: PointerEvent): void => { if (!(e.target instanceof Node && box.current?.contains(e.target))) setPicked(null); };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  }, [picked]);
  const t = view.trend;
  const chart = t?.chart;
  const pick = chart && picked !== null ? chart.points[picked] : undefined;
  return (
    <div ref={root} data-slot="taste-profile" className={cn('taste-profile', open && 'is-open')}>
      <p className="taste-profile-k">Your signal</p>
      <div className="taste-profile-tiles">
        {view.tiles.map((x) => (
          <div key={x.tone} className={`taste-profile-tile is-${x.tone}`}>
            <small>{x.label}</small>
            <b {...(x.value !== null ? { 'data-count': x.value } : {})}>
              {x.text}
              {x.unit ? <i>{x.unit}</i> : null}
            </b>
            <span>{x.sub}</span>
          </div>
        ))}
      </div>
      {view.noReads ? (
        <>
          <p className="taste-profile-k">The agents’ read of you</p>
          <div className="taste-profile-box"><p className="taste-profile-note">{view.noReads}</p></div>
        </>
      ) : null}
      {t ? (
        <>
          <p className="taste-profile-k">Are the predictions getting better?</p>
          <div ref={box} className="taste-profile-box">
            <div className="taste-trend-head">
              <span className="taste-trend-glyph">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ARROW[t.glyph]} /></svg>
              </span>
              <div>
                <p className="taste-trend-title">{t.title}</p>
                <p className="taste-trend-sub">{t.sub}</p>
              </div>
            </div>
            {t.cells.length ? (
              <>
                <div className="taste-trend-cells" role="group" aria-label={t.cellsLabel}>
                  {t.cells.map((c) => (
                    <div key={c.label} className={cn('taste-trend-cell', c.now && 'is-now')}>
                      <small>{c.label}</small>
                      <b>{c.value}</b>
                    </div>
                  ))}
                </div>
                <p className="taste-trend-sub taste-trend-under">Share of predictions that matched your answer</p>
              </>
            ) : null}
            {t.lines.map((l, i) => <p key={i} className="taste-trend-line">{l}</p>)}
            {chart && width > 0 ? (
              <>
                <Chart chart={chart} width={Math.max(240, width - 28)} picked={picked} onPick={setPicked} />
                <p className="taste-trend-caption" aria-live="polite">
                  <b>{pick ? pick.title : chart.idle.head}</b>
                  <span>{pick ? pick.caption : chart.idle.line}</span>
                </p>
                <div className="taste-trend-key">
                  {chart.key.map((k) => (
                    <div key={k.kind} className={`is-${k.kind}`}>
                      {k.kind === 'line' ? <span /> : <i />}
                      <span>
                        {k.bold ? <b>{k.bold}</b> : null}
                        {k.text}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </div>
          <p className="taste-profile-k">On the next board</p>
          <div className="taste-profile-box">
            {t.next.rows.map((r) => (
              <div key={r.text} className={cn('taste-trend-next', r.close && 'is-close')}>
                <b>{r.value}</b>
                <div>
                  <p>{r.text}</p>
                  <p className="taste-trend-next-sub">{r.sub}</p>
                </div>
              </div>
            ))}
            <p className="taste-profile-note">{t.next.note}</p>
          </div>
          {t.groups.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <p className="taste-profile-k">{g.title}</p>
              <p className="taste-profile-cap">{g.cap}</p>
              <div className="taste-profile-rows">
                {g.rows.map((r) => (
                  <div key={r.label} className="taste-profile-kind">
                    <span className="taste-profile-row-t">{r.label}</span>
                    <b>{r.value}</b>
                    <Bar exact={r.exact} close={r.close} label={`${pct(r.exact)} matched, ${pct(r.close)} matched or close`} />
                    <span className="taste-profile-row-s">{r.sub}</span>
                    {r.sub2 ? <span className="taste-profile-row-s is-second">{r.sub2}</span> : null}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      ) : null}
      {view.every ? (
        <>
          <p className="taste-profile-k">Every answer so far</p>
          <div className="taste-profile-box">
            <div className="taste-profile-read">
              <div className="taste-profile-big">
                <Ring size={112} w={13} split={view.every.split} />
                <div>
                  <b>{`${view.every.pct}%`}</b>
                  <span>matched</span>
                </div>
              </div>
              <div className="taste-profile-legend">
                {view.every.legend.map((l) => (
                  <div key={l.tone} className={`is-${l.tone}`}>
                    <i />
                    <span>{l.label}</span>
                    <b>
                      {`${l.pct}%`}
                      <small>{l.count}</small>
                    </b>
                  </div>
                ))}
              </div>
            </div>
            <p className="taste-profile-note">{view.every.note}</p>
          </div>
        </>
      ) : null}
      {view.best ? (
        <>
          <p className="taste-profile-k">Where the predictions match you</p>
          <p className="taste-profile-cap">{view.best.cap}</p>
          <div className="taste-profile-rows">{view.best.rows.map((r) => <Row key={r.id} row={r} onOpen={onOpenBoard} />)}</div>
        </>
      ) : null}
      {view.worst ? (
        <>
          <p className="taste-profile-k">Where they are still guessing</p>
          <div className="taste-profile-rows">{view.worst.rows.map((r) => <Row key={r.id} row={r} onOpen={onOpenBoard} />)}</div>
        </>
      ) : null}
      {view.boards ? (
        <>
          <p className="taste-profile-k">Board by board</p>
          <p className="taste-profile-cap">{view.boards.cap}</p>
          <div className="taste-profile-rows is-boards">{view.boards.rows.map((r) => <Row key={r.id} row={r} onOpen={onOpenBoard} />)}</div>
        </>
      ) : null}
      <p className="taste-profile-end">
        {view.foot.text}
        <b>{view.foot.command}</b>
        .
      </p>
    </div>
  );
}
