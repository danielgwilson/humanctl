import { Switch } from '../../src/primitives/switch';
import type { CatalogEntry } from '../types';
import { Controlled } from './kit';

const at = (start: boolean, disabled = false) => () => (
  <div className="px-gutter py-12">
    <Controlled initial={start}>{(v, set) => <Switch label="Kind badge on tiles" checked={v} onCheckedChange={set} disabled={disabled} />}</Controlled>
  </div>
);

const entry: CatalogEntry = {
  item: 'switch',
  summary: 'An iOS switch, 51 by 31 with a white knob; the accent when on, never green. Base UI Switch. Its tap area is 44 px tall.',
  props: [
    { name: 'checked', type: 'boolean', description: 'On or off.' },
    { name: 'onCheckedChange', type: '(checked: boolean) => void', description: 'A tap, Space or Enter turned it.' },
    { name: 'label', type: 'string', description: 'The accessible name.' },
    { name: 'disabled', type: 'boolean', description: 'Dimmed and inert.' },
    { name: 'tone', type: '"accent" | "hidden"', description: 'hidden: the Hidden lock, in the hidden color when on.' },
  ],
  usage: '<Switch label="Kind badge on tiles" checked={on} onCheckedChange={setOn} />',
  states: [
    { id: 'off', title: 'Off', frame: 'inline', render: at(false) },
    { id: 'on', title: 'On, in the accent', frame: 'inline', render: at(true) },
    { id: 'disabled', title: 'Disabled', frame: 'inline', render: at(false, true) },
    { id: 'hidden', title: 'On, the Hidden lock', frame: 'inline', render: () => <div className="px-gutter py-12"><Switch tone="hidden" label="Ask for Face ID before hidden things show" checked onCheckedChange={() => undefined} /></div> },
    { id: 'focus', title: 'Keyboard focus', frame: 'inline', render: at(false), force: { selector: '[data-slot="switch"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'On, reduced motion', frame: 'inline', render: at(true), reducedMotion: true },
  ],
  reference: ['phone-956-light/settings.png', 'laptop-797-light/settings.png'],
};
export default entry;
