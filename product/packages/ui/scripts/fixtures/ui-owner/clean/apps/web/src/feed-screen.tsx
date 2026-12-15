// A screen made only of registry items.
import '@humanctl/ui/styles.css';
import { FeedShell } from '@humanctl/ui/blocks/feed-shell';
import { PostCard } from '@humanctl/ui/blocks/post-card';
import { AvatarTile } from '@humanctl/ui/ios/avatar-tile';
import { ProgressBar } from '@humanctl/ui/ios/progress-bar';
import type { FeedPost } from '@humanctl/ui/lib/post-types';

const data = { done: 4, total: 9, label: '4 of 9 formats' };

export function FeedScreen({ posts }: { posts: FeedPost[] }) {
  return (
    <FeedShell inlineTitle="Sunday evening">
      {posts.map((p) => <PostCard key={p.id} post={p} />)}
      <AvatarTile hue="blue" mark="claude" />
      <ProgressBar {...data} />
      <ProgressBar done={4} total={9} label="4 of 9" />
    </FeedShell>
  );
}
