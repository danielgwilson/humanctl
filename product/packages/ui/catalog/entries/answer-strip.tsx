import { AnswerStrip } from '../../src/blocks/answer-strip';
import { AnswerButtons } from '../../src/blocks/answer-buttons';
import { ReplyField } from '../../src/blocks/reply-field';
import { depositAsk } from '../fixtures/feed';
import type { ChoicesBlock } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const three = depositAsk.blocks.find((b): b is ChoicesBlock => b.type === 'choices');

const entry: CatalogEntry = {
  item: 'answer-strip',
  summary: 'The strip pinned under an open post: the answer buttons with descriptions, then the reply field, over a hairline.',
  props: [{ name: 'choices', type: 'boolean', description: 'Explain how to send a choice with a condition.' }, { name: 'children', type: 'ReactNode', description: 'AnswerButtons inStrip and a ReplyField.' }],
  usage: '<AnswerStrip><AnswerButtons block={choices} onChoose={answer} inStrip /><ReplyField ... /></AnswerStrip>',
  states: [
    {
      id: 'ask',
      title: 'An ask',
      frame: 'column',
      render: () => (
        <AnswerStrip choices>
          {three ? <AnswerButtons block={three} onChoose={noop} inStrip /> : null}
          <ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" onVoice={noop} />
        </AnswerStrip>
      ),
    },
    {
      id: 'post',
      title: 'A post that needs your attention',
      frame: 'column',
      render: () => (
        <AnswerStrip>
          <ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Codex" onVoice={noop} />
        </AnswerStrip>
      ),
    },
  ],
  reference: ['phone-956-light/item-ask.png', 'laptop-797-light/item-ask.png'],
};
export default entry;
