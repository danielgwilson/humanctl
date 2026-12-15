import { FeedSkeleton } from '../../src/blocks/feed-skeleton';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'feed-skeleton',
  summary: "When the device has no cached feed, gray post placeholders fade in after 200 ms. A highlight sweeps across the rows until the feed loads.",
  props: [{ name: 'rows', type: 'number', description: "The number of rows. The default is four, with a picture in the second row." }],
  usage: '{!posts && loading ? <FeedSkeleton /> : null}',
  states: [
    { id: 'default', title: 'Four rows, the second with a picture', frame: 'column', render: () => <FeedSkeleton /> },
    { id: 'reduced-motion', title: 'Reduced motion: no sweep', frame: 'column', render: () => <FeedSkeleton />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
