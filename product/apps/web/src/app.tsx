// Feed and Taste share live updates from the signed-in session (lib/live.ts). Posts open over the
// feed. Keep request errors inside the app frame.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { MediaViewer } from '@humanctl/ui/blocks/media-viewer';
import { TabBar, type TabBarItem } from '@humanctl/ui/ios/tab-bar';
import { Toast } from '@humanctl/ui/ios/toast';
import { Notice } from '@humanctl/ui/ios/notice';
import { EmptyState } from '@humanctl/ui/ios/empty-state';
import { TapGroup } from '@humanctl/ui/primitives/pressable';
import type { MoreShared } from './screens/more-menu';
import { breakpoints } from '@humanctl/ui/tokens/values';

import { track } from './lib/analytics';
import { snoozing } from './lib/actions';
import { useArrivals } from './lib/arrive';
import { setBadge } from './lib/badge';
import { prefetchBoard } from './lib/board-chunk';
import { bootBoardsCopy, dropBoardsCopies, writeBoardsCopy } from './lib/boards-copy';
import { bootFeedCopy, dropFeedCopy, writeFeedCopy } from './lib/feed-copy';
import { api, checkAccount, onPostSignOut, type BoardSummary, type PostView, type Result } from './lib/api';
import { hiddenOn, setHiddenSummary, useHidden } from './lib/hidden';
import { putCurrent, setCurrent, type UpdatePost } from './lib/current-post';
import { begin, land } from './lib/ticket';
import { crumb, feedDrawn, feedRead } from './lib/life';
import { keepLock } from './lib/lock';
import { useLive } from './lib/live';
import { go, useRoute } from './lib/route';
import { endSearch, endTasteSearch, useSearch, useTasteSearch } from './lib/search';
import { useToast } from './lib/toast';
import { useWake } from './lib/wake';
import { closeViewer, pageViewer, shareItem, useViewer } from './lib/viewer';
import { ActionsLayer } from './screens/actions';
import { BoardGate } from './screens/board-gate';
import { FeedScreen } from './screens/feed';
import { LinkScreen } from './screens/link';
import { HiddenShowing, HiddenTaste, setHiddenRefresh, useHiddenMore } from './screens/hidden';
import { PaletteScreen } from './screens/palette';
import { useVoiceTab } from './screens/use-voice';
import { PostScreen } from './screens/post';
import { SessionsScreen } from './screens/sessions';
import { closeSettings, openSettings, settingsBase, SettingsPanel } from './screens/settings';
import { TasteScreen } from './screens/taste';
import { acceptArchiveRead, archiveRead, keepReads, listPut, replaceArchived, setArchiveRefresh, useArchiveFeed, useArchivedList } from './lib/archive';

export type LoadState = 'loading' | 'ok' | 'offline' | 'signed-out';

/** Show this message when the server requires sign-in. */
export const SIGN_IN_LINE = 'Signed out, reload the page to sign in';


