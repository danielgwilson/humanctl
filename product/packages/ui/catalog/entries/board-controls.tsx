import { BoardControls } from '../../src/blocks/board-controls';
import { fourAnswers, paceAnswers, pickAnswers, threeAnswers, threeOnFourAnswers } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'board-controls',
  summary: 'Under the card: the last answer\'s line, the round controls (Rewind, the answers, Skip) and a word under each, with key caps where there is a mouse.',
  props: [
    { name: 'answers', type: 'BoardAnswer[]', description: 'Three or four answers.' },
    { name: 'onAnswer', type: '(dir) => void', description: 'An answer control.' },
    { name: 'onRewind', type: '() => void', description: 'Rewind.' },
    { name: 'onSkip', type: '() => void', description: 'Skip.' },
    { name: 'last', type: '{ text, tone? }', description: 'The line over the controls.' },
    { name: 'drag', type: 'BoardDrag', description: 'The held card\'s state: its control fills in.' },
    { name: 'canRewind', type: 'boolean', description: 'Rewind is off with nothing to go back to.' },
    { name: 'ended', type: 'boolean', description: 'The round is over: only Rewind stays.' },
    { name: 'answered', type: 'boolean', description: 'The arrows browse an answered card. Left never undoes a vote.' },
    { name: 'rewindLabel', type: 'string', description: 'The next history step, if any. Without one, Rewind just goes to the preceding card.' },
  ],
  usage: '<BoardControls answers={answers} onAnswer={answer} onRewind={rewind} onSkip={skip} drag={drag} />',
  states: [
    { id: 'four', title: 'Four answers', frame: 'column', render: () => <BoardControls answers={fourAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: 'Up is Love now. Mixed moved down.' }} /> },
    { id: 'three', title: 'Three answers, last answer said', frame: 'column', render: () => <BoardControls answers={threeAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: '#22 · Love', tone: 'yes' }} /> },
    { id: 'dragging', title: 'A card held toward Like', frame: 'column', render: () => <BoardControls answers={fourAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} drag={{ dir: 'right', progress: 0.6, armed: false }} /> },
    { id: 'armed', title: 'Past the line toward Like', frame: 'column', render: () => <BoardControls answers={fourAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} drag={{ dir: 'right', progress: 1, armed: true }} /> },
    { id: 'three-on-four', title: 'Three answers on a four-answer board: no empty slot', frame: 'column', render: () => <BoardControls answers={threeOnFourAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} /> },
    { id: 'pick', title: 'A or B: the letters in the accent', frame: 'column', render: () => <BoardControls answers={pickAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: '#17 · A', tone: 'pick' }} /> },
    { id: 'pick-words', title: 'Picks with longer words: an arrow toward each side', frame: 'column', render: () => <BoardControls answers={paceAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} /> },
    { id: 'answered', title: 'Browsing an answered card on a fresh opening with no history', frame: 'column', render: () => <BoardControls answers={threeAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: '#22 · Love', tone: 'yes' }} answered /> },
    { id: 'not-saved', title: 'An unsaved vote with a Retry action', frame: 'column', render: () => <BoardControls answers={threeAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: '#22 not saved: the server did not answer', action: { label: 'Retry', onPress: noop } }} /> },
    { id: 'ended', title: 'The round is over: Rewind only', frame: 'column', render: () => <BoardControls answers={threeAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} ended /> },
    { id: 'no-rewind', title: 'Nothing to rewind', frame: 'column', render: () => <BoardControls answers={threeAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} canRewind={false} /> },
    { id: 'pressed', title: 'An answer pressed', frame: 'column', render: () => <BoardControls answers={threeAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} />, force: { selector: '[data-slot="board-controls"] [data-dir="right"]', pseudo: ['active'] } },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => <BoardControls answers={fourAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: 'Up is Love now. Mixed moved down.' }} />, force: { selector: '[data-slot="board-controls"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <BoardControls answers={fourAnswers} onAnswer={noop} onRewind={noop} onSkip={noop} last={{ text: 'Up is Love now. Mixed moved down.' }} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-four.png', 'phone-956-light/deck-picture.png', 'laptop-797-light/deck-four.png'],
};
export default entry;
