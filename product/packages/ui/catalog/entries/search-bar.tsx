import { SearchBar } from '../../src/ios/search-bar';
import { TabBar } from '../../src/ios/tab-bar';
import type { CatalogEntry } from '../types';
import { Controlled } from './kit';

const tabs = [
  { id: 'feed', label: 'Feed', glyph: 'feed' as const },
  { id: 'taste', label: 'Taste', glyph: 'taste' as const, badge: { count: 3, label: '3 new' } },
];

const scene = (open: boolean, value: string) => () => (
  <Controlled initial={{ open, value }}>
    {(v, set) => (
      <>
        <TabBar tabs={tabs} current="feed" onSelect={() => set({ open: false, value: '' })} collapsed={v.open} contained />
        <SearchBar
          open={v.open}
          value={v.value}
          onChange={(value) => set({ open: true, value })}
          onOpen={() => set({ ...v, open: true })}
          onClear={() => set({ ...v, value: '' })}
          contained
        />
      </>
    )}
  </Controlled>
);

const entry: CatalogEntry = {
  item: 'search-bar',
  summary: 'Search on the feed. A phone: a round glass button right of the tab bar that widens into the field across the row while the tab bar draws back to one round button; it rides the keyboard. From 900 px: a field under the rail with a "/" hint.',
  props: [
    { name: 'open', type: 'boolean', description: 'The search is open (a phone: the button has widened into the field).' },
    { name: 'value', type: 'string', description: 'The words in the field.' },
    { name: 'onChange', type: '(value: string) => void', description: 'Each keystroke.' },
    { name: 'onOpen', type: '(byKey: boolean) => void', description: 'The round button was pressed; the field then takes focus.' },
    { name: 'onClear', type: '() => void', description: 'The clear button.' },
    { name: 'onKeyDown', type: '(e) => void', description: 'Keys in the field: Escape, Enter, Down.' },
    { name: 'onFocus', type: '() => void', description: 'The field took focus (a laptop opens the search this way).' },
    { name: 'onBlur', type: '() => void', description: 'The field lost focus.' },
    { name: 'fieldRef', type: 'Ref<HTMLInputElement>', description: 'The field, so the screen can put the cursor in it ("/", the palette).' },
    { name: 'contained', type: 'boolean', description: 'Sit in the parent, not the window (the catalog).' },
    { name: 'label', type: 'string', description: 'What the button and the field say to assistive tech: "Search the feed" (the default), or "Search boards" on Taste.' },
  ],
  usage: '<SearchBar open={open} value={q} onChange={setQuery} onOpen={openSearch} onClear={clear} fieldRef={field} />',
  states: [
    { id: 'closed', title: 'Closed: the round button, or the field under the rail', frame: 'screen', render: scene(false, '') },
    { id: 'open', title: 'Open and empty', frame: 'screen', render: scene(true, '') },
    { id: 'typed', title: 'A word typed, with the clear button', frame: 'screen', render: scene(true, 'radar') },
    { id: 'focus', title: 'Keyboard focus in the field', frame: 'screen', render: scene(true, 'radar'), force: { selector: '[data-slot="search-bar"] input', pseudo: ['focus-visible', 'focus'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: scene(true, ''), reducedMotion: true },
  ],
  reference: ['phone-956-light/search-open.png', 'phone-800-light/search-term.png', 'laptop-797-light/search-term.png'],
};
export default entry;
