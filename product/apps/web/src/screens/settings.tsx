// Settings opens over the current tab at /settings. Cmd or Ctrl plus comma toggles it. Back, Escape
// or tapping the selected tab closes it. Choosing another tab closes Settings and switches tabs.
//
// Device preferences live in lib/appearance.ts. Show Swipe on touch screens and Keyboard where a
// keyboard is available. Machines manages the agent tokens issued by humanctl login.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { AccentPicker, type AccentName } from '@humanctl/ui/blocks/accent-picker';
import { KeyList } from '@humanctl/ui/blocks/key-list';
import { KindBadgeSample, PullMarkSample, SettingsGlyphTile, SettingsRow, SettingsScreen, SettingsSection } from '@humanctl/ui/blocks/settings-screen';
import { ThemePicker } from '@humanctl/ui/blocks/theme-picker';
import { NavBar } from '@humanctl/ui/ios/nav-bar';
import { SegmentedControl } from '@humanctl/ui/primitives/segmented-control';
import { Switch } from '@humanctl/ui/primitives/switch';

import { track } from '../lib/analytics';
import {
  accentGet, accentSet, ACCENT_LABEL, boardTilesGet, boardTilesSet, endSealedGet, endSealedSet, lookGet, lookSet, pickedGet, pickedSet, PULL_MARK, runAutoGet, runAutoSet,
  swipeGet, swipeSet, themeGet, themeSet, TILE_BADGE, type BoardTilesShow, type SwipeKind, type Theme,
} from '../lib/appearance';
import { buildLine } from '../lib/build';
import { wantHiddenRow } from '../lib/hidden';
import { KEY_COLUMNS } from '../lib/keys';
import { back, go, type Route } from '../lib/route';
import { MachinesSection } from './machines';

// ---- where Settings was opened from ----
// Keep the full underlying address so an open post and its unsent reply survive the trip to Settings.
interface Opened { under: Route; fade: boolean; label: string; byPage: boolean }
let opened: Opened = { under: { screen: 'feed' }, fade: false, label: 'Feed', byPage: false };
let returnFocus: Element | null = null;
const subs = new Set<() => void>();
const useOpened = (): Opened => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => opened, () => opened);

/** The tab Settings sits over: the screen the page draws under it. */
export const settingsBase = (): Route => opened.under;

/** Open Settings over the current screen. Keyboard navigation fades in place. */
export function openSettings(from: Route, byKey: boolean): void {
  const under: Route = from.screen === 'taste' || from.screen === 'feed' ? from : { screen: 'feed' };
  const overPost = from.screen === 'feed' && Boolean(from.post);
  opened = { under, fade: byKey, label: overPost ? 'Back' : under.screen === 'taste' ? 'Taste' : 'Feed', byPage: true };
  returnFocus = document.activeElement;
  for (const s of subs) s();
  track('settings_opened', { by_key: byKey, from_link: false });
  go({ screen: 'settings' }, 'push');
}

/** Back to the address it was opened over: history back when the page pushed the entry, else the tab's address. */
export function closeSettings(): void {
  back(opened.under);
}

/** Open /taste#hidden with the Hidden section visible even when nothing is hidden. */
function openHidden(): void {
  wantHiddenRow();
  go({ screen: 'taste' }, 'replace');
  window.history.replaceState(window.history.state, '', '/taste#hidden');
  window.scrollTo(0, 0);
}

const SWIPE_SAYS: Record<SwipeKind, string> = {
  tray: 'A round button on each side: Archive when you swipe left, Read when you swipe right. A full swipe does it.',
  sides: 'No button stays out: swipe left past the mark to archive, right to mark read or unread.',
  blocks: 'A colored block as tall as the post on each side. A full swipe does it.',
};
const RUN_SAYS = { tap: 'When a section is done the next board waits for Continue.', auto: 'When a section is done the next board opens after 3 seconds. A tap anywhere else stops it.' };
const TILES_SAYS = { loves: 'In the grid, a board without a cover shows four cards you answered Love or Like, then its first cards.', first: "In the grid, a board without a cover shows its first four cards." };
const END_SAYS = { show: 'When a round ends, the predictions show beside your answers.', sealed: 'When a round ends, the predictions stay behind a button.' };

