// A progress block: the percent in large figures, "4 of 9 · formats" beside it, and the bar under them
// (lib/hub-page.ts:160-170 .live, progressHtml :448-454).
import type { ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { ProgressBar } from '../ios/progress-bar';
import type { ProgressBlock } from '../lib/post-types';

export interface PostProgressProps {
  block: ProgressBlock;
}

export function PostProgress({ block }: PostProgressProps): ReactElement {
  const total = Math.max(1, block.total);
  const pct = Math.round((Math.min(block.done, total) / total) * 100);
  const label = `${block.done} of ${block.total}${block.label ? ` · ${block.label}` : ''}`;
  return (
    <GroupedList>
      <div className="p-12">
        <div className="flex items-baseline justify-between gap-12">
          <b className="type-title3 tabular-nums">{`${pct}%`}</b>
          <span className="text-right type-footnote text-label-secondary">{label}</span>
        </div>
        <ProgressBar done={block.done} total={block.total} label={label} />
      </div>
    </GroupedList>
  );
}
