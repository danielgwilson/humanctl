import { NavBar, NavBarTextButton } from '../../src/ios/nav-bar';
import { IconButton } from '../../src/primitives/icon-button';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const postBar = (
  <NavBar
    title="Ask"
    back={{ label: 'Feed', onClick: noop }}
    hairline
    actions={
      <>
        <IconButton variant="bar" glyph="bookmark" label="Save" onClick={noop} />
        <IconButton variant="bar" glyph="moreRing" label="More actions" menu onClick={noop} />
      </>
    }
  />
);

const boardBar = (
  <NavBar
    variant="board"
    title="Studio homepage"
    count="10 / 24"
    back={{ label: 'Taste', onClick: noop }}
    actions={
      <>
        <IconButton variant="bar" glyph="mic" label="Talk" onClick={noop} />
        <NavBarTextButton label="Results" onClick={noop} />
      </>
    }
  />
);

const entry: CatalogEntry = {
  item: 'nav-bar',
  summary: 'The bar on a pushed screen: back on the left, the title centered while it fits, actions on the right. The open post\'s bar and the board\'s.',
  props: [
    { name: 'title', type: 'string', description: 'The screen\'s name.' },
    { name: 'count', type: 'string', description: 'Quiet words after the title: "10 / 24".' },
    { name: 'countRoll', type: 'boolean', description: 'The count\'s changed digit rolls (the board\'s count).' },
    { name: 'back', type: '{ label, onClick }', description: 'The back item.' },
    { name: 'actions', type: 'ReactNode', description: 'Bar IconButtons and NavBarTextButtons.' },
    { name: 'hairline', type: 'boolean', description: 'A hairline under the bar.' },
    { name: 'variant', type: '"post" | "board"', description: 'board is 52 px tall from 600 px and as wide as the board\'s column.' },
  ],
  usage: '<NavBar title="Ask" back={{ label: "Feed", onClick: close }} hairline actions={<IconButton variant="bar" glyph="bookmark" label="Save" onClick={save} />} />',
  states: [
    { id: 'post', title: 'Open post', frame: 'column', render: () => postBar },
    { id: 'board', title: 'Board', frame: 'column', render: () => boardBar },
    { id: 'long', title: 'A long title is cut', frame: 'column', render: () => <NavBar variant="board" title="The whole kiln homepage, every section and every photo" count="10 / 24" back={{ label: 'Taste', onClick: noop }} actions={<NavBarTextButton label="Results" onClick={noop} />} /> },
    { id: 'back-pressed', title: 'Back pressed', frame: 'column', render: () => postBar, force: { selector: '[data-slot="nav-bar"] button', pseudo: ['active'] } },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => postBar, force: { selector: '[data-slot="nav-bar"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => postBar, reducedMotion: true },
  ],
  reference: ['phone-956-light/item-ask.png', 'phone-956-light/deck-four.png', 'laptop-797-light/item-ask.png', 'laptop-797-light/deck-four.png'],
};
export default entry;
