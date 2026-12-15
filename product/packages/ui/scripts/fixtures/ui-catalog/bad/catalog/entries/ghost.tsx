import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'ghost',
  summary: 'An entry for an item that does not exist.',
  props: [{ name: 'x', type: 'string', description: 'x' }],
  usage: '<Ghost />',
  states: [{ id: 'default', title: 'Default', frame: 'inline', render: () => <i /> }],
  reference: [],
};
export default entry;
