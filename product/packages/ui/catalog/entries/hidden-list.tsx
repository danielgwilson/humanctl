import { HiddenList } from '../../src/blocks/hidden-list';
import type { CatalogEntry } from '../types';
import { tasteBoards } from './board-list';
import { noop } from './kit';

const sources = [{ key: 'harness=codex|repo=fundraise|host=mbp', title: 'Everything from Codex in fundraise on mbp', detail: '3 posts · 1 board' }];
const ones = [
  { key: 'post:mbp/w/salary', title: 'Salary bands for the first two hires', detail: 'Post · studio' },
  { key: 'ask:mbp/w/dinner', title: 'Dinner with the Kims on Friday or Saturday?', detail: 'Ask · personal' },
  { key: 'gifts', title: 'Gift ideas for the holidays', detail: 'Board' },
];

const entry: CatalogEntry = {
  item: 'hidden-list',
  summary: 'Hidden on Taste: one locked row in its own grouped box; open, the hidden boards under it, then what is hidden by source and one by one, each with Unhide, then the lock.',
  props: [
    { name: 'open', type: 'boolean', description: 'Hidden things show.' },
    { name: 'boards', type: 'BoardListRow[]', description: 'The hidden boards, as the Taste list draws them.' },
    { name: 'onToggle', type: '() => void', description: 'The Hidden row: show or hide hidden things.' },
    { name: 'onOpenBoard', type: '(id: string) => void', description: 'A hidden board was tapped.' },
    { name: 'sources', type: 'HiddenListEntry[]', description: 'One per rule on a source.' },
    { name: 'ones', type: 'HiddenListEntry[]', description: 'Posts, then boards, hidden one by one.' },
    { name: 'onUnhide', type: '(group, key) => void', description: 'Unhide on an entry.' },
    { name: 'children', type: 'ReactNode', description: 'Drawn last while open: the lock group.' },
  ],
  usage: '<HiddenList open={on} boards={rows} onToggle={toggle} onOpenBoard={open} sources={sources} ones={ones} onUnhide={unhide} />',
  states: [
    { id: 'closed', title: 'Locked', frame: 'column', render: () => <div className="pb-12"><HiddenList open={false} boards={[]} onToggle={noop} onOpenBoard={noop} /></div> },
    { id: 'open', title: 'Open, with boards and the panel', frame: 'column', render: () => <div className="pb-12"><HiddenList open boards={[tasteBoards[2]!]} onToggle={noop} onOpenBoard={noop} sources={sources} ones={ones} onUnhide={noop} /></div> },
    { id: 'open-empty', title: 'Open, nothing hidden yet', frame: 'column', render: () => <div className="pb-12"><HiddenList open boards={[]} onToggle={noop} onOpenBoard={noop} /></div> },
    { id: 'focus', title: 'Keyboard focus on the Hidden row', frame: 'column', render: () => <div className="pb-12"><HiddenList open={false} boards={[]} onToggle={noop} onOpenBoard={noop} /></div>, force: { selector: '[data-slot="hidden-list"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className="pb-12"><HiddenList open boards={[tasteBoards[2]!]} onToggle={noop} onOpenBoard={noop} sources={sources} ones={ones} onUnhide={noop} /></div>, reducedMotion: true },
  ],
  reference: ['phone-956-light/taste-hidden-row.png', 'phone-956-light/taste-hidden-open.png', 'laptop-797-light/taste-hidden-open.png'],
};
export default entry;
