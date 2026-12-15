// The grouped box that holds rows, a picture or a figure inside a post: the grouped fill with the control
// radius and squircle corners (lib/hub-page.ts:144 .blk; the board drawer's .blk, board.template.html:832).
import type { ReactElement, ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface GroupedListProps {
  children: ReactNode;
  /** A screen-reader name for the group, when its rows need one. */
  label?: string;
  /** figure for a picture with its rows; div otherwise. */
  as?: 'div' | 'figure';
  /** A box with one control and nothing to clip (a page row): the control's hit area may reach past the box. */
  unclipped?: boolean;
}

export function GroupedList({ children, label, as = 'div', unclipped = false }: GroupedListProps): ReactElement {
  const Tag = as;
  return (
    <Tag data-slot="grouped-list" aria-label={label} className={cn('squircle relative mt-12 rounded-control bg-bg-grouped', !unclipped && 'overflow-hidden')}>
      {children}
    </Tag>
  );
}
