// Check and link blocks: a key and its value in a grouped box (lib/hub-page.ts:149-155 .row, factRows :440-446).
// A link shows its label and its host in the accent. A blocker's "Unblocks" line is drawn the same way.
import type { ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { ListRow, ListRowLink } from '../ios/list-row';
import type { CheckBlock, LinkBlock } from '../lib/post-types';

export interface PostRowsProps {
  /** Consecutive check and link blocks share one box. */
  blocks: Array<CheckBlock | LinkBlock>;
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function PostRows({ blocks }: PostRowsProps): ReactElement {
  return (
    <GroupedList>
      {blocks.map((b, i) =>
        b.type === 'check' ? (
          <ListRow key={i} label={b.what} value={b.result} />
        ) : (
          <ListRow key={i} label={b.label ?? 'Link'} valueText={host(b.url)} value={<ListRowLink href={b.url}>{host(b.url)}</ListRowLink>} />
        ),
      )}
    </GroupedList>
  );
}
