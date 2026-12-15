// When no cached feed is available, fade in shimmering rows after 200 ms to avoid flashing on fast loads.
// Hide the placeholders from assistive technology because the title already announces “Loading”.
import type { ReactElement } from 'react';

function Row({ media = false }: { media?: boolean }): ReactElement {
  return (
    <div className="feed-skeleton-row">
      <i className="feed-skeleton-tile" />
      <div>
        <i className="feed-skeleton-a" />
        <i className="feed-skeleton-b" />
        <i className="feed-skeleton-c" />
        <i className="feed-skeleton-d" />
        {media ? <i className="feed-skeleton-m" /> : null}
      </div>
    </div>
  );
}

export interface FeedSkeletonProps {
  /** How many rows: today's four by default; the second carries a picture (lib/hub-load-page.ts:102). */
  rows?: number;
}

export function FeedSkeleton({ rows = 4 }: FeedSkeletonProps): ReactElement {
  return (
    <div data-slot="feed-skeleton" className="feed-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => <Row key={i} media={i === 1} />)}
    </div>
  );
}
