import { PostStats } from '../../src/blocks/post-stats';
import type { CatalogEntry } from '../types';

const wrap = (items: Array<{ value: string; label: string }>) => () => <div className="px-gutter pb-12"><PostStats block={{ type: 'stats', items }} /></div>;

const entry: CatalogEntry = {
  item: 'post-stats',
  summary: 'A stats block: up to four figures side by side when they fit, two by two when four do not, else one column, with hairlines between.',
  props: [{ name: 'block', type: 'StatsBlock', description: 'One to four { value, label } items.' }],
  usage: '<PostStats block={block} />',
  states: [
    { id: 'two', title: 'Two figures', frame: 'column', render: wrap([{ value: '118', label: 'deploys' }, { value: '+12%', label: 'vs before' }]) },
    { id: 'four', title: 'Four figures', frame: 'column', render: wrap([{ value: '1,204', label: 'links' }, { value: '0', label: 'broken' }, { value: '38 s', label: 'to check' }, { value: '3', label: 'redirects' }]) },
    { id: 'wide-figures', title: 'Four wide figures fall to two by two', frame: 'column', render: wrap([{ value: '$12,480.00', label: 'revenue' }, { value: '$3,120.50', label: 'refunds' }, { value: '1,204 orders', label: 'this month' }, { value: '98.2%', label: 'kept' }]) },
  ],
  reference: ['phone-956-light/feed-stats.png', 'phone-956-light/feed-chart.png'],
};
export default entry;
