import { ProgressBar } from '../../src/ios/progress-bar';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'progress-bar',
  summary: 'Progress as a bar: one segment per step up to 12 with the next one running, one bar past 12, and the board\'s thin line under its bar.',
  props: [
    { name: 'done', type: 'number', description: 'Steps done.' },
    { name: 'total', type: 'number', description: 'Steps in all.' },
    { name: 'label', type: 'string', description: 'What it shows, for assistive tech.' },
    { name: 'variant', type: '"steps" | "board"', description: 'steps for a post; board for the board\'s line.' },
  ],
  usage: '<ProgressBar done={4} total={9} label="4 of 9 formats" />',
  states: [
    { id: 'segments', title: 'Nine steps, four done', frame: 'column', render: () => <div className="px-gutter pb-12"><ProgressBar done={4} total={9} label="4 of 9 formats" /></div> },
    { id: 'meter', title: 'Past twelve steps', frame: 'column', render: () => <div className="px-gutter pb-12"><ProgressBar done={311} total={500} label="311 of 500 photos" /></div> },
    { id: 'reduced-motion', title: 'Reduced motion (the running segment stops)', frame: 'column', reducedMotion: true, render: () => <div className="px-gutter pb-12"><ProgressBar done={4} total={9} label="4 of 9 formats" /></div> },
    { id: 'board', title: 'The board\'s line', frame: 'column', render: () => <div className="py-12"><ProgressBar variant="board" done={10} total={24} label="10 of 24" /></div> },
  ],
  reference: ['phone-956-light/feed-progress.png', 'phone-956-light/feed-meter.png', 'phone-956-light/deck-four.png'],
};
export default entry;
