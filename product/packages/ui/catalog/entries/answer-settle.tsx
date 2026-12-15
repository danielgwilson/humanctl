import type { ReactElement } from 'react';
import { AnswerSettle } from '../../src/blocks/answer-settle';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const block = { type: 'choices' as const, question: 'Ship it tonight?', options: [{ id: 'yes', label: 'Ship it' }, { id: 'no', label: 'Wait' }] };
const wrap = (el: ReactElement) => <div className="px-gutter pb-12">{el}</div>;

const entry: CatalogEntry = {
  item: 'answer-settle',
  summary: "The selected answer expands across the row as the other option folds away. Once the server confirms the answer, the row shows “You chose Ship it” with a check mark. These examples show the resting states. The page’s end-to-end test covers the animation.",
  props: [
    { name: 'block', type: 'ChoicesBlock', description: 'The choices block being answered.' },
    { name: 'chosen', type: 'string', description: 'The tapped option.' },
    { name: 'landed', type: 'boolean | null', description: 'null on the way; true once the server holds the answer; false when it was refused.' },
    { name: 'onDone', type: '() => void', description: 'The motion has played, or the answer was refused.' },
    { name: 'still', type: 'boolean', description: 'Drawn at rest with no motion (the catalog).' },
  ],
  usage: '<PostCard post={post} settling={{ chosen, landed, onDone }} /> draws it in place of the buttons.',
  states: [
    { id: 'held', title: 'On its way: the tapped button holds the row', frame: 'column', render: () => wrap(<AnswerSettle still block={block} chosen="yes" landed={null} onDone={noop} />) },
    { id: 'landed', title: 'Landed: the settled line', frame: 'column', render: () => wrap(<AnswerSettle still block={block} chosen="no" landed onDone={noop} />) },
    { id: 'reduced-motion', title: 'Reduced motion: the page shows Sending instead and draws no settle', frame: 'column', render: () => wrap(<AnswerSettle still block={block} chosen="no" landed onDone={noop} />), reducedMotion: true },
  ],
  reference: [],
};
export default entry;
