import { MailboxRow } from '../../src/blocks/mailbox-row';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'mailbox-row',
  summary: 'A single row with an icon, label and chevron opens a related list, as in iOS Mail. The feed ends with a link to Archived.',
  props: [
    { name: 'label', type: 'string', description: 'The place: "Archived".' },
    { name: 'glyph', type: 'GlyphName', description: 'Its glyph: archive.' },
    { name: 'onOpen', type: '() => void', description: 'The row was tapped, or pressed with Enter or Space.' },
  ],
  usage: '<MailboxRow label="Archived" glyph="archive" onOpen={openArchived} />',
  states: [
    { id: 'archived', title: 'Archived, at the end of the feed', frame: 'column', render: () => <MailboxRow label="Archived" glyph="archive" onOpen={noop} /> },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: () => <MailboxRow label="Archived" glyph="archive" onOpen={noop} />, force: { selector: '[data-slot="mailbox-row"] button', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
