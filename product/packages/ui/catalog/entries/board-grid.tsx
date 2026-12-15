import { useState, type ReactElement } from 'react';
import { BoardGrid, type BoardGridFilters, type BoardGridView, type GridCard, type GridTone } from '../../src/blocks/board-grid';
import type { BoardCardData, BoardTone } from '../../src/lib/board-types';
import { buttonWords, cloudPair, cloudThree, giftCards, classCalendar, paletteCard, teacherBios } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// Sample app icon grid using the data format from packages/board/src/grid.ts (grid-50.png).
const LOOK = [{ value: 'love', label: 'Love', tone: 'love' as BoardTone, key: 1 }, { value: 'maybe', label: 'Maybe', tone: 'mixed' as BoardTone, key: 2 }, { value: 'no', label: 'No', tone: 'no' as BoardTone, key: 3 }];
const AGREE = [{ value: 'agree', label: 'Agree', tone: 'yes' as BoardTone, key: 1 }, { value: 'partly', label: 'Partly', tone: 'mixed' as BoardTone, key: 2 }, { value: 'disagree', label: 'Disagree', tone: 'no' as BoardTone, key: 3 }];
const PICK = [{ value: 'a', label: 'A', tone: 'pick' as BoardTone, key: 1 }, { value: 'both', label: 'Both or neither', tone: 'mixed' as BoardTone, key: 2 }, { value: 'b', label: 'B', tone: 'pick' as BoardTone, key: 3 }];
const VOTED: Array<string | null> = ['maybe', 'maybe', 'no', 'no', 'maybe', 'love', 'maybe', 'love', 'love', null];
const NOTES: Record<number, string> = { 2: '“This one, without the border.”', 3: '“Reads well on a phone.”' };
const chipOf = (v: string | null, set: typeof LOOK): GridCard['chip'] => { const a = set.find((x) => x.value === v); return a ? { label: a.label, tone: a.tone } : null; };
const drops: GridCard[] = VOTED.map((v, i) => {
  const face: BoardCardData = { ...cloudThree, id: `drop-${i + 1}`, n: i + 1, title: `Drop ${i + 1}` };
  return { id: face.id, n: i + 1, face, chip: chipOf(v, LOOK), answers: LOOK, vote: v, ...(NOTES[i + 1] ? { note: NOTES[i + 1] } : {}) };
});
const claims: GridCard[] = [giftCards, classCalendar, teacherBios].map((f, i) => ({ id: f.id, n: 30 + i, face: f, chip: i === 0 ? chipOf('agree', AGREE) : null, answers: AGREE, vote: i === 0 ? 'agree' : null, ...(i === 0 ? { call: { text: 'Claude: Agree (same)', hit: true } } : {}) }));
const mixed: GridCard[] = [
  { id: buttonWords.id, n: 40, face: buttonWords, chip: null, answers: PICK, vote: null },
  { id: cloudPair.id, n: 41, face: cloudPair, chip: chipOf('a', PICK), answers: PICK, vote: 'a', round: 'Round 2' },
  { id: paletteCard.id, n: 42, face: paletteCard, chip: null, answers: LOOK, vote: null },
  { id: 'ph-1', n: null, face: null, placeholder: { label: 'Coming tomorrow', title: 'Two more wave sketches' }, chip: null, answers: [], vote: null },
];

// The Avoid family keeps its specified tone so “Yes, avoid it” appears red on the chip and pressed button.
const AVOID = [{ value: 'avoid', label: 'Yes, avoid it', tone: 'avoid' as GridTone, key: 1 }, { value: 'unsure', label: 'Unsure', tone: 'mixed' as GridTone, key: 2 }, { value: 'fine', label: 'No, it’s fine', tone: 'no' as GridTone, key: 3 }];
const avoids: GridCard[] = (['avoid', 'fine'] as const).map((v, i) => {
  const face: BoardCardData = { ...cloudThree, id: `anti-${i + 1}`, n: 60 + i, title: `Anti-example ${i + 1}` };
  const a = AVOID.find((x) => x.value === v)!;
  return { id: face.id, n: 60 + i, face, chip: { label: a.label, tone: a.tone }, answers: AVOID, vote: v };
});
const avoidView: BoardGridView = {
  title: 'App icon directions',
  progress: { done: 2, total: 2, text: '2 of 2 voted' },
  toc: [{ id: 'avoid', label: 'Avoid', count: '2/2' }],
  judges: [{ value: 'all', label: 'All card types' }],
  rounds: false,
  sections: [{ id: 'avoid', kicker: 'Avoid', title: 'What to stay away from', families: [{ id: 'anti', name: 'Anti-examples', count: '2 of 2 voted', anti: 'Should we avoid this?', wide: false, cards: avoids }] }],
};

