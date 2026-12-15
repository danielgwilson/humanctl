import { PushScreen } from '../../src/ios/push-screen';
import { NavBar } from '../../src/ios/nav-bar';
import { PostCard } from '../../src/blocks/post-card';
import { AnswerStrip } from '../../src/blocks/answer-strip';
import { AnswerButtons } from '../../src/blocks/answer-buttons';
import { ReplyField } from '../../src/blocks/reply-field';
import { Reactions } from '../../src/blocks/reactions';
import { IconButton } from '../../src/primitives/icon-button';
import type { ChoicesBlock } from '../../src/lib/post-types';
import { depositAsk } from '../fixtures/feed';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const choices = depositAsk.blocks.find((b): b is ChoicesBlock => b.type === 'choices');

const screen = (open: boolean) => () => (
  <PushScreen
    open={open}
    contained
    labelledBy="push-title"
    bar={
      <NavBar
        title="Ask"
        back={{ label: 'Feed', onClick: noop }}
        hairline
        actions={
          <>
            <IconButton variant="bar" glyph="bookmark" label="Save" onClick={noop} />
            <IconButton variant="bar" glyph="moreRing" label="More actions" menu onClick={noop} />
          </>
        }
      />
    }
    footer={
      <AnswerStrip>
        {choices ? <AnswerButtons block={choices} onChoose={noop} inStrip /> : null}
        <ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" onVoice={noop} />
      </AnswerStrip>
    }
  >
    <PostCard post={depositAsk} variant="open" />
    <Reactions variant="thread" reactions={[]} onReact={noop} onAddReaction={noop} />
  </PushScreen>
);

const entry: CatalogEntry = {
  item: 'push-screen',
  summary: 'A screen pushed over its tab: a bar, its own scroll and a pinned footer. From 900 px it starts beside the rail and keeps the feed\'s column.',
  props: [
    { name: 'open', type: 'boolean', description: 'On screen, or slid off to the right.' },
    { name: 'bar', type: 'ReactNode', description: 'A NavBar.' },
    { name: 'children', type: 'ReactNode', description: 'The scrolled content.' },
    { name: 'footer', type: 'ReactNode', description: 'Pinned under the scroll: an AnswerStrip.' },
    { name: 'pressTarget', type: '(target: Element) => TapTarget | null', description: 'Which control and action this press must stay with while the screen updates.' },
    { name: 'labelledBy', type: 'string', description: 'The id that names the screen.' },
    { name: 'contained', type: 'boolean', description: 'Fill the parent, not the window (the catalog).' },
    { name: 'scrollKey', type: 'string', description: 'What is shown; a new one starts the scroll at the top.' },
    { name: 'toEnd', type: 'number', description: 'Bumped to scroll to the end, after a reply is sent. With the iPhone keyboard up, the screen follows the visual viewport.' },
    { name: 'slide', type: 'boolean', description: 'Slide in from the right by default. Open posts disable this to grow from the row or appear immediately (motion/grow.ts).' },
    { name: 'fade', type: 'boolean', description: 'When opened by keyboard, fade in over 160 ms and fade out on close, as in the Taste profile.' },
    { name: 'ref', type: 'Ref<HTMLElement>', description: 'The screen, for a motion that measures it.' },
  ],
  usage: '<PushScreen open={Boolean(post)} bar={<NavBar ... />} footer={<AnswerStrip>...</AnswerStrip>}><PostCard post={post} variant="open" /></PushScreen>',
  states: [
    { id: 'open', title: 'An open ask', frame: 'screen', render: screen(true) },
    { id: 'reduced-motion', title: 'Open, reduced motion', frame: 'screen', render: screen(true), reducedMotion: true },
  ],
  reference: ['phone-956-light/item-ask.png', 'laptop-797-light/item-ask.png'],
};
export default entry;
