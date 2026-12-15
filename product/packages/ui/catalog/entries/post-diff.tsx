import { PostDiff } from '../../src/blocks/post-diff';
import { SERVINGS_DIFF } from '../fixtures/feed';
import type { CatalogEntry } from '../types';

const ONE = `diff --git a/src/radar.ts b/src/radar.ts
--- a/src/radar.ts
+++ b/src/radar.ts
@@ -3,3 +3,3 @@ export const TILE_TTL = 60;
 export const ZOOM = 6;
-export const PREFETCH = false;
+export const PREFETCH = true;
 export const MAX_TILES = 64;
`;

const entry: CatalogEntry = {
  item: 'post-diff',
  summary: 'A diff block: a summary row, one row per file with its counts, each opening to its lines, and a row that opens them all.',
  props: [
    { name: 'block', type: 'DiffBlock', description: 'The diff text (git diff or diff -u).' },
    { name: 'open', type: 'boolean', description: 'The open post: the first files start open.' },
  ],
  usage: '<PostDiff block={block} />',
  states: [
    { id: 'closed', title: 'Two files, closed', frame: 'column', render: () => <div className="px-gutter pb-12"><PostDiff block={{ type: 'diff', text: SERVINGS_DIFF }} /></div> },
    { id: 'open', title: 'Open post: lines shown', frame: 'column', render: () => <div className="px-gutter pb-12"><PostDiff open block={{ type: 'diff', text: SERVINGS_DIFF }} /></div> },
    { id: 'one-file', title: 'One file', frame: 'column', render: () => <div className="px-gutter pb-12"><PostDiff block={{ type: 'diff', text: ONE }} /></div> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => <div className="px-gutter pb-12"><PostDiff block={{ type: 'diff', text: SERVINGS_DIFF }} /></div>, force: { selector: '[data-slot="grouped-list"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className="px-gutter pb-12"><PostDiff block={{ type: 'diff', text: SERVINGS_DIFF }} /></div>, reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-diff.png', 'phone-956-light/item-diff.png'],
};
export default entry;