export function App(): ReactElement {
  const route = useRoute();
  const view = useViewer();
  const voice = useVoiceTab();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const toast = useToast();
  // On the feed or Taste, the board chunk loads once the browser is idle, so opening a board does not wait for it.
  const onTabs = route.screen === 'feed' || route.screen === 'taste';
  useEffect(() => (onTabs ? prefetchBoard() : undefined), [onTabs]);
  // Display the cached feed immediately on startup until fresh data arrives (lib/feed-copy.ts).
  const [copy] = useState(() => bootFeedCopy(window.location.pathname));
  const [feedItems, setFeed] = useState<PostView[] | null>(copy?.feed ?? null);
  const feed = useArchiveFeed(feedItems);
  // A read from the server has landed (the copy drawn at once is not one).
  const [readFeed, setReadFeed] = useState(false);
  // The feed was read with hidden things showing: its first such read brings no arrivals (lib/arrive.ts).
  const [feedHidden, setFeedHidden] = useState(false);
  // The board list this device saw last, drawn at once too; the first read from the server replaces it.
  const [boardsCopy] = useState(() => bootBoardsCopy());
  const [boards, setBoards] = useState<BoardSummary[] | null>(boardsCopy);
  const [readBoards, setReadBoards] = useState(false);
  const readBoardsNow = useRef(false);
  // Use the server's Needs you count across the whole store because the feed holds only one page.
  const [needsYou, setNeedsYou] = useState(copy?.needsYou ?? 0);
  const [state, setState] = useState<LoadState>('loading');
  // Bumps on every read, so a screen that keeps its own copy (the board) reads again too.
  const [tick, setTick] = useState(0);

  const signedOut = state === 'signed-out';
  // A queued refresh can start before React paints the sign-out notice.
  const rejoining = useRef(false);
  const signOut = useCallback(() => {
    rejoining.current = true;
    // An older successful read may still be in flight when a write loses access.
    land(begin());
    if (!readBoardsNow.current) setBoards(null);
    dropBoardsCopies();
    dropFeedCopy();
    setState('signed-out');
  }, []);
  useEffect(() => onPostSignOut(signOut), [signOut]);

  const refresh = useCallback(async function refreshFeed(): Promise<void> {
    // Discard responses requested under a previous Hidden setting. The switch triggers a fresh request.
    const asked = hiddenOn();
    const visibility = archiveRead();
    const began = Date.now();
    // Every read, from live, a pull, the Hidden switch, Archive and the board screens, takes a ticket; one older than
    // the newest applied read or write is dropped (lib/ticket.ts).
    const ticket = begin();
    const account = checkAccount();
    // An account refusal must hide the page even if the other request stalls.
    const guard = async <T,>(read: Promise<Result<T>>): Promise<Result<T>> => {
      const result = await read;
      if (!result.ok && result.signedOut) account.refuse();
      return result;
    };
    // An open thread can come from Archived. Its previous copy may now be hidden.
    const resume = rejoining.current;
    const [f, b, a] = await Promise.all([
      guard(api.feed()), guard(api.boards()),
      resume && visibility.cached ? guard(api.archived()) : undefined,
    ]);
    if (asked !== hiddenOn()) return;
    if (!land(ticket, () => void refreshFeed())) return;
    if (resume) {
      if (!f.ok || !b.ok || (a && !a.ok)) return;
      const now = archiveRead();
      if (now.version !== visibility.version || now.cached !== visibility.cached) {
        void refreshFeed();
        return;
      }
      if (a) replaceArchived(a.data.items, visibility.version, began);
      rejoining.current = false;
    }
    if (f.ok && b.ok) account.confirm();
    if (f.ok && acceptArchiveRead(f.data.items, visibility.version)) {
      feedRead(f.data.items.length);
      setReadFeed(true);
      setFeed(keepReads(f.data.items, began));
      setFeedHidden(asked);
      setNeedsYou(f.data.needsYou);
      setHiddenSummary(f.data.hidden);
      // Only a plain read with no visibility writes in flight can refill the copy (lib/feed-copy.ts).
      if (!visibility.pending) writeFeedCopy(f.data.items, f.data.needsYou, asked);
      // Refresh the lock state and the challenge for the next prompt.
      keepLock();
    }
    if (b.ok) {
      setBoards(b.data.boards);
      readBoardsNow.current = true;
      setReadBoards(true);
      writeBoardsCopy(b.data.boards);
    }
    setState(f.ok && b.ok ? 'ok' : 'offline');
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useLive(refresh, state !== 'signed-out');
  // Hidden things on or off: read again under the new setting. Until that lands, nothing hidden is drawn while off.
  const hidden = useHidden();
  const hiddenMore = useHiddenMore();
  useEffect(() => {
    setHiddenRefresh(refresh);
  }, [refresh]);
  const firstHidden = useRef(true);
  useEffect(() => {
    if (firstHidden.current) { firstHidden.current = false; return; }
    void refresh();
  }, [hidden.on, refresh]);
  useEffect(() => setCurrent(feed), [feed]);
  const shownFeed = useMemo(() => (feed && !hidden.on ? feed.filter((p) => !p.hidden) : feed), [feed, hidden.on]);
  // New posts and woken snoozes, held here above the screen switch: what lands while Taste or a board shows is still
  // known when the feed comes back, and a snooze that ends toasts on any screen (lib/arrive.ts, lib/wake.ts).
  const woken = useWake(shownFeed);
  const wake = woken.tick;
  const arrivals = useArrivals(shownFeed, (p) => p.needsYou && !p.answer && !snoozing(p), feedHidden, wake, route.screen === 'feed', woken.back);
  const shownBoards = useMemo(() => (boards && !hidden.on ? boards.filter((b) => !b.hidden) : boards), [boards, hidden.on]);
  // Remove hidden posts from the Needs you count in the same render that hides their rows, then
  // replace the count on refresh. The server already excludes snoozed posts from its count.
  const shownNeeds = useMemo(
    () => (feed && !hidden.on ? Math.max(0, needsYou - feed.filter((p) => p.hidden && p.needsYou && !snoozing(p)).length) : needsYou),
    [feed, hidden.on, needsYou],
  );

  // Update the installed app badge only when Hidden is off (lib/badge.ts).
  useEffect(() => {
    if (feed !== null && !hidden.on) setBadge(shownNeeds);
  }, [feed, hidden.on, shownNeeds]);

  // Keep the underlying tab visible and selected while Settings is open.
  const settingsOpen = route.screen === 'settings';
  const base = settingsOpen ? settingsBase() : route;
  const tab = base.screen === 'feed' || base.screen === 'sessions' ? 'feed' : 'taste';
  /** Pulling down at the top of Feed or Taste reloads both. */
  const pull = useCallback(async (): Promise<void> => {
    track('feed_refreshed', { tab, how: 'pull' });
    await refresh();
  }, [refresh, tab]);
  const onPull = state === 'signed-out' ? {} : { onRefresh: pull };

  /** Replaces one post in place after a write, before the next read lands. */
  const update = useCallback<UpdatePost>((p, change) => {
    putCurrent(p, change);
    setFeed((list) => (list ? list.map((x) => (x.key === p.key ? change?.(x) ?? p : x)) : list));
    listPut(p, change);
  }, []);
  // An unarchive reads the feed again.
  useEffect(() => setArchiveRefresh(refresh), [refresh]);

  // Record the first feed render, tab changes and opened posts for diagnostics (lib/life.ts).
  // Measure page_ready on the first server response, skipping any cached paint.
  const loaded = readFeed && feed !== null;
  useEffect(() => {
    if (loaded) feedDrawn(tab);
    // Once, when the first feed lands.
  }, [loaded]);
  const openKey = base.screen === 'feed' && base.post ? `${base.post.host}/${base.post.workspace}/${base.post.id}` : '';
  const seenTab = useRef(tab);
  useEffect(() => {
    if (seenTab.current !== tab) crumb('tab', tab);
    seenTab.current = tab;
  }, [tab]);
  const seenOpen = useRef(openKey);
  useEffect(() => {
    if (seenOpen.current !== openKey) crumb(openKey ? 'open' : 'close');
    seenOpen.current = openKey;
  }, [openKey]);
  // On phones, the tab bar collapses to a Feed button that ends the search.
  const search = useSearch();
  const post = base.screen === 'feed' ? base.post : undefined;
  const at = (p: PostView): boolean => Boolean(post && p.host === post.host && p.workspace === post.workspace && p.id === post.id);
  const fromFeed = post ? shownFeed?.find(at) : undefined;
  // After Show all, Forward can return to a locked archived post. On Show, fetch it here if the list is closed.
  const archivedItems = useArchivedList(Boolean(!signedOut && post && !fromFeed && hidden.on && search.scope !== 'archived'));
  const open = post ? fromFeed ?? archivedItems?.find(at) : undefined;
  const tasteSearch = useTasteSearch();
  const searching = (route.screen === 'feed' && !route.post && search.open) || (route.screen === 'taste' && !route.profile && tasteSearch.open);
  // The Taste badge counts visible boards that are new or have changed since the last visit.
  // Archived boards only appear in search results.
  const listed = useMemo(() => (shownBoards ? shownBoards.filter((b) => !b.archived) : shownBoards), [shownBoards]);
  const archivedBoards = useMemo(() => (shownBoards ?? []).filter((b) => b.archived), [shownBoards]);
  const fresh = (listed ?? []).filter((b) => b.fresh).length;
  // Show the Needs you badge on the Feed tab whenever the feed list is off screen.
  const feedList = route.screen === 'feed' && !route.post;
  const waiting = feedList ? 0 : shownNeeds;
  const tabs: TabBarItem[] = useMemo(
    () => [
      { id: 'feed', label: 'Feed', glyph: 'feed', ...(waiting ? { badge: { count: waiting, label: `${waiting} need${waiting === 1 ? 's' : ''} you` } } : {}) },
      { id: 'taste', label: 'Taste', glyph: 'taste', ...(fresh ? { badge: { count: fresh, label: `${fresh} new` } } : {}) },
    ],
    [fresh, waiting],
  );
  const select = (id: string): void => {
    // In Settings, the selected tab acts as Back. Choosing another tab opens it at the top and closes Settings.
    if (settingsOpen && id === tab) { closeSettings(); return; }
    if (settingsOpen) { go(id === 'feed' ? { screen: 'feed' } : { screen: 'taste' }, 'replace'); window.scrollTo(0, 0); return; }
    if (searching && window.innerWidth < breakpoints.wide) {
      if (route.screen === 'taste') endTasteSearch(); else endSearch();
      return;
    }
    if (id === tab && route.screen !== 'board' && route.screen !== 'sessions' && !(route.screen === 'feed' && route.post) && !(route.screen === 'taste' && route.profile)) {
      // A second tap on the tab jumps to the top.
      window.scrollTo(0, 0);
      return;
    }
    track('tab_switched', { tab: id });
    go(id === 'feed' ? { screen: 'feed' } : { screen: 'taste' }, 'replace');
    // Reset the window scroll position when switching tabs.
    if (id !== tab) window.scrollTo(0, 0);
  };
  const tabBar = <TabBar tabs={tabs} current={tab} collapsed={searching} onSelect={select} />;

  // Close the media viewer immediately when Hidden turns off if the displayed item requires ?hidden=1.
  const viewerHidden = !hidden.on && view.items.some((it) => /[?&]hidden=1(&|$)/.test(it.url));
  useEffect(() => {
    if (viewerHidden && view.open) closeViewer();
  }, [viewerHidden, view.open]);
  const viewer = (
    <MediaViewer
      open={view.open && !viewerHidden}
      items={view.items}
      index={view.index}
      onIndex={pageViewer}
      onClose={closeViewer}
      {...(view.share ? { onShare: (item) => void shareItem(item) } : {})}
      from={view.from}
      layer={view.layer}
    />
  );
  // Raise the shared toast above the answer strip, media viewer, Settings or Taste profile.
  const covered = settingsOpen || (base.screen === 'feed' && Boolean(base.post)) || view.open || (base.screen === 'taste' && Boolean(base.profile));
  const toastEl = <Toast message={toast.message} {...(toast.action ? { action: toast.action } : {})} raised={covered} />;
  // humanctl login's page stands alone: no tabs, nothing under it.
  if (route.screen === 'link') return <><LinkScreen code={route.code} />{toastEl}</>;
  // On boards, only the Feed tab keeps its Needs you badge.
  if (base.screen === 'board') {
    // At 900 px and up, the rail ends with All cards, or Swipe cards in the grid.
    const grid = base.view === 'grid';
    const boardId = base.boardId;
    const onRail = (id: string): void => { if (id === 'view') go(grid ? { screen: 'board', boardId } : { screen: 'board', boardId, view: 'grid' }); else select(id); };
    // Below 900 px the grid uses a bottom bar with Swipe cards as its third tab.
    const rail = <TabBar tabs={tabs.map((t) => ({ id: t.id, label: t.label, glyph: t.glyph, ...(t.id === 'feed' && t.badge ? { badge: t.badge } : {}) }))} current={tab} onSelect={onRail} extra={{ id: 'view', label: grid ? 'Swipe cards' : 'All cards', glyph: grid ? 'cards' : 'grid' }} extraOnPhone={grid} />;
    return <><BoardGate boardId={boardId} {...(base.run ? { run: base.run } : {})} {...(grid ? { grid: true } : {})} tick={tick} rail={rail} signedOut={state === 'signed-out'} />{viewer}{toastEl}</>;
  }
  // A cached post is editable even before the first successful GET.
  const reconnect = document.documentElement.dataset.humanctlProfile !== 'signed-out' ? (
    <Notice
      title="Signed out"
      text="Sign in again with the same account in another tab, then try again here. Reloading clears unsent replies."
      action={{ label: 'Try again', onPress: () => void refresh() }}
    />
  ) : <EmptyState title={SIGN_IN_LINE} />;
  if (signedOut && base.screen === 'taste') return reconnect;
  // Feed and Boards share the Hidden and Settings menu rows. Omit Hidden when nothing is hidden.
  const more: MoreShared = {
    rows: [...hiddenMore.rows, { id: 'settings', label: 'Settings', glyph: 'gear', onSelect: () => openSettings(route, false) }],
    dot: hiddenMore.dot,
    pressed: hiddenMore.pressed,
  };
  const settings = <SettingsPanel open={settingsOpen} />;
  // The palette reaches what the page shows: no hidden post or board while hidden things are off.
  const palette = <PaletteScreen onOpenChange={setPaletteOpen} posts={shownFeed} boards={shownBoards} needsYou={shownNeeds} onUpdate={update} viewerOpen={view.open} />;
  // While Hidden is on, show hidden boards under the Hidden row and omit them from the main list.
  if (base.screen === 'taste') {
    return (
      <>
        <TasteScreen saved={Boolean(boards) && !readBoards} boards={listed && listed.filter((b) => !b.hidden)} archived={archivedBoards.filter((b) => !b.hidden)} titled={listed} shown={listed?.length ?? 0} hiddenBoards={hidden.summary?.boards ?? 0} state={state} tabBar={tabBar} tick={tick} profileOpen={Boolean(base.profile)} menu={more} after={<HiddenTaste boards={shownBoards ?? []} />} {...onPull} />
        {settings}
        {viewer}
        {palette}
        {toastEl}
      </>
    );
  }
  return (
    <>
      <TapGroup>
        <PostScreen voice={voice} signedOut={signedOut} canRecord={route.screen === 'feed' && loaded && state !== 'signed-out' && !view.open && !paletteOpen} post={open} wanted={Boolean(post)} loaded={feed !== null} onUpdate={update}>
          {(covered) => signedOut ? reconnect : <FeedScreen covered={covered} posts={shownFeed} needsYou={shownNeeds} state={state} tabBar={tabBar} onUpdate={update} menu={more} below={<HiddenShowing />} arrivals={arrivals} wake={wake} {...onPull} />}
        </PostScreen>
      </TapGroup>
      {!signedOut && (
        <>
          <SessionsScreen open={route.screen === 'sessions'} tick={tick} />
          <ActionsLayer posts={shownFeed} onUpdate={update} />
          {settings}
          {viewer}
          {palette}
          {toastEl}
        </>
      )}
    </>
  );
}
