// A screen that breaks every rule ui:owner has for apps.
import { createElement } from 'react';
import { Button } from '@base-ui/react/button';
import { motion } from 'motion/react';
import { PostCard } from '@humanctl/ui/src/blocks/post-card';
import { TabBar } from '../../../packages/ui/src/ios/tab-bar';
import { AvatarTile } from '@humanctl/ui/ios/avatar-tile';
import { ProgressBar } from '@humanctl/ui/ios/progress-bar';
import './feed-screen.css';

const look = { className: 'p-16', label: 'Feed' };

export function FeedScreen({ html }: { html: string }) {
  return (
    <div className="p-16" style={{ padding: 16 }}>
      <button type="button">Back</button>
      <motion.button>Go</motion.button>
      <section role="dialog" dangerouslySetInnerHTML={{ __html: html }} />
      <Button>Ok</Button>
      <PostCard />
      <TabBar {...{ style: { padding: 16 } }} />
      <TabBar {...look} />
      {createElement(PostCard, { style: { margin: 4 } })}
      <AvatarTile hue="#ff3b30" mark="claude" />
      <ProgressBar done={4} total={9} label="4 of 9" width={120} />
      <ProgressBar done={4} total={9} label="4 of 9" gap="12px" />
    </div>
  );
}
