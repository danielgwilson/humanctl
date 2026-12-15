// An iOS Mail-style row links to another list using an icon, label and chevron. The feed ends with Archived.
import type { ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { ListRowButton } from '../ios/list-row';
import type { GlyphName } from '../icons/glyphs';

export interface MailboxRowProps {
  label: string;
  glyph: GlyphName;
  onOpen: () => void;
}

export function MailboxRow({ label, glyph, onOpen }: MailboxRowProps): ReactElement {
  return (
    <div data-slot="mailbox-row" className="mx-gutter mb-8">
      {/* Alone in its box: 44 px tall to a finger where 40 are drawn, so the box does not clip its reach. */}
      <GroupedList unclipped>
        <ListRowButton label={label} glyph={glyph} onClick={onOpen} alone />
      </GroupedList>
    </div>
  );
}
