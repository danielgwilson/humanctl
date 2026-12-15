import { AccentPicker } from '../../src/blocks/accent-picker';
import { KeyList } from '../../src/blocks/key-list';
import { KindBadgeSample, PullMarkSample, SettingsGlyphTile, SettingsRow, SettingsScreen, SettingsSection } from '../../src/blocks/settings-screen';
import { ThemePicker } from '../../src/blocks/theme-picker';
import { NavBar } from '../../src/ios/nav-bar';
import { SegmentedControl } from '../../src/primitives/segmented-control';
import { Switch } from '../../src/primitives/switch';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const screen = (opts: { badge?: boolean; accentMark?: boolean; fade?: boolean } = {}) => () => (
  <SettingsScreen
    open
    contained
    fade={opts.fade ?? false}
    labelledBy="settings-title"
    bar={<NavBar title="Settings" back={{ label: 'Feed', onClick: noop }} hairline />}
    footnote="These are kept on this device. Boards follow the theme and the accent."
  >
    <SettingsSection title="Appearance">
      <ThemePicker value="auto" onChange={noop} />
      <SettingsRow title="Accent" right="Indigo" />
      <AccentPicker value="indigo" picked="" onChange={noop} onPick={noop} />
    </SettingsSection>
    <SettingsSection title="Feed">
      <SettingsRow
        icon={<KindBadgeSample on={opts.badge ?? false} />}
        title="Kind badge on tiles"
        sub="Question, chart, check or document, on the corner of each tile."
        right={<Switch label="Kind badge on tiles" checked={opts.badge ?? false} onCheckedChange={noop} />}
      />
      <SettingsRow
        icon={<PullMarkSample accent={opts.accentMark ?? false} />}
        title="Pull to refresh mark"
        sub="The dial that draws as you pull the feed down."
        wide
        right={<SegmentedControl size="regular" label="Pull to refresh mark" value={opts.accentMark ? 'accent' : 'icon'} segments={[{ id: 'icon', label: 'Icon colors' }, { id: 'accent', label: 'Accent' }]} onChange={noop} />}
      />
    </SettingsSection>
    <SettingsSection title="Swipe" device="touch">
      <SettingsRow title="Swipe on a post" sub="Snooze and Save as two round buttons. A full swipe saves." wide right={<SegmentedControl size="regular" label="Swipe on a post" value="tray" segments={[{ id: 'tray', label: 'Two buttons' }, { id: 'sides', label: 'One a side' }, { id: 'blocks', label: 'Two blocks' }]} onChange={noop} />} />
    </SettingsSection>
    <SettingsSection title="Hidden">
      <SettingsRow href="/taste#hidden" onOpen={noop} icon={<SettingsGlyphTile glyph="eyeOff" />} title="Hidden posts and boards" sub="What is hidden, and the Touch ID lock. On Taste." />
    </SettingsSection>
    <SettingsSection title="Keyboard" device="pointer">
      <KeyList columns={[[{ title: 'Feed', rows: [{ what: 'Open the post', keys: ['Enter'] }] }], [{ title: 'Anywhere', rows: [{ what: 'Settings', keys: ['⌘', ','] }] }]]} />
    </SettingsSection>
  </SettingsScreen>
);

const entry: CatalogEntry = {
  item: 'settings-screen',
  summary: 'The Settings screen: pushed over the tab it was opened from (slides in from the right, or fades in place when a key opened it), headed sections of grouped rows, and a line at the end. From 900 px it starts beside the rail in the feed\'s column. SettingsSection shows Swipe on a touch screen and Keyboard with a fine pointer only.',
  props: [
    { name: 'open', type: 'boolean', description: 'On screen, or slid off to the right.' },
    { name: 'fade', type: 'boolean', description: 'Opened by a key: it fades in place and fades out.' },
    { name: 'bar', type: 'ReactNode', description: 'A NavBar.' },
    { name: 'children', type: 'ReactNode', description: 'SettingsSection items, each a heading over a box of SettingsRow items.' },
    { name: 'footnote', type: 'string', description: 'The line under the last section.' },
    { name: 'labelledBy', type: 'string', description: 'The id that names the screen.' },
    { name: 'contained', type: 'boolean', description: 'Fill its parent frame (the catalog).' },
  ],
  usage: '<SettingsScreen open={open} bar={<NavBar title="Settings" back={...} hairline />} footnote="These are kept on this device."><SettingsSection title="Feed"><SettingsRow title="Kind badge on tiles" right={<Switch ... />} /></SettingsSection></SettingsScreen>',
  states: [
    { id: 'top', title: 'The top: Appearance and Feed', frame: 'screen', render: screen() },
    { id: 'looks-on', title: 'Kind badge on, accent pull mark', frame: 'screen', render: screen({ badge: true, accentMark: true }) },
    { id: 'focus', title: 'Keyboard focus on the Hidden row', frame: 'screen', render: screen(), force: { selector: '[data-slot="settings-row"][href]', pseudo: ['focus-visible'] }, devices: ['laptop'] },
    { id: 'reduced-motion', title: 'Opened by a key, reduced motion', frame: 'screen', render: screen({ fade: true }), reducedMotion: true },
  ],
  reference: ['phone-956-light/settings.png', 'laptop-797-light/settings.png', 'laptop-797-dark/settings-end.png'],
};
export default entry;
