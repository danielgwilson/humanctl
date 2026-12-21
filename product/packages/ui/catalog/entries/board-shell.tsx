import { fourAnswers, pictureStack, statementStack, threeAnswers, wideCapture } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { BoardSlip } from '../../src/blocks/board-slip';
import { BoardScene } from './board-scene';

const entry: CatalogEntry = {
  item: 'board-shell',
  summary: 'The board\'s screen: bar, progress line, card stack, controls and drawer, one column on a phone and a centered column with the details beside it on a laptop.',
  props: [
    { name: 'subject', type: 'string', description: 'Identifies the current board, voter and card so a tap cannot act on a replacement.' },
    { name: 'section', type: 'string', description: 'On a stint of the run across boards: the section under the progress line.' },
    { name: 'talk', type: 'ReactNode', description: 'A TalkReport under the progress line.' },
    { name: 'slip', type: 'ReactNode', description: 'Over the top of the stage: the prediction after an answer (BoardSlip).' },
    { name: 'bar', type: 'ReactNode', description: 'A NavBar variant="board".' },
    { name: 'progress', type: 'ReactNode', description: 'A ProgressBar variant="board".' },
    { name: 'stage', type: 'ReactNode', description: 'A BoardCard.' },
    { name: 'controls', type: 'ReactNode', description: 'BoardControls.' },
    { name: 'details', type: 'ReactNode', description: 'BoardDetails.' },
    { name: 'rail', type: 'ReactNode', description: 'The tab rail from 900 px (a TabBar); the board\'s back item hides there.' },
    { name: 'panelOpen', type: 'boolean', description: 'The details panel is open beside the card.' },
    { name: 'contained', type: 'boolean', description: 'Fill the parent (the catalog).' },
    { name: 'overlay', type: 'ReactNode', description: 'Drawn over the board, fixed to the window: a pin\'s note bar.' },
    { name: 'land', type: 'boolean', description: 'A landscape picture on top: the column grows to show it.' },
  ],
  usage: '<BoardShell bar={<NavBar variant="board" ... />} progress={<ProgressBar variant="board" ... />} stage={<BoardCard ... />} controls={<BoardControls ... />} details={<BoardDetails ... />} />',
  states: [
    { id: 'four', title: 'A statement on a four-answer board', frame: 'screen', render: () => <BoardScene title="Studio homepage" at={10} total={24} cards={statementStack} answers={fourAnswers} last={{ text: 'Up is Love now. Mixed moved down.' }} /> },
    { id: 'picture', title: 'A picture on a three-answer board', frame: 'screen', render: () => <BoardScene title="App icon directions" at={22} total={50} cards={pictureStack} answers={threeAnswers} /> },
    { id: 'slip', title: 'The prediction after an answer, over the next card', frame: 'screen', render: () => <BoardScene title="Studio homepage" at={11} total={24} cards={statementStack.slice(1)} answers={fourAnswers} last={{ text: '#10 · Like' }} slip={<BoardSlip agent="Claude" answer={{ label: 'Love', tone: 'love' }} word="One answer away" why="You liked the plain section headers on the last board." on />} /> },
    { id: 'land', title: 'A laptop capture on top widens the column', frame: 'screen', devices: ['laptop'], render: () => <BoardScene title="Deploy dashboard" at={3} total={14} cards={[wideCapture, ...pictureStack]} answers={threeAnswers} land /> },
    { id: 'stint', title: 'A stint of the run: the section under the progress line', frame: 'screen', render: () => <BoardScene title="Studio homepage" at={0} total={14} cards={statementStack} answers={fourAnswers} section="The new front page" /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <BoardScene title="App icon directions" at={22} total={50} cards={pictureStack} answers={threeAnswers} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-four.png', 'phone-956-light/deck-picture.png', 'laptop-797-light/deck-four.png', 'laptop-797-light/deck-picture.png'],
};
export default entry;
