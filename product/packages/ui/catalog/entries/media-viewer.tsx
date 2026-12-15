import { MediaViewer, type ViewerItem } from '../../src/blocks/media-viewer';
import radar from '../fixtures/pictures/radar.png';
import book1 from '../fixtures/pictures/book-1.png';
import book2 from '../fixtures/pictures/book-2.png';
import book3 from '../fixtures/pictures/book-3.png';
import type { CatalogEntry } from '../types';
import { Controlled, noop } from './kit';

// An attached page, served as the server serves one: a sandboxed document of its own.
const PAGE = `data:text/html;charset=utf-8,${encodeURIComponent('<!doctype html><meta name="viewport" content="width=device-width"><body style="font-family:system-ui;margin:1.5em"><h1>Field notes style guide</h1><p>Sentence case for headings. One idea per paragraph. Numbers as digits.</p></body>')}`;
const picture: ViewerItem[] = [{ kind: 'image', url: radar, title: 'The radar screen on a test phone' }];
const page: ViewerItem[] = [{ kind: 'page', url: PAGE, title: 'Field notes style guide' }];
const set: ViewerItem[] = [book1, book2, book3].map((url, i) => ({ kind: 'image', url, title: `Booking step ${i + 1}` }));

const entry: CatalogEntry = {
  item: 'media-viewer',
  summary: 'A picture, a set of pictures or an attached page full screen (lib/hub-viewer-page.ts): Done, the title and Share in the bar, a black ground under a picture, a set paging sideways with dots and, on a laptop, chevrons. A tapped picture grows from its thumbnail; a drag down closes it.',
  props: [
    { name: 'open', type: 'boolean', description: 'Shown; it slides up from the bottom, or grows from `from`.' },
    { name: 'items', type: 'ViewerItem[]', description: 'One page, one picture, or a set of pictures: { kind, url, title }.' },
    { name: 'index', type: 'number', description: 'The item on screen.' },
    { name: 'onIndex', type: '(index) => void', description: 'The set was paged.' },
    { name: 'onClose', type: '() => void', description: 'Done, Escape or a drag past 120 px; a picture has flown back first.' },
    { name: 'onShare', type: '(item) => void', description: 'Share at the top right; left out, no Share.' },
    { name: 'from', type: 'HTMLImageElement | null', description: 'The tapped thumbnail it grows from and flies back to.' },
    { name: 'contained', type: 'boolean', description: 'Fill the parent (the catalog).' },
    { name: 'layer', type: '(img) => ReactNode', description: 'Drawn over a single picture: a board card\'s pins (board-zoom-pins).' },
  ],
  usage: '<MediaViewer open={Boolean(view)} items={view?.items ?? []} index={view?.index ?? 0} onIndex={page} onClose={close} onShare={share} from={view?.from} />',
  states: [
    { id: 'picture', title: 'A picture', frame: 'screen', render: () => <MediaViewer contained open items={picture} index={0} onClose={noop} onShare={noop} /> },
    { id: 'page', title: 'An attached page', frame: 'screen', render: () => <MediaViewer contained open items={page} index={0} onClose={noop} onShare={noop} /> },
    {
      id: 'set',
      title: 'A set of three, on the second',
      frame: 'screen',
      render: () => <Controlled initial={1}>{(i, setI) => <MediaViewer contained open items={set} index={i} onIndex={setI} onClose={noop} onShare={noop} />}</Controlled>,
    },
    { id: 'no-share', title: 'Without Share (a board card)', frame: 'screen', render: () => <MediaViewer contained open items={picture} index={0} onClose={noop} /> },
    { id: 'focus-keys', title: 'Keyboard focus on Done', frame: 'screen', render: () => <MediaViewer contained open items={page} index={0} onClose={noop} onShare={noop} />, force: { selector: '.viewer-done', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <MediaViewer contained open items={picture} index={0} onClose={noop} onShare={noop} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/viewer-markdown.png', 'phone-956-light/viewer-image-set.png', 'phone-956-light/item-page.png'],
};
export default entry;
