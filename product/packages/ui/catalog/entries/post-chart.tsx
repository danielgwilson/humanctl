import { PostChart } from '../../src/blocks/post-chart';
import { deploysChart } from '../fixtures/feed';
import type { ChartBlock } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';

const chart = deploysChart.blocks.find((b): b is ChartBlock => b.type === 'chart');

const entry: CatalogEntry = {
  item: 'post-chart',
  summary: 'A chart block: bars from zero, round gridlines, the latest bar in the accent with its value called out, and a label under every third bar.',
  props: [{ name: 'block', type: 'ChartBlock', description: 'unit, values (2 to 31) and optional labels.' }],
  usage: '<PostChart block={block} />',
  states: [
    { id: 'two-weeks', title: 'Two weeks of deploys', frame: 'column', render: () => (chart ? <div className="px-gutter pb-12"><PostChart block={chart} /></div> : <i />) },
    { id: 'below-zero', title: 'A change from the day before: drops hang below zero', frame: 'column', render: () => <div className="px-gutter pb-12"><PostChart block={{ type: 'chart', unit: 'errors vs the day before', values: [3, -2, 5, -4, 1, -1, 2], labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] }} /></div> },
    { id: 'thousands', title: 'Large values', frame: 'column', render: () => <div className="px-gutter pb-12"><PostChart block={{ type: 'chart', unit: 'visits', values: [1200, 3400, 2800, 5100, 4600, 6900], labels: ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'] }} /></div> },
  ],
  reference: ['phone-956-light/feed-chart.png'],
};
export default entry;
