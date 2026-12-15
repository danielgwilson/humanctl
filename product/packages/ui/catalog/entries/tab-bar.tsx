import { TabBar } from '../../src/ios/tab-bar';
import type { CatalogEntry } from '../types';
import { Controlled } from './kit';

const tabs = [
  { id: 'feed', label: 'Feed', glyph: 'feed' as const },
  { id: 'taste', label: 'Taste', glyph: 'taste' as const, badge: { count: 2, label: '2 waiting' } },
];

const bar = (start: string, collapsed = false) => () => (
  <Controlled initial={start}>{(v, set) => <TabBar tabs={tabs} current={v} onSelect={set} contained collapsed={collapsed} />}</Controlled>
);

const entry: CatalogEntry = {
  item: 'tab-bar',
  summary: 'The tabs: a floating glass bar at the bottom of a phone and a glass rail at the top left from 900 px, with one platter that slides to the selected tab.',
  props: [
    { name: 'tabs', type: 'TabBarItem[]', description: 'id, label, glyph and an optional red count.' },
    { name: 'current', type: 'string', description: 'The selected tab.' },
    { name: 'onSelect', type: '(id: string) => void', description: 'A tab was tapped.' },
    { name: 'contained', type: 'boolean', description: 'Sit in the parent, not the window (the catalog).' },
    { name: 'collapsed', type: 'boolean', description: 'Search is open: below 900 px one round button holding the selected tab.' },
    { name: 'extra', type: 'TabBarItem', description: 'On a board, a row after a hairline from 900 px: All cards, or Swipe cards in the grid.' },
    { name: 'extraOnPhone', type: 'boolean', description: 'The board grid below 900 px: the extra row is a third tab in the bottom bar.' },
  ],
  usage: '<TabBar tabs={tabs} current={tab} onSelect={setTab} />',
  states: [
    { id: 'feed', title: 'Feed selected, two cards waiting', frame: 'screen', render: bar('feed') },
    { id: 'taste', title: 'Taste selected', frame: 'screen', render: bar('taste') },
    { id: 'board', title: 'Beside a board: All cards after a hairline (laptop only)', frame: 'screen', devices: ['laptop'], render: () => <TabBar tabs={tabs.map((t) => ({ id: t.id, label: t.label, glyph: t.glyph }))} current="taste" onSelect={() => undefined} extra={{ id: 'view', label: 'All cards', glyph: 'grid' }} contained /> },
    { id: 'focus', title: 'Keyboard focus on Taste', frame: 'screen', render: bar('feed'), force: { selector: '[data-slot="tab-bar"] button:nth-of-type(2)', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: bar('feed'), reducedMotion: true },
    { id: 'collapsed', title: 'Search open: one round button on a phone', frame: 'screen', devices: ['phone'], render: bar('feed', true) },
    { id: 'grid-phone', title: 'Under the board grid on a phone: Feed, Taste and Swipe cards', frame: 'screen', devices: ['phone'], render: () => <TabBar tabs={tabs.map((t) => ({ id: t.id, label: t.label, glyph: t.glyph }))} current="taste" onSelect={() => undefined} extra={{ id: 'view', label: 'Swipe cards', glyph: 'cards' }} extraOnPhone contained /> },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/taste.png', 'laptop-797-light/feed-top.png', 'laptop-797-light/taste.png'],
};
export default entry;
