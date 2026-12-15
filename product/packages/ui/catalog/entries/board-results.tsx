import { BoardResults, type BoardResultsProps } from '../../src/blocks/board-results';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const answers: BoardResultsProps['answers'] = {
  heading: 'Round 1 · 15 of 16 answered',
  rows: [
    { id: 'a', n: 1, title: 'A sample year to start from', pins: 0, answer: { label: 'Disagree', tone: 'no' } },
    { id: 'b', n: 2, title: 'Import from a spreadsheet', pins: 2, answer: { label: 'Agree', tone: 'yes' } },
    { id: 'c', n: 3, title: 'Invite the team on day one', pins: 0, answer: { label: 'Partly', tone: 'mixed' } },
    { id: 'd', n: 4, title: 'Name the first report before any data arrives', pins: 0, answer: null },
  ],
};
const base = { open: true, onClose: noop, onSegment: noop, onJump: noop, contained: true, answers, predictionsLabel: 'Codex’s predictions' } as const;

const entry: CatalogEntry = {
  item: 'board-results',
  summary: 'Results pushed over the board: your answers and the agent\'s predictions as two segments, a row per card in order that puts the card back on top. Predictions stay sealed until shown.',
  props: [
    { name: 'open', type: 'boolean', description: 'Pushed in.' },
    { name: 'onClose', type: '() => void', description: 'Cards, the way back.' },
    { name: 'segment', type: '"answers" | "calls"', description: 'Which segment shows.' },
    { name: 'each', type: '{ on, onChange, text }', description: 'Under the predictions: the switch that shows each prediction after its answer (off by default).' },
    { name: 'onSegment', type: '(s) => void', description: 'A segment picked.' },
    { name: 'predictionsLabel', type: 'string | null', description: '"Claude\'s predictions", or null with none on the round.' },
    { name: 'answers', type: '{ heading, rows }', description: 'Each card: number, title, pins, its answer.' },
    { name: 'calls', type: 'sealed | { figures, rows, agent }', description: 'Sealed predictions with a reveal button, or predictions compared with your answers.' },
    { name: 'onJump', type: '(id) => void', description: 'A row tapped: that card goes on top.' },
    { name: 'contained', type: 'boolean', description: 'Fill the parent (the catalog).' },
  ],
  usage: '<BoardResults open={open} onClose={close} segment={seg} onSegment={setSeg} predictionsLabel="Claude’s predictions" answers={answers} calls={calls} onJump={jump} />',
  states: [
    { id: 'answers', title: 'Your answers', frame: 'screen', render: () => <BoardResults {...base} segment="answers" /> },
    { id: 'sealed', title: 'The predictions, sealed', frame: 'screen', render: () => <BoardResults {...base} segment="calls" calls={{ sealed: true, text: 'Codex predicted the answers before you voted. They stay sealed until you show them.', button: 'Show Codex’s predictions', onShow: noop }} /> },
    {
      id: 'shown',
      title: 'Predictions compared with your answers',
      frame: 'screen',
      render: () => (
        <BoardResults
          {...base}
          segment="calls"
          calls={{
            sealed: false,
            agent: 'Codex',
            figures: [{ value: '67%', words: 'same as Codex' }, { value: '100%', words: 'same or one answer away' }, { value: '3', words: 'answered cards with a prediction' }],
            rows: [
              { id: 'a', n: 1, title: 'A sample year to start from', you: { label: 'Disagree', tone: 'no' }, agentAnswer: { label: 'Disagree', tone: 'no' }, same: true },
              { id: 'b', n: 2, title: 'Import from a spreadsheet', you: { label: 'Agree', tone: 'yes' }, agentAnswer: { label: 'Partly', tone: 'mixed' }, same: false, why: 'Most teams start from last year’s sheet.' },
            ],
          }}
        />
      ),
    },
    { id: 'each', title: 'The predictions, sealed, with the switch for each answer', frame: 'screen', render: () => <BoardResults {...base} segment="calls" calls={{ sealed: true, text: 'Codex predicted the answers before you voted. They stay sealed until you show them.', button: 'Show Codex’s predictions', onShow: noop }} each={{ on: false, onChange: noop, text: 'Off, Codex’s predictions stay sealed until you show them. On, each one turns over after your answer; seeing them can sway the answers that follow, so those votes are marked.' }} /> },
    {
      id: 'agents',
      title: 'Two agents’ predictions below your answer',
      frame: 'screen',
      render: () => (
        <BoardResults
          {...base}
          segment="calls"
          predictionsLabel="Predictions"
          calls={{
            sealed: false,
            agent: 'Claude',
            figures: [{ value: '67%', words: 'same answer as Claude, 2 of 3' }, { value: '33%', words: 'same answer as Codex, 1 of 3' }],
            rows: [
              { id: 'a', n: 1, title: 'A sample year to start from', you: { label: 'Disagree', tone: 'no' }, same: false, agents: [{ name: 'Claude', answer: { label: 'Disagree', tone: 'no' }, same: true }, { name: 'Codex', answer: { label: 'Partly', tone: 'mixed' }, same: false, why: 'A year of data is a lot to ask on day one.' }] },
              { id: 'b', n: 2, title: 'Import from a spreadsheet', you: { label: 'Agree', tone: 'yes' }, same: false, agents: [{ name: 'Claude', answer: { label: 'Agree', tone: 'yes' }, same: true, why: 'Most teams start from last year’s sheet.' }, { name: 'Codex', answer: { label: 'Agree', tone: 'yes' }, same: true }] },
            ],
          }}
        />
      ),
    },
    { id: 'no-predictions', title: 'A round with no predictions: no segments', frame: 'screen', render: () => <BoardResults {...base} predictionsLabel={null} segment="answers" /> },
    { id: 'focus', title: 'Keyboard focus on a row', frame: 'screen', render: () => <BoardResults {...base} segment="answers" />, force: { selector: '[data-slot="board-results"] .board-results-row', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <BoardResults {...base} segment="answers" />, reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-results.png', 'phone-956-light/deck-results-predictions.png', 'phone-956-light/deck-results-shown.png'],
};
export default entry;
