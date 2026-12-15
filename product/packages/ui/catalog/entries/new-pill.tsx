import type { ReactElement } from 'react';
import { NewPill } from '../../src/ios/new-pill';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const frame = (el: ReactElement) => <div className="relative h-full min-h-dvh">{el}</div>;

const entry: CatalogEntry = {
  item: 'new-pill',
  summary: 'A pill below the title bar announces new posts while you read further down the feed.',
  props: [
    { name: 'count', type: 'number', description: 'How many posts are held; 0 hides it.' },
    { name: 'onPress', type: '() => void', description: 'Let them in and go to the top.' },
    { name: 'contained', type: 'boolean', description: 'Sit in the parent (the catalog).' },
  ],
  usage: '<NewPill count={held.size} onPress={release} />',
  states: [
    { id: 'one', title: 'One new post', frame: 'screen', render: () => frame(<NewPill contained count={1} onPress={noop} />) },
    { id: 'many', title: 'Three new posts', frame: 'screen', render: () => frame(<NewPill contained count={3} onPress={noop} />) },
    { id: 'hidden', title: 'Nothing held', frame: 'screen', render: () => frame(<NewPill contained count={0} onPress={noop} />) },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'screen', render: () => frame(<NewPill contained count={1} onPress={noop} />), force: { selector: '[data-slot="new-pill"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => frame(<NewPill contained count={1} onPress={noop} />), reducedMotion: true },
  ],
  reference: [],
};
export default entry;
