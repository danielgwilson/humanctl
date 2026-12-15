import { BoardEnd, type BoardEndKey, type BoardEndProps, type BoardEndSquare } from '../../src/blocks/board-end';
import type { CatalogEntry } from '../types';
import { noop } from './kit';
import { Demo as StreakDemo, STREAKS, record } from './taste-top';

const back = { label: 'Back to Taste', onClick: noop };

// The reference capture's First-run steps, round 1 (deck-round-done.png): 16 cards, 2 notes, 10 minutes.
const tones: Array<BoardEndSquare['tone']> = ['no', 'yes', 'no', 'yes', 'mixed', 'yes', 'no', 'no', 'yes', 'yes', 'yes', 'yes', 'yes', 'mixed', 'mixed', 'mixed'];
const marks: Array<BoardEndSquare['mark']> = [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, 'far', 'near', 'near', 'near', 'near'];
const squares = (shown: boolean): BoardEndSquare[] => tones.map((tone, i) => ({ tone, title: `#${i + 1}`, ...(shown && marks[i] ? { mark: marks[i] } : {}) }));
const keyWords: BoardEndKey[] = [{ tone: 'yes', word: 'Yes' }, { tone: 'mixed', word: 'Mixed' }, { tone: 'no', word: 'No' }];
const base = (shown: boolean): BoardEndProps => ({
  kicker: 'Round 1 · 16 of 16 answered',
  heading: 'Round 1 is done.',
  stats: [{ label: 'Answered', value: 16, unit: 'of 16' }, { label: 'Notes', value: 2, unit: 'cards' }, { label: 'Minutes', value: 10, unit: 'voting' }],
  grid: { squares: squares(shown), label: '16 of 16 cards answered' },
  legend: shown ? [...keyWords, { tone: null, word: 'Codex one answer away', mark: 'near' }, { tone: null, word: 'Codex further off', mark: 'far' }] : keyWords,
});
const pass = { label: 'One more pass', detail: '4 in the middle with no note', onClick: noop, before: { heading: 'Coming back in one more pass', rows: [{ n: 5, title: 'Import from a spreadsheet', answer: { label: 'Partly', tone: 'mixed' as const } }, { n: 14, title: 'Invite the team on day one', answer: { label: 'Partly', tone: 'mixed' as const } }, { n: 15, title: 'Sample year first', answer: { label: 'Partly', tone: 'mixed' as const } }], more: 1 } };

