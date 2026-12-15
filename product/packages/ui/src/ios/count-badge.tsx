// The red count on a tab (lib/hub-page.ts:237-238 .bdg, laptop :289). The tab bar places it.
import type { ReactElement } from 'react';

export interface CountBadgeProps {
  count: number;
  /** What the count is, for assistive tech: "2 waiting". */
  label: string;
}

export function CountBadge({ count, label }: CountBadgeProps): ReactElement | null {
  if (count <= 0) return null;
  return (
    <b
      data-slot="count-badge"
      aria-label={label}
      className="inline-block h-badge min-w-glyph rounded-segment bg-status-alert px-snug text-center type-badge text-label-on-color tabular-nums"
    >
      {count}
    </b>
  );
}
