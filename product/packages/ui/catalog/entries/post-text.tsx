import { PostText } from '../../src/blocks/post-text';
import type { CatalogEntry } from '../types';

const LONG = 'The fix is merged and the radar loads in 0.4 s on the three test phones. Tonight puts it in front of the 40 testers before the storm on Tuesday. '.repeat(4);

const entry: CatalogEntry = {
  item: 'post-text',
  summary: 'A text block: line breaks kept, web addresses as tint links, **bold** and `code` drawn. Cut at five lines as the feed\'s summary.',
  props: [
    { name: 'block', type: 'TextBlock', description: '{ type: "text", text }.' },
    { name: 'clamp', type: 'boolean', description: 'Cut at five lines (the feed).' },
    { name: 'open', type: 'boolean', description: 'The open post\'s first text, a little further from the title.' },
  ],
  usage: '<PostText block={{ type: "text", text }} clamp />',
  states: [
    { id: 'default', title: 'With a link and code', frame: 'column', render: () => <div className="px-gutter pb-12"><PostText block={{ type: 'text', text: 'Merged in https://github.com/example/tidepool/pull/412 and the `radar` tiles load in **0.4 s**.\nThe old path is gone.' }} /></div> },
    { id: 'markdown', title: 'Markdown: italic, a link, a list, a code block', frame: 'column', render: () => <div className="px-gutter pb-12"><PostText open block={{ type: 'text', text: 'Shorter than draft 1: *voice*, layout and examples. See [the live version](https://example.com/fieldnotes/style).\n\nChanged since draft 1:\n- Dropped the section on tone words.\n- Added the size table.\n\n```\nfieldnotes build --watch\n```' }} /></div> },
    { id: 'clamped', title: 'Cut at five lines', frame: 'column', render: () => <div className="px-gutter pb-12"><PostText clamp block={{ type: 'text', text: LONG }} /></div> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => <div className="px-gutter pb-12"><PostText block={{ type: 'text', text: 'Merged in https://github.com/example/tidepool/pull/412 and the `radar` tiles load in **0.4 s**.\nThe old path is gone.' }} /></div>, force: { selector: '[data-slot="post-text"] a', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/feed-top.png'],
};
export default entry;