export function SettingsPanel({ open }: { open: boolean }): ReactElement {
  const o = useOpened();
  // Each choice is read from storage when the screen opens and kept here while it is open.
  const [theme, setTheme] = useState<Theme>(themeGet);
  const [accent, setAccent] = useState(accentGet);
  const [picked, setPicked] = useState(pickedGet);
  const [badge, setBadge] = useState(() => lookGet(TILE_BADGE));
  const [pull, setPull] = useState(() => lookGet(PULL_MARK));
  const [swipe, setSwipe] = useState<SwipeKind>(swipeGet);
  const [runAuto, setRunAuto] = useState(runAutoGet);
  const [sealed, setSealed] = useState(endSealedGet);
  const [tiles, setTiles] = useState(boardTilesGet);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setTheme(themeGet()); setAccent(accentGet()); setPicked(pickedGet()); setBadge(lookGet(TILE_BADGE)); setPull(lookGet(PULL_MARK));
      setSwipe(swipeGet()); setRunAuto(runAutoGet()); setSealed(endSealedGet());
      // Count reloads and browser navigation to /settings as from_link.
      if (!o.byPage) track('settings_opened', { by_key: false, from_link: true });
      opened = { ...opened, byPage: false };
      document.title = 'Settings · humanctl';
      if (o.byPage) document.querySelector<HTMLElement>('[data-slot="settings-screen"] [data-slot="nav-bar"] button')?.focus({ preventScroll: true });
    }
    if (!open && wasOpen.current) {
      document.title = 'humanctl';
      const f = returnFocus;
      returnFocus = null;
      if (f instanceof HTMLElement && f.isConnected) f.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open, o.byPage]);

  // Handle Cmd or Ctrl plus comma and Escape in the window capture phase.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === ',') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (open) closeSettings();
        else openSettings(parseHere(), true);
        return;
      }
      if (!open || e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeSettings();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <SettingsScreen
      open={open}
      fade={o.fade}
      labelledBy="settings-title"
      bar={<NavBar title="Settings" back={{ label: o.label, onClick: closeSettings }} hairline />}
      footnote="Machines are kept on the server; the rest is kept on this device. Boards follow the theme and the accent."
    >
      <SettingsSection title="Appearance">
        <ThemePicker value={theme} onChange={(t) => { themeSet(t); setTheme(t); }} />
        <SettingsRow title="Accent" right={ACCENT_LABEL[accent]} />
        <AccentPicker
          value={accent}
          picked={picked}
          onChange={(a: AccentName) => { accentSet(a); setAccent(a); }}
          onPick={(hex) => { if (pickedSet(hex)) { setPicked(pickedGet()); setAccent('custom'); } }}
        />
      </SettingsSection>
      <SettingsSection title="Feed">
        <SettingsRow
          icon={<KindBadgeSample on={badge} />}
          title="Kind badge on tiles"
          sub="Question, chart, check or document, on the corner of each tile."
          right={<Switch label="Kind badge on tiles" checked={badge} onCheckedChange={(on) => { lookSet(TILE_BADGE, on); setBadge(on); }} />}
        />
        <SettingsRow
          icon={<PullMarkSample accent={pull} />}
          title="Pull to refresh mark"
          sub="The dial that draws as you pull the feed down."
          wide
          right={
            <SegmentedControl
              size="regular"
              label="Pull to refresh mark"
              value={pull ? 'accent' : 'icon'}
              segments={[{ id: 'icon', label: 'Icon colors' }, { id: 'accent', label: 'Accent' }]}
              onChange={(v) => { lookSet(PULL_MARK, v === 'accent'); setPull(v === 'accent'); }}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Swipe" device="touch">
        <SettingsRow
          title="Swipe on a post"
          sub={SWIPE_SAYS[swipe]}
          wide
          right={
            <SegmentedControl
              size="regular"
              label="Swipe on a post"
              value={swipe}
              segments={[{ id: 'tray', label: 'Buttons' }, { id: 'sides', label: 'Swipe only' }, { id: 'blocks', label: 'Blocks' }]}
              onChange={(v) => { const k = v as SwipeKind; swipeSet(k); setSwipe(k); }}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Up next">
        <SettingsRow
          title="After a section"
          sub={RUN_SAYS[runAuto ? 'auto' : 'tap']}
          wide
          right={
            <SegmentedControl
              size="regular"
              label="After a section"
              value={runAuto ? 'auto' : 'tap'}
              segments={[{ id: 'tap', label: 'Wait for a tap' }, { id: 'auto', label: 'Open by itself' }]}
              onChange={(v) => { runAutoSet(v === 'auto'); setRunAuto(v === 'auto'); }}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Predictions">
        <SettingsRow
          title="When a round ends"
          sub={END_SAYS[sealed ? 'sealed' : 'show']}
          wide
          right={
            <SegmentedControl
              size="regular"
              label="When a round ends"
              value={sealed ? 'sealed' : 'show'}
              segments={[{ id: 'show', label: 'Show them' }, { id: 'sealed', label: 'Keep them sealed' }]}
              onChange={(v) => { endSealedSet(v === 'sealed'); setSealed(v === 'sealed'); }}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Taste">
        <SettingsRow
          title="Board tiles show"
          sub={TILES_SAYS[tiles]}
          wide
          right={
            <SegmentedControl
              size="regular"
              label="Board tiles show"
              value={tiles}
              segments={[{ id: 'loves', label: 'Your Loves and Likes' }, { id: 'first', label: 'The first cards' }]}
              onChange={(v) => { const k = v as BoardTilesShow; boardTilesSet(k); setTiles(k); }}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Hidden">
        <SettingsRow
          href="/taste#hidden"
          onOpen={openHidden}
          icon={<SettingsGlyphTile glyph="eyeOff" />}
          title="Hidden posts and boards"
          sub="What is hidden, and the Touch ID lock. On Taste."
        />
      </SettingsSection>
      <MachinesSection open={open} />
      <SettingsSection title="Keyboard" device="pointer">
        <KeyList columns={KEY_COLUMNS} />
      </SettingsSection>
      {/* Which humanctl this is: the build's commit and date, plain text. */}
      <SettingsSection>
        <SettingsRow title="Version" sub={buildLine()} />
      </SettingsSection>
    </SettingsScreen>
  );
}

/** The screen under the page now, for a key that opens Settings. */
function parseHere(): Route {
  const p = window.location.pathname.split('/').filter(Boolean);
  if (p[0] === 'taste') return { screen: 'taste' };
  if (p[0] === 'i' && p.length === 4) return { screen: 'feed', post: { host: p[1]!, workspace: p[2]!, id: p[3]! } };
  return { screen: 'feed' };
}