const entry: CatalogEntry = {
  item: 'board-end',
  summary: 'The end of a board\'s round: a line that counts the answers, the heading, the buttons full width with the first one filled, and after a hairline the board\'s next round with its button.',
  props: [
    { name: 'kicker', type: 'string', description: '"Round 1 · 10 of 10 answered".' },
    { name: 'heading', type: 'string', description: '"That\'s the board.", "Round 1 is done."' },
    { name: 'actions', type: 'BoardEndAction[]', description: 'label, detail, fill, disabled and onClick, in order.' },
    { name: 'next', type: '{ text: string; action: BoardEndAction }', description: 'The next round\'s line and its button.' },
    { name: 'top', type: 'ReactNode', description: 'The compact streak and voting calendar above the round totals.' },
    { name: 'topHold', type: "'loading' | 'gone'", description: 'While loading, reserve space for the hidden top section. If the request fails, gone collapses the space.' },
    { name: 'stats', type: '{ label, value, unit }[]', description: 'Answered, Notes, Minutes; each in its color.' },
    { name: 'grid', type: '{ squares, label }', description: 'The round\'s cards in order, in their answers\' colors, with a mark where a shown prediction missed.' },
    { name: 'legend', type: 'BoardEndKey[]', description: 'The words for the grid\'s colors and marks.' },
    { name: 'predictions', type: '{ title, matched, of, whose, text, note?, rings }', description: 'The predictions once shown: how many matched, the rest, a ring per section.' },
    { name: 'play', type: '{ fill, reveal }', description: 'Plays the fill (first draw) and the reveal (first showing).' },
    { name: 'onTip', type: '() => void', description: 'When a tooltip appears, the parent component sends deck_end_tip once per page.' },
  ],
  usage: '<BoardEnd kicker="24 of 24 answered" heading="That\'s the board." actions={[{ label: \'Back to Taste\', onClick: back }]} />',
  states: [
    { id: 'done', title: 'A board with one round, every card answered', frame: 'column', render: () => <BoardEnd kicker="24 of 24 answered" heading="That’s the board." actions={[back]} /> },
    {
      id: 'next-round',
      title: 'Round 1 done, round 2 offered',
      frame: 'column',
      render: () => <BoardEnd kicker="Round 1 · 12 of 12 answered" heading="Round 1 is done." actions={[back]} next={{ text: 'Round 2 has 12 more cards.', action: { label: 'Start round 2', fill: true, onClick: noop } }} />,
    },
    {
      id: 'opening',
      title: 'Round 2 opening',
      frame: 'column',
      render: () => <BoardEnd kicker="Round 1 · 12 of 12 answered" heading="Round 1 is done." actions={[back]} next={{ text: 'Round 2 has 12 more cards.', action: { label: 'Opening', fill: true, disabled: true, onClick: noop } }} />,
    },
    {
      id: 'sealed',
      title: 'A round with sealed predictions and a pass to take',
      frame: 'column',
      render: () => <BoardEnd {...base(false)} actions={[{ label: 'Show Codex’s predictions', fill: true, onClick: noop, before: { text: 'Codex’s predictions are sealed. Showing them marks each card Codex missed.' } }, pass, back]} />,
    },
    {
      id: 'shown',
      title: 'Predictions shown: the marks, the count, a ring per section',
      frame: 'column',
      render: () => (
        <BoardEnd
          {...base(true)}
          predictions={{ title: 'Codex’s predictions', matched: 11, of: 16, whose: 'your answer', text: 'Of the rest, 4 were one answer away and 1 further off.', note: 'One ring per section. It fills with the share of that section’s cards where Codex’s prediction matched your answer.', rings: [{ label: 'Today', matched: 11, of: 16, hue: 0 }] }}
          actions={[pass, back]}
        />
      ),
    },
    {
      id: 'agents',
      title: 'Two agents predicted: a segment each',
      frame: 'column',
      render: () => (
        <BoardEnd
          {...base(true)}
          predictions={{ title: 'Predictions', matched: 9, of: 16, whose: 'your answer', text: 'Of the rest, 5 were one answer away and 2 further off.', rings: [{ label: 'Today', matched: 9, of: 16, hue: 0 }], agents: { names: ['Claude', 'Codex'], current: 1, onPick: noop } }}
          actions={[pass, back]}
        />
      ),
    },
    {
      id: 'streak',
      title: 'The streak and the voting days above the figures',
      frame: 'column',
      render: () => <BoardEnd {...base(true)} top={<StreakDemo compact streak={STREAKS.voted!} days={record(12, true)} closing={{ from: 11, first: true }} />} predictions={{ title: 'Codex’s predictions', matched: 11, of: 16, whose: 'your answer', text: 'Of the rest, 4 were one answer away and 1 further off.', rings: [{ label: 'Today', matched: 11, of: 16, hue: 0 }] }} actions={[pass, back]} />,
    },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <BoardEnd {...base(true)} play={{ fill: true, reveal: true }} actions={[back]} />, reducedMotion: true },
    { id: 'focus', title: 'Keyboard focus on a button', frame: 'column', render: () => <BoardEnd kicker="24 of 24 answered" heading="That’s the board." actions={[back]} />, force: { selector: '[data-slot="board-end"] button', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/deck-round-done.png', 'phone-956-light/deck-board-done.png', 'laptop-797-light/deck-round-done.png'],
};
export default entry;
