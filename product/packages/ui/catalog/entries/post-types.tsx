import type { ReactElement } from 'react';
import { NEEDS_YOU_TYPES } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';

const TYPES = ['text', 'image', 'images', 'page', 'chart', 'stats', 'check', 'link', 'diff', 'progress', 'choices', 'review', 'blocker', 'question'] as const;
const PART: Record<(typeof TYPES)[number], string> = {
  text: 'post-text', image: 'post-media', images: 'post-media', page: 'post-page', chart: 'post-chart', stats: 'post-stats', check: 'post-rows', link: 'post-rows',
  diff: 'post-diff', progress: 'post-progress', choices: 'answer-buttons', review: 'answer-buttons (AskText)', blocker: 'answer-buttons (AskText)', question: 'answer-buttons (AskText)',
};

function Table(): ReactElement {
  return (
    <dl className="cat-motion-list">
      {TYPES.map((t) => <div key={t}><dt>{t}</dt><dd>{`${PART[t]}${NEEDS_YOU_TYPES.includes(t) ? ' · needs you' : ''}`}</dd></div>)}
    </dl>
  );
}

const entry: CatalogEntry = {
  item: 'post-types',
  summary: 'The post and block types used to render the feed.',
  props: [
    { name: 'Block', type: 'union of 14 block types', description: 'One per block type in the post format.' },
    { name: 'FeedPost', type: 'interface', description: 'A post as the feed draws it: title, blocks, author, time, status and marks.' },
    { name: 'needsYou', type: '(blocks) => boolean', description: 'True when any block is review, blocker, question or choices.' },
  ],
  usage: "import type { FeedPost } from '@humanctl/ui/lib/post-types';",
  states: [{ id: 'blocks', title: 'Block types and the part that draws each', frame: 'inline', render: () => <Table /> }],
  reference: [],
};
export default entry;
