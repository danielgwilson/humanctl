import { RunHandoff, type RunHandoffProps } from '../../src/blocks/run-handoff';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// Examples of continuing a run and going offline (run-handoff.png, run-offline.png).
const done = { title: 'The new front page', sub: '14 answered · that finishes this board' };
const next: RunHandoffProps['state'] = { kind: 'next', board: { title: 'App icon directions', hue: 'blue', section: 'Which icon reads as Tidepool?', cards: '27 cards' }, then: 'Then 214 cards on 2 more boards.' };
const more = [{ label: 'See how this board went', onClick: noop }, { label: 'Back to Taste', onClick: noop }];

const entry: CatalogEntry = {
  item: 'run-handoff',
  summary: 'The handoff at the end of a stint of the run across boards: a check and the section just played with what happened in it, then Up next with the next board\'s tile, title, section and cards, what comes after it, Continue, and the ways out. It also says when the server has not answered yet, when there is nothing left, and when the server cannot be reached.',
  props: [
    { name: 'done', type: '{ title, sub }', description: 'The section just played and what happened in it.' },
    { name: 'state', type: 'wait | next | end | offline', description: 'What shows under the heading.' },
    { name: 'main', type: '{ label, onClick, disabled? }', description: 'The filled button: Continue, Try again, Go through the skipped cards, Back to Taste.' },
    { name: 'more', type: '{ label, onClick }[]', description: 'The plain buttons under it.' },
    { name: 'lead', type: '{ label, onClick }[]', description: 'Plain buttons over the main one: See how this board went, when nothing is left anywhere.' },
    { name: 'keyHint', type: 'string', description: 'The main button\'s key, shown with a fine pointer: return.' },
    { name: 'rise', type: 'boolean', description: 'The first draw of this handoff: three beats rise.' },
    { name: 'fill', type: '{ from, ms }', description: 'Open by itself counting down: the button turns plain and a tint fills it.' },
  ],
  usage: '<RunHandoff done={done} state={{ kind: \'next\', board, then }} main={{ label: \'Continue\', onClick: go }} more={[back]} keyHint="return" />',
  states: [
    { id: 'next', title: 'Up next: the next board, its section and cards', frame: 'column', render: () => <RunHandoff done={done} state={next} main={{ label: 'Continue', onClick: noop }} more={more} keyHint="return" /> },
    { id: 'auto', title: 'Open by itself: Continue turns plain and a tint fills it, drawn at the end of its 3 s', frame: 'column', render: () => <RunHandoff done={done} state={next} main={{ label: 'Opening in 1', onClick: noop }} more={more} keyHint="return" fill={{ from: 0.7, ms: 1 }} /> },
    { id: 'wait', title: 'The server has not answered yet', frame: 'column', render: () => <RunHandoff done={{ title: 'Colors', sub: '12 answered' }} state={{ kind: 'wait' }} main={{ label: 'Continue', onClick: noop, disabled: true }} more={[more[1]!]} /> },
    { id: 'skipped', title: 'Skipped cards come back later; a note above the card', frame: 'column', render: () => <RunHandoff done={{ title: 'Colors', sub: '9 answered · 3 skipped, they come back after everything else' }} state={{ ...next, note: 'Hidden boards are locked here, so this run goes on without them.' } as RunHandoffProps['state']} main={{ label: 'Continue', onClick: noop }} more={[more[1]!]} /> },
    { id: 'all-done', title: 'That’s everything, this board finished: See how this board went over Back to Taste', frame: 'column', render: () => <RunHandoff done={done} state={{ kind: 'end', title: 'That’s everything', text: 'No board has a card left to answer.' }} main={{ label: 'Back to Taste', onClick: noop }} more={[]} lead={[more[0]!]} /> },
    { id: 'everything', title: 'That’s everything, with skipped cards still open', frame: 'column', render: () => <RunHandoff done={done} state={{ kind: 'end', title: 'That’s everything', text: '3 cards you skipped are still open.' }} main={{ label: 'Go through the skipped cards', onClick: noop }} more={more} /> },
    { id: 'offline', title: 'Can not reach humanctl', frame: 'column', render: () => <RunHandoff done={{ title: 'Which icon reads as Tidepool?', sub: '27 answered' }} state={{ kind: 'offline' }} main={{ label: 'Try again', onClick: noop }} more={[more[1]!]} /> },
    { id: 'rise', title: 'The first draw: three beats rise', frame: 'column', render: () => <RunHandoff done={done} state={next} main={{ label: 'Continue', onClick: noop }} more={more} rise /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <RunHandoff done={done} state={next} main={{ label: 'Continue', onClick: noop }} more={more} rise />, reducedMotion: true },
    { id: 'focus', title: 'Keyboard focus on Back to Taste', frame: 'column', render: () => <RunHandoff done={done} state={next} main={{ label: 'Continue', onClick: noop }} more={more} />, force: { selector: '[data-slot="run-handoff"] .run-handoff-alt', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/run-handoff.png', 'phone-956-light/run-offline.png'],
};
export default entry;
