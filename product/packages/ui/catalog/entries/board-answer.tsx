import type { ReactElement } from 'react';
import { BoardAnswerOverlay } from '../../src/blocks/board-answer';
import { fourAnswers, pickAnswers } from '../fixtures/board';
import type { BoardAnswer, BoardDir } from '../../src/lib/board-types';
import type { CatalogEntry } from '../types';

const card = (dir: BoardDir, p: number, armed: boolean, answers: BoardAnswer[] = fourAnswers): ReactElement => (
  <div className="cat-board-box">
    <div className="board-stage">
      <div className="swipe-card" data-depth="0">
        <BoardAnswerOverlay answers={answers} dir={dir} progress={p} armed={armed} />
      </div>
    </div>
  </div>
);

const entry: CatalogEntry = {
  item: 'board-answer',
  summary: 'The answer said on a held card: the edge washes in its color, a round glyph and the word grow in, and both fill solid at the commit line.',
  props: [
    { name: 'answers', type: 'BoardAnswer[]', description: 'The board\'s answers.' },
    { name: 'dir', type: 'BoardDir | null', description: 'The way the card moves.' },
    { name: 'progress', type: 'number', description: '0 to 1.25 toward the commit line.' },
    { name: 'armed', type: 'boolean', description: 'Past the line.' },
    { name: 'shift', type: '{ x, up, down }', description: 'How far the card moved, so the badge stays in view.' },
  ],
  usage: '<BoardAnswerOverlay answers={answers} dir={drag.dir} progress={drag.progress} armed={drag.armed} />',
  states: [
    { id: 'right-half', title: 'Right, halfway', frame: 'inline', render: () => card('right', 0.5, false) },
    { id: 'left-armed', title: 'Left, armed', frame: 'inline', render: () => card('left', 1.05, true) },
    { id: 'up-armed', title: 'Up, armed', frame: 'inline', render: () => card('up', 1.05, true) },
    { id: 'down-half', title: 'Down, halfway', frame: 'inline', render: () => card('down', 0.6, false) },
    { id: 'pick-armed', title: 'A, armed: the letter in the accent', frame: 'inline', render: () => card('right', 1.05, true, pickAnswers) },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => card('right', 0.5, false), reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-drag-mid.png', 'phone-956-light/deck-avoid.png'],
};
export default entry;
