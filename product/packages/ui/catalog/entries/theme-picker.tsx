import { ThemePicker, type Theme } from '../../src/blocks/theme-picker';
import type { CatalogEntry } from '../types';
import { Controlled } from './kit';

const at = (start: Theme) => () => (
  <div className="mx-gutter overflow-hidden rounded-control bg-bg-grouped">
    <Controlled initial={start}>{(v, set) => <ThemePicker value={v} onChange={set} />}</Controlled>
  </div>
);

const entry: CatalogEntry = {
  item: 'theme-picker',
  summary: 'The theme as three small previews of a post with a radio under each, as iOS Display & Brightness draws it: Light, Dark, and Automatic (light on the left half, dark on the right). The previews keep their colors in either theme.',
  props: [
    { name: 'value', type: "'light' | 'dark' | 'auto'", description: 'The theme now.' },
    { name: 'onChange', type: '(theme: Theme) => void', description: 'A preview was chosen.' },
  ],
  usage: '<ThemePicker value={theme} onChange={setTheme} />',
  states: [
    { id: 'automatic', title: 'Automatic', frame: 'column', render: at('auto') },
    { id: 'dark', title: 'Dark', frame: 'column', render: at('dark') },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: at('light'), force: { selector: '[data-slot="theme-picker"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Automatic, reduced motion', frame: 'column', render: at('auto'), reducedMotion: true },
  ],
  reference: ['phone-956-light/settings.png', 'laptop-797-light/settings.png'],
};
export default entry;
