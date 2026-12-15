// What a list shows when it has nothing: a grouped box with a bold line and a quiet one
// (lib/hub-page.ts:223-225 .empty, words at :597).
import type { ReactElement } from 'react';

export interface EmptyStateProps {
  title: string;
  detail?: string;
}

export function EmptyState({ title, detail }: EmptyStateProps): ReactElement {
  return (
    <div data-slot="empty-state" role="status" className="squircle mx-gutter mt-8 rounded-control bg-bg-grouped px-16 py-20">
      <b className="block type-headline">{title}</b>
      {detail ? <p className="mt-4 type-subheadline text-label-secondary">{detail}</p> : null}
    </div>
  );
}
