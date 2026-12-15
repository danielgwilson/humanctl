import type { ReactElement } from 'react';
import { FeedShell } from '../../src/blocks/feed-shell';
import { PostCard } from '../../src/blocks/post-card';
import { LargeTitle } from '../../src/ios/large-title';
import { TabBar } from '../../src/ios/tab-bar';
import { EmptyState } from '../../src/ios/empty-state';
import { IconButton } from '../../src/primitives/icon-button';
import { SegmentedControl } from '../../src/primitives/segmented-control';
import { feedPosts } from '../fixtures/feed';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const tabs = [
  { id: 'feed', label: 'Feed', glyph: 'feed' as const },
  { id: 'taste', label: 'Taste', glyph: 'taste' as const, badge: { count: 2, label: '2 waiting' } },
];
const actions = <IconButton variant="header" glyph="more" label="More" menu onClick={noop} />;

function Feed({ mode }: { mode: 'all' | 'needs' | 'empty' | 'more' }): ReactElement {
  const posts = mode === 'needs' ? feedPosts.filter((p) => p.needsYou) : mode === 'empty' ? [] : mode === 'more' ? feedPosts.slice(0, 2) : feedPosts;
  const header =
    mode === 'needs' ? (
      <LargeTitle id="feed-title" title="Sunday evening" meta={['6 need you']} count={{ label: 'Show all 195', pressed: true, onPress: noop }} actions={actions} />
    ) : mode === 'empty' ? (
      <LargeTitle id="feed-title" title="Sunday evening" actions={actions} />
    ) : (
      <LargeTitle id="feed-title" title="Sunday evening" actions={actions} />
    );
  return (
    <FeedShell
      contained
      labelledBy="feed-title"
      inlineTitle="Sunday evening"
      header={header}
      filter={
        mode === 'needs' ? (
          <SegmentedControl label="Show" value="needs" onChange={noop} segments={[{ id: 'all', label: 'All' }, { id: 'needs', label: 'Needs you', count: 6 }, { id: 'saved', label: 'Saved' }, { id: 'pinned', label: 'Pinned' }]} />
        ) : (
          <SegmentedControl size="chips" label="Show" value="all" onChange={noop} segments={[{ id: 'all', label: 'All' }, { id: 'unread', label: 'Unread', count: 4 }]} />
        )
      }
      {...(mode === 'needs' ? {} : { filterEnd: <IconButton variant="header" glyph="filter" label="Filter" menu onClick={noop} /> })}
      tabBar={<TabBar tabs={mode === 'empty' ? tabs.map((t) => ({ id: t.id, label: t.label, glyph: t.glyph })) : tabs} current="feed" onSelect={noop} contained />}
      {...(mode === 'more' ? { more: { label: 'Show 40 more of 155', onMore: noop } } : {})}
    >
      {posts.length ? posts.map((p) => <PostCard key={p.id} post={p} onOpen={noop} onChoose={noop} onSave={noop} onMore={noop} />) : <EmptyState title="Nothing here yet" detail="Posts and asks from every machine land here, newest first." />}
    </FeedShell>
  );
}

const entry: CatalogEntry = {
  item: 'feed-shell',
  summary: 'The feed\'s frame: the large title, a filter, the list, the tab bar, the fade under the bar and the inline title on scroll. From 900 px a 640 px column beside the rail.',
  props: [
    { name: 'header', type: 'ReactNode', description: 'A LargeTitle.' },
    { name: 'inlineTitle', type: 'string', description: 'The inline bar\'s title once the large title scrolls under it.' },
    { name: 'filter', type: 'ReactNode', description: 'A SegmentedControl under the title.' },
    { name: 'filterEnd', type: 'ReactNode', description: 'The one Filter icon button, at the right end of the filter\'s row.' },
    { name: 'covered', type: 'boolean', description: 'Disable the list underneath an open post for keyboard and screen reader users.' },
    { name: 'children', type: 'ReactNode', description: 'Posts, an EmptyState or a loading line.' },
    { name: 'tabBar', type: 'ReactNode', description: 'A TabBar.' },
    { name: 'contained', type: 'boolean', description: 'Scroll in the parent (the catalog).' },
    { name: 'labelledBy', type: 'string', description: 'The large title\'s id.' },
    { name: 'settle', type: 'number', description: 'Bumped by a tap that narrows or widens the feed: the list settles in from 10 px below (lib/hub-identity-page.ts:67-68).' },
    { name: 'more', type: '{ label: string; onMore: () => void }', description: 'Posts left undrawn: the list end\'s Show more button, pressed early by an observer 1,200 px below the screen (lib/hub-list-page.ts).' },
    { name: 'onRefresh', type: '() => Promise<void>', description: 'A pull past the top reloads, with the pull mark (lib/hub-refresh-page.ts); off when unset or contained.' },
  ],
  usage: '<FeedShell header={<LargeTitle ... />} inlineTitle={title} tabBar={<TabBar ... />}>{posts.map((p) => <PostCard key={p.id} post={p} ... />)}</FeedShell>',
  states: [
    { id: 'top', title: 'The feed', frame: 'screen', render: () => <Feed mode="all" /> },
    { id: 'needs-you', title: 'Narrowed to needs you', frame: 'screen', render: () => <Feed mode="needs" /> },
    { id: 'empty', title: 'Empty', frame: 'screen', render: () => <Feed mode="empty" /> },
    { id: 'more', title: 'Posts left to draw: Show more under the list', frame: 'screen', render: () => <Feed mode="more" /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <Feed mode="more" />, reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/feed-needs-you.png', 'phone-956-light/feed-empty.png', 'laptop-797-light/feed-top.png'],
};
export default entry;
