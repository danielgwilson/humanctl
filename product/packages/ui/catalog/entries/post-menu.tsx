import { useState, type ReactElement } from 'react';
import { PostMenu, type MenuRow } from '../../src/blocks/post-menu';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const main: MenuRow[][] = [
  [
    { id: 'save', label: 'Save', glyph: 'bookmark', onSelect: noop },
    { id: 'pin', label: 'Pin to the top', glyph: 'pin', onSelect: noop },
    { id: 'snooze', label: 'Snooze', glyph: 'clock', opens: true, onSelect: noop },
    { id: 'read', label: 'Mark as read', glyph: 'done', onSelect: noop },
  ],
  [
    { id: 'copy', label: 'Copy as markdown', glyph: 'copy', onSelect: noop },
    { id: 'copy-id', label: 'Copy post id', glyph: 'hash', onSelect: noop },
  ],
];
const times: MenuRow[][] = [[
  { id: 'hour', label: 'In 1 hour', hint: '3:40 PM', onSelect: noop },
  { id: 'evening', label: 'This evening', hint: '6:00 PM', onSelect: noop },
  { id: 'tomorrow', label: 'Tomorrow', hint: '9:00 AM', onSelect: noop },
  { id: 'week', label: 'Next week', hint: 'Mon, Dec 7', onSelect: noop },
]];

// A check marks the selected option in the Taste grouping and sorting menus.
const choices: MenuRow[][] = [[
  { id: 'created', label: 'Date created', checked: true, onSelect: noop },
  { id: 'project', label: 'Project', checked: false, onSelect: noop },
  { id: 'machine', label: 'Machine', checked: false, onSelect: noop },
]];

// The menu hangs from a more button at the top right of the frame, as from a post's foot.
function Anchored({ view, byKey = false }: { view: 'main' | 'snooze' | 'choices'; byKey?: boolean }): ReactElement {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <div className="relative h-full min-h-dvh">
      <span ref={setEl} className="absolute top-12 right-gutter block size-tap-target" />
      <PostMenu
        open={Boolean(el)}
        anchor={el}
        byKey={byKey}
        groups={view === 'main' ? main : view === 'choices' ? choices : times}
        {...(view === 'choices' ? { back: { label: 'Group by', onBack: noop } } : {})}
        {...(view === 'snooze' ? { back: { label: 'Snooze', onBack: noop }, picker: { value: '2026-12-03T09:00', min: '2026-12-02T15:00', label: 'Another time', onChange: noop, setLabel: 'Snooze until tomorrow 9:00 AM', disabled: false, onSet: noop } } : {})}
        onClose={noop}
      />
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'post-menu',
  summary: "Every action on a post in one glass pull-down anchored to its button (lib/hub-tools-page.ts:266-330); Snooze's times swap in place under a back row, with a time picker.",
  props: [
    { name: 'open', type: 'boolean', description: 'Shown.' },
    { name: 'anchor', type: 'HTMLElement | null', description: 'The button it hangs from.' },
    { name: 'groups', type: 'MenuRow[][]', description: 'Rows in groups: { id, label, glyph?, hint?, opens?, checked?, onSelect }; checked makes a row a radio choice with a check.' },
    { name: 'back', type: '{ label, onBack }', description: 'A sub view\'s back row.' },
    { name: 'picker', type: '{ value, min, label, onChange, setLabel, disabled, onSet }', description: 'A time picker and the row that sets it.' },
    { name: 'byKey', type: 'boolean', description: 'A key opened it: no motion, the first row takes focus.' },
    { name: 'onClose', type: '() => void', description: 'Escape, a tap outside, or a row.' },
    { name: 'label', type: 'string', description: 'Its accessible name; "Post actions".' },
  ],
  usage: '<PostMenu open={Boolean(menu)} anchor={menu?.anchor ?? null} groups={rows} onClose={close} />',
  states: [
    { id: 'main', title: 'The actions', frame: 'screen', render: () => <Anchored view="main" /> },
    { id: 'snooze', title: 'Snooze: the times and another time', frame: 'screen', render: () => <Anchored view="snooze" /> },
    { id: 'focus-keys', title: 'Opened by a key: the first row has focus', frame: 'screen', render: () => <Anchored view="main" byKey />, force: { selector: '[data-slot="post-menu"] [role="menuitem"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <Anchored view="main" />, reducedMotion: true },
    { id: 'choices', title: 'One choice of several, the chosen one checked', frame: 'screen', render: () => <Anchored view="choices" /> },
  ],
  reference: ['phone-956-light/post-menu.png', 'phone-956-light/post-menu-snooze.png'],
};
export default entry;
