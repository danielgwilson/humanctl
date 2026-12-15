import { BoardSlip } from '../../src/blocks/board-slip';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'board-slip',
  summary: 'The prediction after an answer, with that setting on: a slip that turns over at the top of the stage with what the agent predicted, in that answer\'s color, how it compares, and its reason. It takes no touch.',
  props: [
    { name: 'agent', type: 'string', description: '"Claude".' },
    { name: 'answer', type: '{ label, tone? }', description: 'The predicted answer.' },
    { name: 'word', type: 'string', description: '"Same as you", "One answer away" or "Missed".' },
    { name: 'why', type: 'string', description: 'The prediction\'s reason, when it has one.' },
    { name: 'more', type: '{ agent, answer, word }[]', description: 'Two or more agents: a line each after the first; no reason then.' },
    { name: 'on', type: 'boolean', description: 'Turned over; false turns it back.' },
  ],
  usage: '<BoardSlip agent="Claude" answer={{ label: \'Love\', tone: \'love\' }} word="Same as you" on={Boolean(slip)} />',
  states: [
    { id: 'same', title: 'Same as you', frame: 'column', render: () => <div className="relative h-note-field"><BoardSlip agent="Claude" answer={{ label: 'Agree', tone: 'yes' }} word="Same as you" on /></div> },
    { id: 'why', title: 'Missed, with its reason', frame: 'column', render: () => <div className="relative h-note-field"><BoardSlip agent="Codex" answer={{ label: 'Dislike', tone: 'no' }} word="Missed" why="The last two boards turned down every dark hero with a photo behind the words." on /></div> },
    { id: 'agents', title: 'Two agents predicted: a line each, no reason', frame: 'column', render: () => <div className="relative h-note-field"><BoardSlip agent="Claude" answer={{ label: 'Agree', tone: 'yes' }} word="Same as you" more={[{ agent: 'Codex', answer: { label: 'Disagree', tone: 'no' }, word: 'Missed' }]} on /></div> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className="relative h-note-field"><BoardSlip agent="Claude" answer={{ label: 'Love', tone: 'love' }} word="One answer away" on /></div>, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
