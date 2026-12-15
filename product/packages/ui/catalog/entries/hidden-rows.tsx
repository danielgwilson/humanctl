import { HiddenRows } from '../../src/blocks/hidden-rows';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'hidden-rows',
  summary: 'At the end of an open post: Hide post (or Unhide post) and Hide everything from its project (or Stop hiding), in one grouped box, and a line that says hidden things are listed on Taste.',
  props: [
    { name: 'hidden', type: 'boolean', description: 'The post is hidden now: the first row reads Unhide post.' },
    { name: 'project', type: 'string', description: 'The project the page shows for the post; no second row without one.' },
    { name: 'projectHidden', type: 'boolean', description: 'A rule hides the project now: Stop hiding everything from it.' },
    { name: 'onItem', type: '() => void', description: 'Hide or unhide the post.' },
    { name: 'onProject', type: '() => void', description: 'Hide or stop hiding the project.' },
  ],
  usage: '<HiddenRows hidden={post.hidden} project="orchard" onItem={toggleItem} onProject={toggleProject} />',
  states: [
    { id: 'shown', title: 'A post that is not hidden', frame: 'column', render: () => <div className="px-gutter pb-12"><HiddenRows hidden={false} project="orchard" onItem={noop} onProject={noop} /></div> },
    { id: 'hidden', title: 'A hidden post from a hidden project', frame: 'column', render: () => <div className="px-gutter pb-12"><HiddenRows hidden project="fundraise" projectHidden onItem={noop} onProject={noop} /></div> },
    { id: 'no-project', title: 'A post with no project', frame: 'column', render: () => <div className="px-gutter pb-12"><HiddenRows hidden={false} onItem={noop} /></div> },
    { id: 'pressed', title: 'A row pressed', frame: 'column', render: () => <div className="px-gutter pb-12"><HiddenRows hidden={false} project="orchard" onItem={noop} onProject={noop} /></div>, force: { selector: '[data-slot="hidden-rows"] button', pseudo: ['active'] } },
    { id: 'focus', title: 'Keyboard focus on a row', frame: 'column', render: () => <div className="px-gutter pb-12"><HiddenRows hidden={false} project="orchard" onItem={noop} onProject={noop} /></div>, force: { selector: '[data-slot="hidden-rows"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className="px-gutter pb-12"><HiddenRows hidden={false} project="orchard" onItem={noop} onProject={noop} /></div>, reducedMotion: true },
  ],
  reference: ['phone-956-light/item-details-hide.png'],
};
export default entry;
