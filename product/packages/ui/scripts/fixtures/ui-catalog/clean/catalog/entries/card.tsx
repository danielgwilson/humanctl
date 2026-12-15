import { Card } from '../../src/blocks/card';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'card',
  summary: 'A card with a title.',
  props: [
    { name: 'title', type: 'string', description: 'The title.' },
    { name: 'tone', type: '"plain" | "tint"', description: 'The ground.' },
  ],
  usage: '<Card title="Sunday" />',
  states: [
    { id: 'default', title: 'Default', frame: 'column', render: () => <Card title="Sunday" /> },
    { id: 'focus', title: 'Focus', frame: 'inline', devices: ['laptop'], render: () => <Card title="Sunday" />, force: { selector: 'article', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', devices: ['tablet'], reducedMotion: true, render: () => <Card title="Sunday" /> },
  ],
  reference: ['phone-956-light/feed-top.png'],
};
export default entry;
