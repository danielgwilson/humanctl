// BoardListSkeleton shows grouped preview rows in Taste. BoardCardSkeleton fills a single card space.
// Both use the feed’s shimmer after a 200 ms delay, so fast loads skip the placeholder. The title already
// announces “Loading”, so hide the placeholders from assistive technology.
import type { ReactElement } from 'react';

export interface BoardListSkeletonProps {
  /** How many rows; five by default. */
  rows?: number;
}

export function BoardListSkeleton({ rows = 5 }: BoardListSkeletonProps): ReactElement {
  return (
    <div data-slot="board-list-skeleton" className="board-skeleton" aria-hidden="true">
      <div className="squircle relative mx-gutter mt-8 overflow-hidden rounded-control bg-bg-grouped">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="board-skeleton-row">
            <i className="board-skeleton-tile" />
            <div>
              <i className="board-skeleton-a" />
              <i className="board-skeleton-b" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The card's box in the board's stage: the same inset and radius as the card, with a picture area and two text lines. */
export function BoardCardSkeleton(): ReactElement {
  return (
    <div data-slot="board-skeleton" className="board-stage board-skeleton" aria-hidden="true">
      <div className="board-skeleton-card">
        <i className="board-skeleton-picture" />
        <i className="board-skeleton-c" />
        <i className="board-skeleton-d" />
      </div>
    </div>
  );
}
