// While search or a filter is active, show All, Needs you with a count, Saved and Pinned above the results.
// The line below includes the query, result count and Show all action. Tapping a scope preserves focus in
// the search field so the keyboard stays open.
import type { ReactElement } from 'react';
import { SegmentedControl, type Segment } from '../primitives/segmented-control';
import { Pressable } from '../primitives/pressable';

export interface SearchStatus {
  /** The words searched for, as typed; left out when only a scope narrows the list. */
  term?: string;
  /** How many posts are shown. */
  shown: number;
  /** "saved", "pinned" or "archived" when that scope is on: "3 saved posts". */
  scope?: 'saved' | 'pinned' | 'archived';
  /** Every post in the feed. */
  total: number;
  /** Ends the search and its scope. */
  onShowAll: () => void;
}

export interface SearchScopesProps {
  segments: Segment[];
  value: string;
  onChange: (id: string) => void;
  /** The line under the scopes, while words or Saved or Pinned narrow the list. */
  status?: SearchStatus;
}

export function SearchScopes({ segments, value, onChange, status }: SearchScopesProps): ReactElement {
  const head = status ? `${status.term ? `“${status.term}” · ` : ''}${status.shown}${status.scope ? ` ${status.scope}` : ''} ${status.shown === 1 ? 'post' : 'posts'} · ` : '';
  return (
    <div data-slot="search-scopes" onMouseDown={(e) => e.preventDefault()}>
      <SegmentedControl label="Search in" segments={segments} value={value} onChange={onChange} />
      {status ? (
        <p role="status" className="mt-8 type-footnote-emphasized text-label-secondary tabular-nums">
          {head}
          <Pressable type="button" onClick={status.onShowAll} className="search-scopes-all relative text-tint-text pointer-hover:opacity-(--number-hover-dim)">
            {`Show all ${status.total}`}
          </Pressable>
        </p>
      ) : null}
    </div>
  );
}
