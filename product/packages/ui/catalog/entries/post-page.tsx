import { PostPage } from '../../src/blocks/post-page';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'post-page',
  summary: 'A page block: an attached page as one row with the page glyph, its name and a chevron.',
  props: [
    { name: 'block', type: 'PageBlock', description: 'The page, with its title or file name and its URL.' },
    { name: 'onOpenPage', type: '(url) => void', description: 'The row or the thumbnail was tapped.' },
    { name: 'preview', type: 'boolean', description: 'The open post: the page\'s live thumbnail, 220 px, over the row.' },
  ],
  usage: '<PostPage block={block} onOpenPage={view} />',
  states: [
    { id: 'titled', title: 'With a title', frame: 'column', render: () => <div className="px-gutter pb-12"><PostPage block={{ type: 'page', path: 'guide/index.md', url: '#', title: 'Field notes style guide' }} onOpenPage={noop} /></div> },
    { id: 'file-name', title: 'File name only', frame: 'column', render: () => <div className="px-gutter pb-12"><PostPage block={{ type: 'page', path: 'reports/deploy-report.html', url: '#' }} onOpenPage={noop} /></div> },
    { id: 'preview', title: 'On the open post: the live thumbnail over the row', frame: 'column', render: () => <div className="px-gutter pb-12"><PostPage preview block={{ type: 'page', path: 'guide/index.md', url: 'about:blank', title: 'Field notes style guide' }} onOpenPage={noop} /></div> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => <div className="px-gutter pb-12"><PostPage block={{ type: 'page', path: 'guide/index.md', url: '#', title: 'Field notes style guide' }} onOpenPage={noop} /></div>, force: { selector: '[data-slot="list-row"]', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/feed-page-row.png', 'phone-956-light/feed-pages.png'],
};
export default entry;
