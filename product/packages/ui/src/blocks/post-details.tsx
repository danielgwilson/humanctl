// An open post's Details: a disclosure under the post with what it unblocks, why now, if ignored, why the default,
// and where it came from (machine, kind, repository, session, folder, agent), as today's moreHtml
// (lib/hub-page.ts:252-256, :734-741).
import type { ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';

export interface PostDetailsProps {
  rows: Array<[label: string, value: string]>;
}

export function PostDetails({ rows }: PostDetailsProps): ReactElement {
  return (
    <details data-slot="post-details" className="mt-12">
      <summary className="post-details-summary type-body text-tint-text">Details</summary>
      {rows.length ? (
        <GroupedList>
          {rows.map(([k, v], i) => (
            <div key={`${k}-${i}`} className="post-details-row type-subheadline">
              <span className="post-details-k">{k}</span>
              <span className="post-details-v text-label-secondary">{v}</span>
            </div>
          ))}
        </GroupedList>
      ) : null}
    </details>
  );
}
