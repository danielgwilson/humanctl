import type { ReactNode } from 'react';
import { GroupedList } from '../../src/ios/grouped-list';
import { ListRow, ListRowButton, ListRowLink } from '../../src/ios/list-row';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const wrap = (children: ReactNode) => <div className="px-gutter pb-12">{children}</div>;

const entry: CatalogEntry = {
  item: 'list-row',
  summary: 'A row in a grouped box: a key and its value, a link, or a page to open. Rows after the first get a hairline from the row inset.',
  props: [
    { name: 'label', type: 'string', description: 'The key, or the page\'s name.' },
    { name: 'value', type: 'ReactNode', description: 'The value on the right; a ListRowLink for a link.' },
    { name: 'valueText', type: 'string', description: 'The value\'s words when value is not a string, so the row can tell whether key and value fit one line; past that the key stacks over the value.' },
    { name: 'tall', type: 'boolean', description: 'Long values wrap and the row aligns to the top.' },
    { name: 'glyph', type: 'GlyphName', description: 'ListRowButton: the glyph before the name.' },
    { name: 'onClick', type: '() => void', description: 'ListRowButton: open it.' },
    { name: 'alone', type: 'boolean', description: 'ListRowButton: the only row in its box, rounded with it and 44 px tall to a finger.' },
    { name: 'href', type: 'string', description: 'ListRowLink: where it goes.' },
  ],
  usage: '<ListRow label="unit tests" value="212 pass, 0 fail" />\n<ListRowButton glyph="page" label="Style guide" onClick={open} />',
  states: [
    { id: 'fact', title: 'Fact', frame: 'column', render: () => wrap(<GroupedList><ListRow label="link check" value="0 broken of 1,204" /></GroupedList>) },
    { id: 'link', title: 'Link', frame: 'column', render: () => wrap(<GroupedList><ListRow label="Published copy" value={<ListRowLink href="https://fieldnotes.example/guide">fieldnotes.example</ListRowLink>} /></GroupedList>) },
    { id: 'page', title: 'Page to open', frame: 'column', render: () => wrap(<GroupedList unclipped><ListRowButton alone glyph="page" label="Field notes style guide" onClick={noop} /></GroupedList>) },
    { id: 'long', title: 'A long key wraps', frame: 'column', render: () => wrap(<GroupedList><ListRow label="booking test on a phone and a laptop, signed in and signed out, with and without a saved card" value="all 8 pass" /></GroupedList>) },
    { id: 'tall', title: 'Details row', frame: 'column', render: () => wrap(<GroupedList><ListRow tall label="Folder" value="~/code/kiln" /><ListRow tall label="Why the default" value="It cuts no-shows without asking the whole price up front." /></GroupedList>) },
    { id: 'page-focus', title: 'Page row with keyboard focus', frame: 'column', render: () => wrap(<GroupedList unclipped><ListRowButton alone glyph="page" label="Field notes style guide" onClick={noop} /></GroupedList>), force: { selector: '[data-slot="list-row"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => wrap(<GroupedList><ListRow label="link check" value="0 broken of 1,204" /></GroupedList>), reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/feed-page-row.png', 'phone-956-light/feed-done-link.png'],
};
export default entry;
