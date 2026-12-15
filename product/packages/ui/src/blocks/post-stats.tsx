// A stats block: up to four figures with a label each, side by side when they fit, two by two when four do
// not, else one column, with hairlines between (lib/hub-blocks-page.ts:37-43, statsHtml :80-85).
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { cn } from '../lib/cn';
import type { StatsBlock } from '../lib/post-types';

export interface PostStatsProps {
  block: StatsBlock;
}

// A figure's width at 20 px semibold, near enough to choose a layout (lib/hub-blocks-page.ts:77).
const figW = (t: string): number => [...t].reduce((w, ch) => w + (ch >= '0' && ch <= '9' ? 12.4 : ' .,:;|/'.includes(ch) ? 6 : 13), 0);

export function columnsFor(items: StatsBlock['items'], width: number): number {
  const n = items.length;
  const need = Math.max(...items.map((x) => figW(x.value))) + 25;
  return n * need <= width ? n : n === 4 && 2 * need <= width ? 2 : 1;
}

export function PostStats({ block }: PostStatsProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(block.items.length);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = (): void => setCols(columnsFor(block.items, el.clientWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [block.items]);
  const n = block.items.length;
  return (
    <GroupedList>
      <div
        ref={ref}
        data-cols={cols}
        data-of={n}
        className="post-stats grid py-12"
        style={{ '--cols': cols } as CSSProperties}
      >
        {block.items.map((x, i) => (
          <div key={i} className={cn('post-stat relative min-w-0 px-12')}>
            <b className="block type-title3 tabular-nums wrap-anywhere">{x.value}</b>
            <span className="block type-footnote text-balance text-label-secondary">{x.label}</span>
          </div>
        ))}
      </div>
    </GroupedList>
  );
}
