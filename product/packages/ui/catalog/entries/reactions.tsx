import type { ReactElement } from 'react';
import { Reactions } from '../../src/blocks/reactions';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const some = [
  { emoji: '❤️', count: 1, mine: true },
  { emoji: '👍', count: 2, mine: false },
];
const foot = (children: ReactElement) => <div className="pr-gutter pb-16 pl-text-indent">{children}</div>;

const entry: CatalogEntry = {
  item: 'reactions',
  summary: 'A post\'s foot: Reply or the reply count, the reactions, add a reaction, save and more. On an open post the reactions stand in their own row.',
  props: [
    { name: 'reactions', type: 'Reaction[]', description: 'Each emoji, its count and whether you reacted with it.' },
    { name: 'onReact', type: '(emoji) => void', description: 'A chip was tapped.' },
    { name: 'onAddReaction', type: '() => void', description: 'The add-reaction button.' },
    { name: 'variant', type: '"foot" | "thread"', description: 'foot under a post in the feed; thread under an open post.' },
    { name: 'replies', type: 'number', description: 'The reply count.' },
    { name: 'replyLabel', type: 'string', description: 'The action for an empty thread. Use Add condition when a choice is waiting.' },
    { name: 'onReply', type: '() => void', description: 'Reply.' },
    { name: 'saved', type: 'boolean', description: 'The bookmark is filled.' },
    { name: 'onSave', type: '() => void', description: 'Save.' },
    { name: 'onMore', type: '() => void', description: 'More actions.' },
  ],
  usage: '<Reactions reactions={post.reactions} replies={post.replies} onReact={react} onAddReaction={pick} onSave={save} onMore={more} />',
  states: [
    { id: 'empty', title: 'No replies or reactions', frame: 'column', render: () => foot(<Reactions reactions={[]} onReact={noop} onAddReaction={noop} onReply={noop} onSave={noop} onMore={noop} />) },
    { id: 'some', title: 'Four replies, two reactions, saved', frame: 'column', render: () => foot(<Reactions reactions={some} replies={4} saved onReact={noop} onAddReaction={noop} onReply={noop} onSave={noop} onMore={noop} />) },
    { id: 'thread', title: 'Under an open post', frame: 'column', render: () => <Reactions variant="thread" reactions={some} onReact={noop} onAddReaction={noop} /> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => foot(<Reactions reactions={[]} onReact={noop} onAddReaction={noop} onReply={noop} onSave={noop} onMore={noop} />), force: { selector: '[data-slot="reactions"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => foot(<Reactions reactions={[]} onReact={noop} onAddReaction={noop} onReply={noop} onSave={noop} onMore={noop} />), reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/item-ask.png'],
};
export default entry;
