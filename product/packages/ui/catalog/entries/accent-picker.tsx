import { AccentPicker, type AccentChoice } from '../../src/blocks/accent-picker';
import type { CatalogEntry } from '../types';
import { Controlled } from './kit';

const at = (start: AccentChoice, picked: string) => () => (
  <div className="mx-gutter overflow-hidden rounded-control bg-bg-grouped pt-8">
    <Controlled initial={start}>{(v, set) => <AccentPicker value={v} picked={picked} onChange={set} onPick={() => set('custom')} />}</Controlled>
  </div>
);

const entry: CatalogEntry = {
  item: 'accent-picker',
  summary: 'Eleven system accents appear in spectrum order, excluding green. Indigo is the default. A spectrum ring surrounds the custom color. Each row holds six choices on phones and twelve from 600 px.',
  props: [
    { name: 'value', type: 'AccentName | "custom"', description: 'The accent now.' },
    { name: 'picked', type: 'string', description: 'The selected custom color in #RRGGBB format, or an empty string.' },
    { name: 'onChange', type: '(accent: AccentName) => void', description: 'A swatch was chosen.' },
    { name: 'onPick', type: '(hex: string) => void', description: 'A color from the well: the one picked before, on a tap, and each change.' },
  ],
  usage: '<AccentPicker value={accent} picked={picked} onChange={setAccent} onPick={pick} />',
  states: [
    { id: 'indigo', title: 'Indigo, the default', frame: 'column', render: at('indigo', '') },
    { id: 'yellow', title: 'Yellow', frame: 'column', render: at('yellow', '') },
    { id: 'picked', title: 'A picked color', frame: 'column', render: at('custom', '#2E8B57') },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: at('indigo', ''), force: { selector: '[data-slot="accent-picker"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Indigo, reduced motion', frame: 'column', render: at('indigo', ''), reducedMotion: true },
  ],
  reference: ['phone-956-light/settings.png', 'laptop-797-light/settings.png'],
};
export default entry;
