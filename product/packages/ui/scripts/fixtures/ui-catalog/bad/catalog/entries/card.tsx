// An entry with an empty summary, a wrong prop, a missing prop and broken states.
import { Card } from '../../src/blocks/card';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'card',
  summary: '',
  props: [
    { name: 'title', type: 'string', description: 'The title.' },
    { name: 'colour', type: 'string', description: 'Not a prop.' },
  ],
  usage: '<Card title="x" />',
  states: [
    { id: 'Bad Id', title: 'Bad', frame: 'window', devices: ['tv'], force: { selector: '', pseudo: ['pressed'] } },
    { id: 'Bad Id', title: '', frame: 'column', render: () => <Card title="x" /> },
  ],
  reference: [],
};
export default entry;
