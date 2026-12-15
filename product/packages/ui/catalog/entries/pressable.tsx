import { Pressable } from '../../src/primitives/pressable';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'pressable',
  summary: 'Base UI\'s Button with no look, for registry parts that draw a control their own way (a post\'s tile, a reaction chip, the board\'s round controls). It carries keyboard, focus and disabled behavior. On screens with live updates, useTapTarget can also check the intended control on release.',
  props: [
    { name: 'onClick', type: '() => void', description: 'The press.' },
    { name: 'disabled', type: 'boolean', description: 'Not pressable; Base UI keeps it focusable when focusableWhenDisabled is set.' },
    { name: 'type', type: '"button" | "submit"', description: '"button" by default.' },
    { name: 'className', type: 'string', description: 'The part\'s own look. Apps cannot pass it (ui:owner).' },
  ],
  usage: '<Pressable onClick={open} className="board-control is-large">...</Pressable>',
  states: [
    { id: 'default', title: 'Unstyled, with its focus ring', frame: 'inline', render: () => <Pressable onClick={noop} className="min-h-tap-target min-w-tap-target">Press</Pressable>, force: { selector: '[data-shot] button', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
