import { IconButton } from '../../src/primitives/icon-button';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const row = (
  <div className="flex items-center gap-16 p-gutter">
    <IconButton variant="header" glyph="eyeOff" label="Show hidden" dot onClick={noop} />
    <IconButton variant="header" glyph="eye" label="Hide again" pressed onClick={noop} />
    <IconButton variant="header" glyph="gear" label="Settings" onClick={noop} />
    <IconButton variant="send" glyph="up" label="Send reply" onClick={noop} />
    <IconButton variant="send" glyph="up" label="Send reply" disabled />
    <IconButton variant="voice" glyph="mic" label="Record a voice reply" onClick={noop} />
    <IconButton variant="close" glyph="close" label="Close" onClick={noop} />
    <IconButton variant="plain" glyph="smile" label="React" menu onClick={noop} />
    <IconButton variant="plain" glyph="bookmarkOn" label="Save" pressed onClick={noop} />
    <IconButton variant="bar" glyph="moreRing" label="More actions" menu onClick={noop} />
  </div>
);

const entry: CatalogEntry = {
  item: 'icon-button',
  summary: 'A button that is one glyph: the round header buttons, send, the microphone, the drawer\'s close, a post\'s foot buttons and a bar\'s buttons. Base UI Button.',
  props: [
    { name: 'glyph', type: 'GlyphName', description: 'The glyph.' },
    { name: 'label', type: 'string', description: 'The accessible name.' },
    { name: 'variant', type: '"header" | "send" | "voice" | "close" | "plain" | "bar"', description: 'The button style for this location.' },
    { name: 'pressed', type: 'boolean', description: 'A toggle\'s state; tints a plain button; fills a header button in the hidden color (the eye while hidden things show).' },
    { name: 'disabled', type: 'boolean', description: 'Send dims to 35 percent.' },
    { name: 'dot', type: 'boolean', description: 'The small mark on a header button.' },
    { name: 'menu', type: 'boolean', description: 'The button opens a menu (aria-haspopup).' },
    { name: 'shortcut', type: 'string', description: 'aria-keyshortcuts.' },
    { name: 'title', type: 'string', description: 'A tooltip, such as the shortcut, for a pointer.' },
    { name: 'onClick', type: '() => void', description: 'What it does.' },
  ],
  usage: '<IconButton variant="header" glyph="gear" label="Settings" onClick={openSettings} />',
  states: [
    { id: 'default', title: 'Every variant', frame: 'inline', render: () => row },
    { id: 'pressed', title: 'Pressed', frame: 'inline', render: () => row, force: { selector: '[data-slot="icon-button"]', pseudo: ['active'] } },
    { id: 'focus', title: 'Keyboard focus', frame: 'inline', render: () => row, force: { selector: '[data-slot="icon-button"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => row, reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/item-ask.png', 'phone-956-light/deck-details.png'],
};
export default entry;