const view: BoardGridView = {
  title: 'App icon directions',
  progress: { done: 22, total: 50, text: '22 of 50 voted' },
  toc: [{ id: 'icons', label: 'Icons', count: '22/50' }, { id: 'claims', label: 'Claims', count: '1/3' }, { id: 'more', label: 'More', count: '1/3' }],
  judges: [{ value: 'all', label: 'All card types' }, { value: 'look', label: 'Look cards (46)' }, { value: 'agree', label: 'Statement cards (3)' }, { value: 'fork', label: 'Decision cards (2)' }],
  rounds: true,
  sections: [
    { id: 'icons', kicker: 'Icons', title: 'Which icon reads as Tidepool?', lead: 'Each sketch at home-screen size.', families: [{ id: 'drops', name: 'Drops', count: '9 of 10 voted', why: 'A single drop, the plainest mark.', wide: false, cards: drops }] },
    { id: 'claims', kicker: 'Claims', title: 'What the studio says', families: [{ id: 'claims', name: 'Claims', count: '1 of 3 voted', wide: false, cards: claims }] },
    { id: 'more', kicker: 'More', title: 'Pairs and palettes', families: [{ id: 'more', name: 'Pairs', count: '1 of 3 voted · 1 coming', wide: true, cards: mixed }] },
  ],
};

function Demo({ start = { unrated: false, judge: 'all', allRounds: false }, of = view, banner }: { start?: BoardGridFilters; of?: BoardGridView; banner?: { text: string; action?: { label: string; onPress: () => void } } }): ReactElement {
  const [filters, setFilters] = useState(start);
  return <BoardGrid view={of} filters={filters} onFilters={setFilters} onVote={noop} onOpen={noop} onResults={noop} {...(banner ? { banner } : {})} />;
}

const entry: CatalogEntry = {
  item: 'board-grid',
  summary: 'All cards on a laptop: one sticky row with the board\'s name, the count, a chip per section and the filters; each section and family on a line; tiles with the picture, statement, pair, palette or placeholder, the number with the answer as a colored word, the title, the note, and answer buttons over the picture while the pointer is on the tile.',
  props: [
    { name: 'view', type: 'BoardGridView', description: 'Words and cards from packages/board gridView(board, faces, votes, notes, filters, revealed).' },
    { name: 'filters', type: '{ unrated, judge, allRounds }', description: 'Unrated only, the card type, all rounds.' },
    { name: 'onFilters', type: '(f) => void', description: 'A filter changed.' },
    { name: 'onVote', type: '(cardId, value) => void', description: 'An answer button on a tile.' },
    { name: 'onOpen', type: '(cardId) => void', description: 'A tile\'s picture: open the swipe board at that card.' },
    { name: 'onResults', type: '() => void', description: 'Results in the row.' },
    { name: 'rail', type: 'ReactNode', description: 'The tab rail from 900 px, with All cards\' row.' },
    { name: 'overlay', type: 'ReactNode', description: 'Drawn over the grid: Results, pushed.' },
    { name: 'banner', type: '{ text, action? }', description: 'Show a banner below the bar when votes fail to save, with a Retry saving action.' },
  ],
  usage: '<BoardGrid view={gridView(board, faces, votes, notes, filters, revealed)} filters={filters} onFilters={setFilters} onVote={vote} onOpen={openBoard} onResults={openResults} />',
  states: [
    { id: 'grid', title: 'A board of pictures, claims and pairs', frame: 'screen', render: () => <Demo /> },
    { id: 'unrated', title: 'Unrated only', frame: 'screen', render: () => <Demo start={{ unrated: true, judge: 'all', allRounds: false }} /> },
    { id: 'avoid', title: 'An Avoid card answered: "Yes, avoid it" red, pressed and on its chip', frame: 'screen', render: () => <Demo of={avoidView} /> },
    { id: 'hover', title: 'The pointer on a tile: its answer buttons', frame: 'screen', devices: ['laptop'], render: () => <Demo />, force: { selector: '[data-slot="board-grid"] .board-grid-tile', pseudo: ['hover'] } },
    { id: 'focus', title: 'Keyboard focus on a tile\'s picture', frame: 'screen', render: () => <Demo />, force: { selector: '[data-slot="board-grid"] .board-grid-media', pseudo: ['focus-visible'] } },
    { id: 'not-saving', title: 'Unsaved votes with a Retry saving action', frame: 'screen', render: () => <Demo banner={{ text: 'Not saving to the board (local only). The last save failed (unavailable). Votes are kept in this browser. 1 change is waiting on this device and will save when the board reconnects.', action: { label: 'Retry saving', onPress: noop } }} /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <Demo />, reducedMotion: true },
  ],
  reference: ['laptop-797-light/grid-50.png', 'laptop-797-light/grid-kinds.png'],
};
export default entry;
