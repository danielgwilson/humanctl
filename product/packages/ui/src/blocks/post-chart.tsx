// Bars extend from zero in either direction. Show three or four gridlines at round values and label every
// third bar. Highlight the latest value in the accent color. As in Health and Stocks, pressing and dragging
// by touch or mouse highlights the current bar until release, then restores the latest value.
import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { cn } from '../lib/cn';
import type { ChartBlock } from '../lib/post-types';

const niceStep = (raw: number): number => {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};
const compactAbs = (n: number): string => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(+n.toFixed(2)));
const compact = (n: number): string => (n < 0 ? `-${compactAbs(-n)}` : compactAbs(n));

export interface PostChartProps {
  block: ChartBlock;
}

export function PostChart({ block }: PostChartProps): ReactElement {
  const v = block.values;
  const n = v.length;
  const last = n - 1;
  // The bar called out: the latest, or the one under the finger while scrubbing.
  const [at, setAt] = useState<number | null>(null);
  const on = at ?? last;
  const plot = useRef<HTMLDivElement>(null);
  const call = useRef<HTMLDivElement>(null);
  const barAt = (x: number): number => {
    const r = plot.current?.getBoundingClientRect();
    return r && r.width ? Math.max(0, Math.min(last, Math.floor(((x - r.left) / r.width) * n))) : last;
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured.
    }
    setAt(barAt(e.clientX));
  };
  // Over another bar, the call-out sits centered on it, held inside the plot (lib/hub-blocks-page.ts:100-101).
  useLayoutEffect(() => {
    const p = plot.current;
    const c = call.current;
    const bar = p?.querySelectorAll<HTMLElement>('.post-chart-bar')[on];
    if (!p || !c || !bar) return;
    const cx = bar.offsetLeft + bar.offsetWidth / 2;
    c.style.setProperty('--call-x', String(Math.max(0, Math.min(p.offsetWidth - c.offsetWidth, cx - c.offsetWidth / 2))));
    p.style.setProperty('--rule-x', String(cx));
  }, [on]);
  // The scale runs from the lowest value or zero to the highest or zero, in round steps.
  const lo = Math.min(0, ...v);
  const hi = Math.max(0, ...v);
  const step = niceStep((hi - lo || 1) / 3);
  const floor = Math.floor(lo / step) * step;
  const max = Math.max(hi > 0 || lo === 0 ? step : 0, Math.ceil(hi / step) * step);
  const span = max - floor;
  // A place as a share of the plot from its foot; the CSS multiplies it by --size-chart-plot.
  const y = (x: number): number => +((x - floor) / span).toFixed(4);
  const share = (x: number): number => +(Math.abs(x) / span).toFixed(4);
  const grid: number[] = [];
  for (let g = floor; g <= max + step / 2; g += step) grid.push(+g.toFixed(10));
  const every = Math.ceil(n / 3);
  const labels = block.labels ?? [];
  const unit = block.unit ? block.unit.charAt(0).toUpperCase() + block.unit.slice(1) : '';
  const lastValue = v[last] ?? 0;
  return (
    <GroupedList label={`${unit} chart`}>
      <div
        data-slot="post-chart"
        data-no-touch-menu=""
        className={cn('post-chart select-none', at !== null && 'is-scrub')}
        style={{ '--n': n } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          if (at !== null) setAt(barAt(e.clientX));
        }}
        onPointerUp={() => setAt(null)}
        onPointerCancel={() => setAt(null)}
      >
        <div className="post-chart-unit type-footnote text-label-secondary">{unit}</div>
        <div ref={plot} className="post-chart-plot">
          {grid.map((g) => (
            <span key={g} className="post-chart-line" style={{ '--f': y(g) } as CSSProperties}>
              <em className="post-chart-tick">{compact(g)}</em>
            </span>
          ))}
          <div className="post-chart-bars">
            {/* Each bar stands on the zero line (--b) and goes up, or down for a value under zero, by its size (--f). */}
            {v.map((x, i) => (
              <i key={i} className={cn('post-chart-bar', i === on && 'is-on', x < 0 && 'is-down')} style={{ '--f': share(x), ...(floor < 0 ? { '--b': y(Math.min(0, x)) } : {}) } as CSSProperties} />
            ))}
          </div>
          <div className={cn('post-chart-rule', on !== last && 'is-moved')} style={{ '--f': y(v[on] ?? lastValue) } as CSSProperties} />
          <div ref={call} className={cn('post-chart-call', on !== last && 'is-moved')}>
            <b className="type-subheadline-emphasized tabular-nums">{(v[on] ?? lastValue).toLocaleString('en-US')}</b>
            <span className="type-footnote text-label-secondary">{labels[on] ?? ''}</span>
          </div>
        </div>
        <div className="post-chart-axis type-footnote text-label-secondary">
          {v.map((_, i) =>
            i % every === 0 ? (
              <span key={i} style={{ gridColumn: `${i + 1} / span ${Math.min(every, n - i)}` }}>
                {labels[i] ?? ''}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </GroupedList>
  );
}
