import { TextField } from '../../src/primitives/text-field';
import type { CatalogEntry } from '../types';
import { Controlled, noop } from './kit';

const entry: CatalogEntry = {
  item: 'text-field',
  summary: 'A text field that grows with its text: the reply box and the board drawer\'s note. shadcn base-nova textarea, restyled.',
  props: [
    { name: 'inputRef', type: 'RefObject<HTMLTextAreaElement | null>', description: 'Access the textarea to move focus in response to a user action.' },
    { name: 'value', type: 'string', description: 'The text.' },
    { name: 'onChange', type: '(value: string) => void', description: 'Every change.' },
    { name: 'placeholder', type: 'string', description: 'Shown while empty; the accessible name unless label is set.' },
    { name: 'label', type: 'string', description: 'The accessible name.' },
    { name: 'variant', type: '"reply" | "note"', description: 'reply is a rounded box up to 140 px tall; note a rounded box up to 120.' },
    { name: 'onSubmit', type: '() => void', description: 'Cmd or Ctrl+Enter. Enter adds a line.' },
    { name: 'disabled', type: 'boolean', description: 'Dimmed.' },
    { name: 'id', type: 'string', description: 'For a label elsewhere.' },
    { name: 'autoFocus', type: 'boolean', description: 'Focus on mount.' },
    { name: 'onFocus', type: '() => void', description: 'The field took the focus.' },
    { name: 'onBlur', type: '() => void', description: 'The field lost the focus.' },
  ],
  usage: '<TextField variant="reply" value={reply} onChange={setReply} placeholder="Reply to Claude Code" onSubmit={send} />',
  states: [
    { id: 'empty', title: 'Empty reply', frame: 'column', render: () => <div className="flex p-gutter"><TextField variant="reply" value="" onChange={noop} placeholder="Reply to Claude Code" /></div> },
    { id: 'focus', title: 'Focused', frame: 'column', render: () => <div className="flex p-gutter"><TextField variant="reply" value="" onChange={noop} placeholder="Reply to Claude Code" /></div>, force: { selector: '[data-slot="text-field"]', pseudo: ['focus-visible', 'focus'] } },
    {
      id: 'long',
      title: 'Long text grows to its cap',
      frame: 'column',
      render: () => (
        <div className="flex p-gutter">
          <Controlled initial={'Ship it, but hold the push note until the morning. '.repeat(6)}>
            {(v, set) => <TextField variant="reply" value={v} onChange={set} placeholder="Reply to Claude Code" />}
          </Controlled>
        </div>
      ),
    },
    { id: 'note', title: 'Board note', frame: 'column', render: () => <div className="p-gutter"><TextField variant="note" value="" onChange={noop} placeholder="Note" /></div> },
    { id: 'disabled', title: 'Disabled note', frame: 'column', render: () => <div className="p-gutter"><TextField variant="note" value="" onChange={noop} placeholder="Note" disabled /></div> },
  ],
  reference: ['phone-956-light/item-ask.png', 'phone-956-light/deck-details.png'],
};
export default entry;
