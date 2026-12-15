import { SelectBar } from '../../src/blocks/select-bar';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'select-bar',
  summary: 'The bar at the foot of the feed while posts are selected: how many are chosen, Select all or Select none, and Read, Unread, Archive and Cancel. It takes the tab bar\'s place. With nothing chosen the three actions are dimmed.',
  props: [
    { name: 'count', type: 'number', description: 'Posts chosen.' },
    { name: 'total', type: 'number', description: 'Rows Select all would choose.' },
    { name: 'onAll', type: '() => void', description: 'Select all.' },
    { name: 'onNone', type: '() => void', description: 'Select none, shown once every row is chosen.' },
    { name: 'onRead', type: '() => void', description: 'Mark the chosen posts read.' },
    { name: 'onUnread', type: '() => void', description: 'Mark the chosen posts unread.' },
    { name: 'onArchive', type: '() => void', description: 'Archive the chosen posts.' },
    { name: 'onCancel', type: '() => void', description: 'Leaves select mode.' },
    { name: 'busy', type: 'boolean', description: 'An action is on its way: the three actions wait.' },
  ],
  usage: '<SelectBar count={n} total={rows.length} onAll={all} onNone={none} onRead={read} onUnread={unread} onArchive={archive} onCancel={cancel} />',
  states: [
    { id: 'default', title: 'Three chosen', frame: 'screen', render: () => <SelectBar count={3} total={12} onAll={noop} onNone={noop} onRead={noop} onUnread={noop} onArchive={noop} onCancel={noop} /> },
    { id: 'empty', title: 'Nothing chosen', frame: 'screen', render: () => <SelectBar count={0} total={12} onAll={noop} onNone={noop} onRead={noop} onUnread={noop} onArchive={noop} onCancel={noop} /> },
    { id: 'all', title: 'Every row chosen', frame: 'screen', render: () => <SelectBar count={12} total={12} onAll={noop} onNone={noop} onRead={noop} onUnread={noop} onArchive={noop} onCancel={noop} /> },
    { id: 'focus', title: 'Keyboard focus on Archive', frame: 'screen', render: () => <SelectBar count={3} total={12} onAll={noop} onNone={noop} onRead={noop} onUnread={noop} onArchive={noop} onCancel={noop} />, force: { selector: '[data-slot="select-bar"] .select-bar-actions button:nth-child(3)', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
