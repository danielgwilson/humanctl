import { BoardListSkeleton, BoardCardSkeleton } from '../../src/blocks/board-skeleton';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'board-skeleton',
  summary: 'Loading placeholders fade in after 200 ms and shimmer until the board loads. Taste shows grouped rows, while the board shows a single card. Fast loads skip the placeholders.',
  props: [{ name: 'rows', type: 'number', description: 'BoardListSkeleton only: how many rows; five by default.' }],
  usage: '{!boards && loading ? <BoardListSkeleton /> : null}  /  {!board && loading ? <BoardCardSkeleton /> : null}',
  states: [
    { id: 'list', title: 'Five rows in the Taste box', frame: 'column', render: () => <BoardListSkeleton /> },
    { id: 'card', title: 'The board\'s card box', frame: 'column', render: () => <div style={{ display: 'flex', flexDirection: 'column', height: 480 }}><BoardCardSkeleton /></div> },
    { id: 'reduced-motion', title: 'Reduced motion: no sweep', frame: 'column', render: () => <BoardListSkeleton rows={3} />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
