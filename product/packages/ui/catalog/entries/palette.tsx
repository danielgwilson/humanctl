import { Palette, type PaletteRow } from '../../src/blocks/palette';
import type { CatalogEntry } from '../types';
import { Controlled, noop } from './kit';

const empty: PaletteRow[] = [
  { group: 'Actions', label: 'Search the feed', icon: { kind: 'glyph', name: 'search' }, hint: { keys: ['/'] } },
  { group: 'Actions', label: 'Saved posts', icon: { kind: 'glyph', name: 'bookmark' } },
  { group: 'Actions', label: 'Posts that need you', icon: { kind: 'glyph', name: 'bubble' }, hint: { text: '6' } },
  { group: 'Actions', label: 'Go to Taste', icon: { kind: 'tab', name: 'taste' } },
  { group: 'Actions', label: 'Keyboard shortcuts', icon: { kind: 'text', text: '?' }, hint: { keys: ['?'] } },
  { group: 'Boards', label: 'App icon directions', sub: '50 cards · 28 to go · last vote 5:10 PM', icon: { kind: 'tile', mark: 'board', hue: 'blue' } },
  { group: 'Boards', label: 'Recipe photo styles', sub: '300 cards · 190 to go · last vote 4:08 PM', icon: { kind: 'tile', mark: 'board', hue: 'orange' } },
  { group: 'Posts', label: 'Release checklist for the docs site', sub: 'Claude Code in fieldnotes · Studio · Thursday', icon: { kind: 'tile', mark: 'claude', hue: 'blue' } },
  { group: 'Posts', label: 'Ship the radar fix to TestFlight tonight?', sub: 'Claude Code in tidepool · Studio · 6:32 PM', icon: { kind: 'tile', mark: 'claude', hue: 'pink' }, hint: { text: 'Needs you' } },
];

const typed: PaletteRow[] = [
  { group: 'Posts', label: 'Booking flow redesign, three screens', sub: 'Claude Code in kiln · Build box · 6:20 PM', icon: { kind: 'tile', mark: 'claude', hue: 'purple' } },
  { group: 'Posts', label: 'Which deposit for wheel classes?', sub: 'Claude Code in kiln · Build box · 2:10 PM', icon: { kind: 'tile', mark: 'claude', hue: 'purple' }, hint: { text: 'Needs you' } },
  { group: 'Narrow the feed', label: 'Posts in kiln', sub: '20 posts', icon: { kind: 'tile', mark: 'claude', hue: 'purple' } },
  { group: 'Narrow the feed', label: 'Posts from Build box', sub: '31 posts', icon: { kind: 'glyph', name: 'cloud' } },
];

const withPost: PaletteRow[] = [
  { group: 'Actions', label: 'Mark unread', sub: 'Booking flow redesign, three screens', icon: { kind: 'dot' }, hint: { keys: ['S'] } },
  ...empty.slice(0, 3),
];

const pal = (rows: PaletteRow[], query = '') => () => (
  <Controlled initial={0}>
    {(sel, set) => <Palette open byKey query={query} onQuery={noop} rows={rows} selected={sel} onSelect={set} onRun={noop} onClose={noop} contained />}
  </Controlled>
);

const entry: CatalogEntry = {
  item: 'palette',
  summary: 'Cmd K: one field that jumps to a post, a board or an action, in a glass panel at the top of the feed column. The page behind is not dimmed. Up and Down move, Enter runs, Tab stays in the field, Escape closes.',
  props: [
    { name: 'open', type: 'boolean', description: 'Shown, with the cursor in the field.' },
    { name: 'byKey', type: 'boolean', description: 'A key opened it: no animation.' },
    { name: 'query', type: 'string', description: 'The words typed.' },
    { name: 'onQuery', type: '(q: string) => void', description: 'Each keystroke.' },
    { name: 'rows', type: 'PaletteRow[]', description: 'group, label, sub, icon (glyph, tab, text, tile, dot) and a hint (keys or words).' },
    { name: 'selected', type: 'number', description: 'The highlighted row.' },
    { name: 'onSelect', type: '(i: number) => void', description: 'Up, Down or the pointer moved the highlight.' },
    { name: 'onRun', type: '(i: number) => void', description: 'Enter or a tap.' },
    { name: 'onClose', type: '() => void', description: 'Escape.' },
    { name: 'contained', type: 'boolean', description: 'Sit in the parent, not the window (the catalog).' },
  ],
  usage: '<Palette open={open} byKey={byKey} query={q} onQuery={setQ} rows={rows} selected={sel} onSelect={setSel} onRun={run} onClose={close} />',
  states: [
    { id: 'empty', title: 'Empty field: actions, boards, posts', frame: 'screen', render: pal(empty) },
    { id: 'typed', title: 'A word typed: posts, then narrowing', frame: 'screen', render: pal(typed, 'kiln') },
    { id: 'with-post', title: 'Opened on a post: its actions first', frame: 'screen', render: pal(withPost) },
    { id: 'none', title: 'Nothing matches', frame: 'screen', render: pal([], 'zzqx') },
    { id: 'focus', title: 'Keyboard focus: the cursor in the field, the highlighted row the option', frame: 'screen', render: pal(empty), force: { selector: '[data-slot="palette"] input', pseudo: ['focus-visible', 'focus'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: pal(empty), reducedMotion: true },
  ],
  reference: ['laptop-797-light/palette.png', 'laptop-797-light/palette-typed.png'],
};
export default entry;
