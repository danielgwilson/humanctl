import { AnswerButtons, AskText } from '../../src/blocks/answer-buttons';
import { depositAsk, radarAsk } from '../fixtures/feed';
import type { ChoicesBlock } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const two = radarAsk.blocks.find((b): b is ChoicesBlock => b.type === 'choices');
const three = depositAsk.blocks.find((b): b is ChoicesBlock => b.type === 'choices');
const pad = 'px-gutter pb-12';

// A choices block accepts 1 to 12 options, with up to 120 characters per label and 400 per description.
const long = (lead: string, text: string, n: number): string => `${lead}${Array(4).fill(text).join(' ')}`.slice(0, n);
const LABEL = 'Move the Tuesday wheel class to Thursday evening, send each student a note with a one-tap confirm, and hold seats';
const NOTE = 'No-shows cost two seats last month; a deposit taken at booking and returned at the door covers the clay and keeps the wheel for someone who comes.';
const one: ChoicesBlock = { type: 'choices', question: 'Run the migration on the booking table now?', options: [{ id: 'run', label: 'Run it' }] };
const twelve: ChoicesBlock = {
  type: 'choices',
  question: 'Which change to the wheel classes first?',
  recommended: 'o1',
  options: Array.from({ length: 12 }, (_, i) => ({ id: `o${i + 1}`, label: long(`${i + 1}. `, LABEL, 120), description: long('', NOTE, 400) })),
};

const entry: CatalogEntry = {
  item: 'answer-buttons',
  summary: 'The answer to a choices block: one button per option (1 to 12), two side by side, one or more than two stacked, the recommended one filled. Review, blocker and question blocks have no buttons; AskText draws their words.',
  props: [
    { name: 'block', type: 'ChoicesBlock', description: 'The question and its options.' },
    { name: 'onChoose', type: '(optionId: string) => void', description: 'An option was picked.' },
    { name: 'inStrip', type: 'boolean', description: 'In the answer strip: with descriptions.' },
    { name: 'sending', type: 'boolean', description: 'One gray "Sending" button.' },
  ],
  usage: '<AnswerButtons block={choices} onChoose={answer} />',
  states: [
    { id: 'two', title: 'Two options', frame: 'column', render: () => (two ? <div className={pad}><AnswerButtons block={two} onChoose={noop} /></div> : <i />) },
    { id: 'three-in-strip', title: 'Three options with descriptions', frame: 'column', render: () => (three ? <div className={pad}><AnswerButtons block={three} onChoose={noop} inStrip /></div> : <i />) },
    { id: 'one', title: 'One option', frame: 'column', render: () => <div className={pad}><AnswerButtons block={one} onChoose={noop} /></div> },
    { id: 'twelve-long-in-strip', title: 'Twelve options at the longest label and description', frame: 'column', render: () => <div className={pad}><AnswerButtons block={twelve} onChoose={noop} inStrip /></div> },
    { id: 'sending', title: 'Sending', frame: 'column', render: () => (two ? <div className={pad}><AnswerButtons block={two} onChoose={noop} sending /></div> : <i />) },
    { id: 'blocker', title: 'A blocker\'s words', frame: 'column', render: () => <div className={pad}><AskText block={{ type: 'blocker', text: 'Sign in once and I will pick the file up from Downloads.', unblocks: 'the November import' }} /></div> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => (two ? <div className={pad}><AnswerButtons block={two} onChoose={noop} /></div> : <i />), force: { selector: '[data-slot="answer-buttons"] [data-slot="button"]', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/item-ask.png', 'phone-956-light/feed-blocked-note.png'],
};
export default entry;
