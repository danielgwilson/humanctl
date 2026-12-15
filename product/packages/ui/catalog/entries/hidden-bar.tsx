import { HiddenBar } from '../../src/blocks/hidden-bar';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'hidden-bar',
  summary: 'The row under the large title while hidden things show: the eye and "Showing hidden" in the hidden color, Hide on the right, one hairline under it.',
  props: [{ name: 'onHide', type: '() => void', description: 'Hide turns hidden things off.' }],
  usage: '<HiddenBar onHide={() => hidden.hide("row")} />',
  states: [
    { id: 'showing', title: 'Showing hidden', frame: 'column', render: () => <HiddenBar onHide={noop} /> },
    { id: 'focus', title: 'Keyboard focus on Hide', frame: 'column', render: () => <HiddenBar onHide={noop} />, force: { selector: '[data-slot="hidden-bar"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <HiddenBar onHide={noop} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/hidden-showing.png', 'laptop-797-light/hidden-showing.png'],
};
export default entry;
