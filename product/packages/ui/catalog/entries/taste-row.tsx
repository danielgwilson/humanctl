import { TasteRow } from '../../src/blocks/taste-row';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'taste-row',
  summary: 'A row in its own grouped box under the voting days: the "Taste profile" row with its tile, the title, one line with its figure in bold, and a chevron. A tap opens what it names.',
  props: [
    { name: 'title', type: 'string', description: 'What the row opens: "Taste profile".' },
    { name: 'line', type: '{ before, bold?, after? }', description: 'One line, its figure in bold.' },
    { name: 'more', type: 'string[]', description: 'More lines under it, each cut to one line (Up next).' },
    { name: 'mark', type: 'TileMark', description: 'The tile\'s mark: profile, or run for Up next.' },
    { name: 'hue', type: 'TileHue', description: 'The tile\'s color: indigo for the profile, tint for Up next.' },
    { name: 'onOpen', type: '(byKey: boolean) => void', description: 'The row was tapped, or pressed with Enter or Space (byKey), so the screen it opens can fade in place.' },
  ],
  usage: '<TasteRow title="Taste profile" mark="profile" hue="indigo" line={profileLine(profile)} onOpen={openProfile} />',
  states: [
    { id: 'next', title: 'What to expect on the next board', frame: 'column', render: () => <TasteRow title="Taste profile" mark="profile" hue="indigo" line={{ before: 'Next board: about ', bold: '35%', after: ' of predictions should match · no clear change' }} onOpen={noop} /> },
    { id: 'few', title: 'Too few boards for a trend', frame: 'column', render: () => <TasteRow title="Taste profile" mark="profile" hue="indigo" line={{ before: 'Predictions matched ', bold: '41%', after: ' of 212 answers · too few boards for a trend' }} onOpen={noop} /> },
    { id: 'up-next', title: 'Up next: the board, its section, the cards and what comes after', frame: 'column', render: () => <TasteRow title="Up next: Studio homepage" mark="run" hue="tint" line={{ before: 'The new front page' }} more={['14 cards · then 242 on 3 more boards']} onOpen={noop} /> },
    { id: 'plain', title: 'No predictions yet: cards and notes', frame: 'column', render: () => <TasteRow title="Taste profile" mark="profile" hue="indigo" line={{ before: '120 cards · 14 notes' }} onOpen={noop} /> },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: () => <TasteRow title="Taste profile" mark="profile" hue="indigo" line={{ before: 'Next board: about ', bold: '35%', after: ' of predictions should match' }} onOpen={noop} />, force: { selector: '[data-slot="taste-row"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <TasteRow title="Taste profile" mark="profile" hue="indigo" line={{ before: 'Next board: about ', bold: '35%', after: ' of predictions should match' }} onOpen={noop} />, reducedMotion: true },
    { id: 'pressed', title: 'Pressed', frame: 'column', render: () => <TasteRow title="Taste profile" mark="profile" hue="indigo" line={{ before: 'Next board: about ', bold: '35%', after: ' of predictions should match' }} onOpen={noop} />, force: { selector: '[data-slot="taste-row"] button', pseudo: ['active'] } },
  ],
  reference: ['phone-956-light/taste.png'],
};
export default entry;
