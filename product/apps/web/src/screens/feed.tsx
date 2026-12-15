// Show pinned posts first, then the rest by recency. Tap a row to open it, answer directly from
// the feed, or tap a project, machine or agent to narrow the list.

import { Component, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { feedChoiceReady, FeedShell } from '@humanctl/ui/blocks/feed-shell';
import { FeedSkeleton } from '@humanctl/ui/blocks/feed-skeleton';
import { PostCard } from '@humanctl/ui/blocks/post-card';
import { KeepPostTab } from '@humanctl/ui/blocks/post-text';
import { SearchScopes } from '@humanctl/ui/blocks/search-scopes';
import { useRowSwipe, type SwipeKind } from '@humanctl/ui/blocks/post-swipe';
import { EmptyState } from '@humanctl/ui/ios/empty-state';
import { LargeTitle, type LargeTitleNarrow } from '@humanctl/ui/ios/large-title';
import { NewPill } from '@humanctl/ui/ios/new-pill';
import { motionOn } from '@humanctl/ui/motion/input';
import { Notice } from '@humanctl/ui/ios/notice';
import { OFFLINE_LINE, SLOW_LINE, useSlow } from '../lib/slow';
import { SearchBar } from '@humanctl/ui/ios/search-bar';
import { breakpoints } from '@humanctl/ui/tokens/values';

import { SIGN_IN_LINE, type LoadState } from '../app';
import { track } from '../lib/analytics';
import { oneKey, openMenu, openTapback, react, setMark } from '../lib/actions';
import { postMenu } from '../lib/menus';
import { ContextMenu } from '@humanctl/ui/primitives/context-menu';
import type { PostView } from '../lib/api';
import type { Arrivals } from '../lib/arrive';
import { useGlide } from '../lib/glide';
import { choicesOf, feedOrder, feedPostOf, picturesAt, withChoicePrompt } from '../lib/posts';
import { narrowKey, narrowTap, setNarrow, useNarrow, useNarrowTaps } from '../lib/narrow';
import { go, markTapped, openPage, parse } from '../lib/route';
import { markGrow } from '../lib/grow';
import { isLight, leaveLight, LIGHT_ROWS } from '../lib/life';
import { endSearch, matchesTerms, searchBlurred, searchField, searchOn, searchOpened, searchState, searchTerms, setQuery, setScope, useSearch, type Scope } from '../lib/search';
import { dayTitle, plural } from '../lib/time';
import { openViewer } from '../lib/viewer';
import { hideAgain } from './hidden';
import { questionOf, useAnswer } from './use-answer';
import { archivePost, archivedNow, bulkApply, readNow, setRead, unreadOf, useArchivedList, type BulkAct } from '../lib/archive';
import { chooseOnly, enterSelect, exitSelect, toggleSelect, useSelect } from '../lib/select';
import { SelectBar } from '@humanctl/ui/blocks/select-bar';
import { MailboxRow } from '@humanctl/ui/blocks/mailbox-row';
import { SegmentedControl } from '@humanctl/ui/primitives/segmented-control';
import { applyFilter, filtering, setFeedFilter, TYPE_LABEL, useFeedFilter } from '../lib/feed-filter';
import { FeedFilterMenu } from './feed-filter';
import { MoreMenu, type MoreRow, type MoreShared } from './more-menu';

/**
 * Render 40 posts at a time and load more near the end. Reset to 40 when the scope or filter
 * changes. Large lists can exhaust mobile browser memory when rendered all at once.
 */
const LIST_STEP = 40;

export interface FeedScreenProps {
  covered?: boolean;
  posts: PostView[] | null;
  /** Use the store-wide Needs you count from the server because the feed holds only one page. */
  needsYou: number;
  state: LoadState;
  tabBar: ReactNode;
  onUpdate: (p: PostView) => void;
  /** The rows the "..." menu shares with every screen (Hidden, Settings). */
  menu?: MoreShared;
  /** Drawn under the large title: the "Showing hidden" row. */
  below?: ReactNode;
  /** Pulling down at the top reloads both Feed and Taste. */
  onRefresh?: () => Promise<void>;
  /** New posts as they arrive, held above the screen switch so nothing that lands while Taste shows is lost (lib/arrive.ts). */
  arrivals: Arrivals;
  /** Bumped when a snooze ends (lib/wake.ts): the list is drawn again with the post back on top. */
  wake?: number;
}


/** Isolate render failures to the affected row and report the error above the feed. */
class RowGuard extends Component<{ onError: (message: string) => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(e: Error): void {
    this.props.onError(e.message || String(e));
  }
  // Retry failed rows on the next feed render.
  override componentDidUpdate(prev: { children: ReactNode }): void {
    if (this.state.failed && prev.children !== this.props.children) this.setState({ failed: false });
  }
  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}


export function FeedScreen({ covered, posts, needsYou, state, tabBar, onUpdate, menu, below, onRefresh, arrivals }: FeedScreenProps): ReactElement {
  // Animate rows moved by a tap from their previous positions (lib/glide.ts).
  useGlide();
  const slow = useSlow(!posts && state === 'loading');
  // The search words and the scope live in one store the tab bar and the palette share (lib/search.ts); the
  // narrowing is lib/narrow.ts.
  const search = useSearch();
  const keepTab = useContext(KeepPostTab);
  const { scope, q } = search;
  const terms = searchTerms(q);
  const narrow = useNarrow();
  // The Unread tab, the type and the sort (lib/feed-filter.ts); a machine or a session is the narrowing above.
  const filter = useFeedFilter();
  const filterOn = filtering(filter);
  // Each tap that narrows or widens the feed lets the list settle in; Escape changes it at once.
  const settle = useNarrowTaps();
  const [drawError, setDrawError] = useState<string | null>(null);
  // Each new read of the feed draws it again; a row that still fails says so again.
  useEffect(() => setDrawError(null), [posts]);
  const { state: answering, busy: sending, choose } = useAnswer(onUpdate);
  // Animate a check for answers tapped on a row. Use the gray Sending button for keyboard input,
  // Reduce Motion or a second answer during the animation.
  const [settling, setSettling] = useState<{ key: string; question: string; chosen: string; landed: boolean | null } | null>(null);
  const tapChoose = (p: PostView, id: string): void => {
    if (settling || sending || !motionOn()) {
      void choose(p, id);
      return;
    }
    const turn = { key: p.key, question: questionOf(p), chosen: id, landed: null };
    setSettling(turn);
    void choose(p, id).then((ok) => setSettling((s) => (s === turn ? { ...turn, landed: ok } : s)));
  };
  const narrowTo = (n: Parameters<typeof narrowTap>[0]): void => {
    setScope('all');
    narrowTap(n);
  };
  const now = new Date();
  const title = dayTitle(now);
  // The Archived place's list, read while it shows (lib/archive.ts); every other scope reads the feed.
  const archivedList = useArchivedList(scope === 'archived');
  const source = scope === 'archived' ? archivedList : posts;
  // On touch screens, swipe left to archive or right to toggle read status. Keep the action button
  // on a closing row until it slides home, even if another row opens.
  const [swiped, setSwiped] = useState<ReadonlyMap<string, SwipeKind>>(new Map());
  const byKey = (id: string): PostView | undefined => (source ?? []).find((x) => x.key === id);
  const swipe = useRowSwipe('[data-slot="feed-shell"]', true, {
    onReveal: (id, kind) => setSwiped((m) => new Map(m).set(id, kind)),
    onHide: (id) => setSwiped((m) => { const n = new Map(m); n.delete(id); return n; }),
    onRun: (id, act, kind) => {
      const p = byKey(id);
      if (!p) return;
      track('post_swiped', { kind, ran: act });
      if (act === 'archive') void archivePost(p, !archivedNow(p), onUpdate, { via: 'swipe' });
      else void setRead(p, !readNow(p), 'toggle', onUpdate, 'swipe');
    },
    onOpened: (_id, kind) => track('post_swiped', { kind, ran: '' }),
  });
  // Each post as the registry draws it, with its arrival: dropping in, lit after the pill, its dot ringing.
  const listed = feedOrder(source ?? []).map((p) => {
    const fp = feedPostOf(p, now);
    return {
      p,
      fp: {
        ...fp,
        ...(arrivals.arriving.has(p.key) ? { arrive: true } : {}),
        ...(arrivals.lit.has(p.key) ? { lit: 0 } : {}),
        ...(arrivals.rings.has(p.key) && fp.needsYou ? { ring: 0 } : {}),
      },
    };
  });
  // Exclude archived posts from All, search, Saved and Pinned. Keep outstanding ones in Needs you.
  const all = scope === 'archived' ? listed : listed.filter((x) => !archivedNow(x.p) || (scope === 'needs' && x.fp.needsYou));
  const needs = needsYou;
  // Clear the active narrowing or Needs you filter when its last matching post leaves.
  const inNarrow = narrow ? all.filter((x) => narrowKey(x.p, narrow.by) === narrow.v) : all;
  // The filter applies on the All list only: Needs you, Saved, Pinned and Archived show what they name, and the tab, the date line and the way back exist only there.
  // While a search is open the filter steps aside, so a search finds a read post too; the tab and the date line are hidden then as well.
  const filterLive = filterOn && scope === 'all' && !searchOn(search);
  const narrowed = scope === 'all' && !searchOn(search) ? applyFilter(inNarrow, filter) : inNarrow;
  useEffect(() => {
    if (narrow && posts && posts.length && !inNarrow.length) setNarrow(null);
    if (scope === 'needs' && posts && !needs) setScope('all');
  }, [narrow, inNarrow.length, posts, scope, needs]);
  const unreadAll = all.filter((x) => unreadOf(x.p)).length;
  const shown = narrowed.filter((x) => !arrivals.held.has(x.p.key) && (scope === 'needs' ? x.fp.needsYou : scope === 'saved' ? x.p.savedAt : scope === 'pinned' ? x.p.pinnedAt : true) && matchesTerms(x.p, terms));
  const listKey = `${scope}|${narrow ? `${narrow.by}=${narrow.v}` : ''}|${terms.join(' ')}|${filter.unread}|${filter.type}|${filter.sort}`;
  const [win, setWin] = useState({ key: listKey, n: LIST_STEP });
  // The light page always shows at most 30 posts.
  const light = isLight();
  const limit = light ? LIGHT_ROWS : win.key === listKey ? win.n : LIST_STEP;
  const drawn = shown.length > limit ? shown.slice(0, limit) : shown;
  // Stop the check animation if its row disappears, as when answering from Needs you.
  // The next tap can then animate normally.
  const settlingDrawn = Boolean(settling && drawn.some(({ p }) => p.key === settling.key &&
    (p.answer ? p.answer.choiceId === settling.chosen : questionOf(p) === settling.question)));
  useEffect(() => {
    if (settling && !settlingDrawn) setSettling(null);
  }, [settling, settlingDrawn]);
  const rest = shown.length - drawn.length;

  // Limit selection to visible rows and clear it on list changes or navigation away from the feed.
  const select = useSelect();
  const [bulkBusy, setBulkBusy] = useState(false);
  const order = drawn.map((x) => x.p.key);
  useEffect(() => { exitSelect(); }, [listKey]);
  useEffect(() => exitSelect, []);
  const chosen = drawn.filter((x) => select.keys.has(x.p.key)).map((x) => x.p);
  const runBulk = (act: BulkAct): void => {
    if (bulkBusy || !chosen.length) return;
    setBulkBusy(true);
    void bulkApply(chosen, act, onUpdate).then((r) => {
      setBulkBusy(false);
      // The posts that failed stay chosen; every other one is done, and the selection ends.
      if (r.failed.length) chooseOnly(r.failed.map((p) => p.key)); else exitSelect();
    });
  };
  const more = rest > 0 && !light ? { label: `Show ${Math.min(LIST_STEP, rest)} more of ${rest}`, onMore: () => setWin({ key: listKey, n: limit + LIST_STEP }) } : undefined;

  // J and K navigate posts. J at the end loads more. Enter opens the focused row, digits 1 to 9
  // answer an ask, S toggles read status and Escape clears a filter. Ignore these shortcuts while
  // editing text or viewing an open post or attachment.
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (focusAt.current === null) return;
    const rows = document.querySelectorAll<HTMLElement>('[data-slot="post-card"][data-variant="row"]');
    const el = rows[focusAt.current];
    focusAt.current = null;
    el?.focus();
    el?.scrollIntoView({ block: 'nearest' });
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Holding J or K repeats navigation.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return;
      const at = parse(window.location.pathname);
      // Ignore feed shortcuts while the viewer covers the feed.
      if (at.screen !== 'feed' || at.post || document.querySelector('[data-slot="media-viewer"][aria-hidden="false"]')) return;
      if (e.key === 'Escape' && select.on) { e.preventDefault(); exitSelect(); return; }
      if (e.key === 'Escape') {
        // Handle one dismissal per Escape press. End search before clearing a project, machine
        // or agent filter.
        if (searchOn(searchState())) { e.preventDefault(); endSearch(); } else if (narrow) { e.preventDefault(); setScope('all'); narrowTap(null, false); } else if (scope === 'archived') { e.preventDefault(); setScope('all'); }
        return;
      }
      const rows = [...document.querySelectorAll<HTMLElement>('[data-slot="post-card"][data-variant="row"]')];
      const cur = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('[data-slot="post-card"][data-variant="row"]') : null;
      const i = cur ? rows.indexOf(cur) : -1;
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        if (e.key === 'j' && i === rows.length - 1 && more) {
          focusAt.current = i + 1;
          more.onMore();
          return;
        }
        const next = rows[e.key === 'j' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1)];
        next?.focus();
        next?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const row = cur ? drawn.find((x) => x.p.key === cur.dataset.id) : undefined;
      if (!row) return;
      const { p, fp } = row;
      // A snoozed ask still waits on the server. Its row must offer choices when
      // the number is first pressed, even if it wakes while the key is held.
      const n = Number(e.key);
      const opt = !e.repeat && n >= 1 && fp.needsYou && !fp.settled ? choicesOf(p)?.options[n - 1] : undefined;
      if (opt) {
        e.preventDefault();
        if (!select.on && cur && feedChoiceReady(cur, t, n)) void choose(p, opt.id);
        return;
      }
      const lead = fp.blocks[0]?.type === 'text' ? fp.blocks[0].text : '';
      if (oneKey(e.key, p, onUpdate, cur, fp.title, lead)) { e.preventDefault(); return; }
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        void setRead(p, !readNow(p), 'toggle', onUpdate, 'key');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const open = (p: PostView, how: 'tap' | 'reply' = 'tap'): void => {
    track('item_opened', { item_type: p.kind, harness: p.origin.harness || 'unknown', needs_you: p.needsYou, from_link: false });
    markTapped(p.key);
    // Expand the post from its row when tapping the row or Reply.
    markGrow(p.key);
    if (how === 'tap') {
      go({ screen: 'feed', post: { host: p.host, workspace: p.workspace, id: p.id } });
      return;
    }
    // Focus the reply field within the tap handler so iOS opens the keyboard.
    flushSync(() => go({ screen: 'feed', post: { host: p.host, workspace: p.workspace, id: p.id } }));
    const field = document.querySelector<HTMLTextAreaElement>('[data-slot="push-screen"] textarea');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'nearest' });
  };

  let meta: string[];
  let count: { label: string; pressed: boolean; onPress: () => void } | undefined;
  let after: string | undefined;
  let narrowLine: LargeTitleNarrow | undefined;
  if (state === 'signed-out') meta = [SIGN_IN_LINE];
  else if (drawError) meta = [`Could not draw the feed: ${drawError}`];
  else if (!posts) meta = [state === 'offline' ? OFFLINE_LINE : slow ? SLOW_LINE : 'Loading'];
  else if (narrow && inNarrow[0]) {
    // Summarize the active filter and offer to clear it, for example "3 posts in orchard · Show all 11".
    meta = [plural(narrowed.length, filterLive && filter.unread ? 'unread post' : 'post')];
    const a = inNarrow[0].fp.author;
    narrowLine = narrow.by === 'project' && a.project ? { before: ' in ', name: a.project.name, hue: a.project.hue }
      : narrow.by === 'machine' && a.machine ? { before: ' from ', name: a.machine.name, hue: a.machine.hue, glyph: a.machine.kind }
        : { before: ' by ', name: a.agent, ...(a.project ? { after: ` in ${a.project.name}` } : {}) };
    count = { label: `Show all ${all.length}`, pressed: true, onPress: () => { setFeedFilter({ unread: false, type: 'all' }); narrowTo(null); } };
  } else if (scope === 'archived') {
    // Use the same format in Archived, for example "3 archived posts · Show all 41".
    const feedCount = (posts ?? []).filter((p) => !archivedNow(p)).length;
    meta = [plural(all.length, 'archived post')];
    count = { label: `Show all ${feedCount}`, pressed: true, onPress: () => { setScope('all'); window.scrollTo({ top: 0 }); track('feed_filtered', { scope: 'all' }); } };
  } else if (filterLive) {
    // "12 unread posts · Show all 195": the filter says itself, as a narrowing does.
    const what = `${filter.unread ? 'unread ' : ''}${filter.type === 'all' ? 'post' : filter.type}`;
    meta = [plural(narrowed.length, what)];
    count = { label: `Show all ${all.length}`, pressed: true, onPress: () => { setFeedFilter({ unread: false, type: 'all' }); window.scrollTo({ top: 0 }); track('feed_filter_set', { what: 'clear' }); } };
  } else {
    // Omit the summary for the unfiltered feed. Needs you is available in the menu and the scope selector.
    meta = [];
    if (state === 'offline') after = 'offline';
  }

  // Show a summary and empty state for search, Saved and Pinned. Include key hints on devices with a keyboard.
  const findBy = terms.length > 0 || scope === 'saved' || scope === 'pinned' || scope === 'archived';
  const laptop = typeof window !== 'undefined' && window.innerWidth >= breakpoints.wide;
  const empty = source && !shown.length
    ? filterLive && !terms.length ? <EmptyState title={filter.unread && filter.type === 'all' ? 'Nothing unread' : 'No posts match'} detail={`The filter shows ${filter.unread ? 'unread ' : ''}${filter.type === 'all' ? 'posts' : TYPE_LABEL[filter.type].toLowerCase()}${narrow ? ' here' : ''}. Show all brings the rest back.`} />
    : terms.length ? <EmptyState title="No posts match" detail={`Search reads the title, the text, the agent, the project and the machine${scope !== 'all' ? `, here among ${scope === 'needs' ? 'the posts that need you' : `${scope} posts`}` : ''}.`} />
      : scope === 'saved' ? <EmptyState title="Nothing saved yet" detail={`The bookmark under a post saves it${laptop ? ', and so does B' : ''}.`} />
        : scope === 'pinned' ? <EmptyState title="Nothing pinned" detail={`Pin a post from its menu to keep it on top${laptop ? ', or press P on it' : ''}.`} />
          : scope === 'archived' ? <EmptyState title="Nothing archived" detail={`Archive takes a post off the feed without deleting it: swipe it left, or use its menu${laptop ? ', or press E on it' : ''}.`} />
          : <EmptyState title="Nothing here yet" detail={`For your first question, run ${document.documentElement.dataset.localInstall ? 'npx --no-install ' : ''}humanctl demo agenda in a second terminal.`} />
    : null;
  // Escape clears the query, then closes search. Enter or Down moves to the first post.
  const onFieldKey = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (q) setQuery(''); else endSearch();
    } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
      const first = document.querySelector<HTMLElement>('[data-slot="post-card"][data-variant="row"]');
      if (first) { e.preventDefault(); first.focus({ preventScroll: true }); }
    }
  };
  // feed_searched once a search is set down (the field's change), with how many words, never the words.
  const searched = (): void => {
    if (q.trim()) track('feed_searched', { terms: terms.length, scope, shown: shown.length });
  };

  // Show Select, the Needs you count and Archived before the shared Hidden and Settings entries.
  const moreGroups: MoreRow[][] = [
    [
      ...(posts && drawn.length && !select.on ? [{ id: 'select', label: 'Select posts', glyph: 'check' as const, onSelect: () => { enterSelect(); track('select_entered', { via: 'button' }); } }] : []),
      ...(posts && needs && scope !== 'needs' ? [{ id: 'needs', label: 'Needs you', hint: String(needs), onSelect: () => { setScope('needs'); window.scrollTo({ top: 0 }); track('feed_filtered', { needs_you: true }); } }] : []),
      ...(posts && scope !== 'archived' ? [{ id: 'archived', label: 'Archived', glyph: 'archive' as const, onSelect: () => { setScope('archived'); window.scrollTo(0, 0); track('feed_filtered', { scope: 'archived' }); } }] : []),
    ],
    menu?.rows ?? [],
  ];
  const filterMenu = posts && scope !== 'archived' ? <FeedFilterMenu entries={all.map((x) => ({ p: x.p, label: { machine: x.fp.author.machine?.name ?? x.p.host, session: `${x.fp.author.agent}${x.fp.author.project ? ` in ${x.fp.author.project.name}` : ''}` } }))} filter={filter} narrow={narrow} /> : null;

  return (
    <FeedShell
      covered={covered}
      {...(onRefresh ? { onRefresh } : {})}
      labelledBy="feed-title"
      inlineTitle={title}
      header={<><LargeTitle id="feed-title" title={title} meta={meta} {...(count ? { count } : {})} {...(after ? { after } : {})} {...(narrowLine ? { narrow: narrowLine } : {})} actions={<MoreMenu groups={moreGroups} dot={Boolean(menu?.dot)} pressed={Boolean(menu?.pressed)} />} />{below}</>}
      filter={
        // The Archived place says itself on the title's line; the scopes show for it only while a search is open.
        (searchOn(search) || (scope !== 'all' && scope !== 'archived')) && posts ? (
          <SearchScopes
            value={scope}
            onChange={(id) => {
              setScope(id as Scope);
              window.scrollTo(0, 0);
              track('feed_filtered', { scope: id });
            }}
            segments={[{ id: 'all', label: 'All' }, { id: 'needs', label: 'Needs you', ...(needs ? { count: needs } : {}) }, { id: 'saved', label: 'Saved' }, { id: 'pinned', label: 'Pinned' }]}
            {...(findBy ? { status: { ...(terms.length ? { term: q.trim() } : {}), shown: shown.length, ...(scope === 'saved' || scope === 'pinned' || scope === 'archived' ? { scope } : {}), total: all.length, onShowAll: endSearch } } : {})}
          />
        ) : posts && scope === 'all' ? (
          // Following Linear's inbox, place All and Unread with its count above the list and Filter at the right.
          <SegmentedControl
            size="chips"
            label="Show"
            value={filter.unread ? 'unread' : 'all'}
            onChange={(id) => { setFeedFilter({ unread: id === 'unread' }); window.scrollTo(0, 0); track('feed_filter_set', { what: id === 'unread' ? 'unread' : 'all' }); }}
            segments={[{ id: 'all', label: 'All' }, { id: 'unread', label: 'Unread', ...(unreadAll ? { count: unreadAll } : {}) }]}
          />
        ) : undefined
      }
      {...(filterMenu && scope === 'all' && !searchOn(search) ? { filterEnd: filterMenu } : {})}
      tabBar={select.on ? (
        <SelectBar
          count={chosen.length}
          total={order.length}
          busy={bulkBusy}
          onAll={() => chooseOnly(order)}
          onNone={() => chooseOnly([])}
          onRead={() => runBulk('read')}
          onUnread={() => runBulk('unread')}
          onArchive={() => runBulk('archive')}
          onCancel={exitSelect}
        />
      ) : (
        <>
          {tabBar}
          <SearchBar
            open={search.open}
            value={q}
            onChange={setQuery}
            onOpen={() => searchOpened()}
            onClear={() => setQuery('')}
            onKeyDown={onFieldKey}
            onFocus={searchOpened}
            onBlur={() => { searched(); searchBlurred(); }}
            fieldRef={searchField}
          />
        </>
      )}
      settle={settle}
      {...(more ? { more } : {})}
    >
      {light ? (
        <Notice
          title="Light page"
          text={`This page stopped twice in a row on this device, so it shows the newest ${LIGHT_ROWS} posts without motion or blur.`}
          action={{ label: 'Load the full page', onPress: () => { track('light_mode_left', {}); leaveLight(); } }}
        />
      ) : null}
      {!posts && state === 'offline' && onRefresh ? (
        <Notice title="Can not load the feed" text="The connection dropped or the server did not answer. It keeps trying." action={{ label: 'Try again', onPress: () => void onRefresh() }} />
      ) : null}
      {empty}
      <NewPill count={arrivals.held.size} onPress={arrivals.release} />
      {(!posts && state === 'loading') || (scope === 'archived' && !archivedList) ? <FeedSkeleton /> : null}
      {drawn.map(({ p, fp }) => (
        <RowGuard key={p.key} onError={setDrawError}>
        <ContextMenu label="Post actions" items={postMenu(p, onUpdate, fp.title, fp.blocks[0]?.type === 'text' ? fp.blocks[0].text : '', select.on ? undefined : () => { enterSelect(p.key); track('select_entered', { via: 'menu' }); })}>
        <PostCard
          post={withChoicePrompt(fp, 'row')}
          onOpen={() => open(p)}
          onReply={() => open(p, 'reply')}
          onChoose={(id) => tapChoose(p, id)}
          sending={answering(p).kind === 'sending'}
          {...(settlingDrawn && settling?.key === p.key ? { settling: { chosen: settling.chosen, landed: settling.landed, onDone: () => setSettling(null) } } : {})}
          onNarrow={(by) => narrowTo({ by, v: narrowKey(p, by) })}
          onOpenPage={(url, title) => openPage(url, title, keepTab)}
          onOpenImage={(url, _i, from) => {
            const at = picturesAt(p, fp, url);
            if (at) openViewer(at.items, at.index, from);
          }}
          onReact={(emoji) => void react(p, emoji, onUpdate)}
          onAddReaction={(a) => openTapback(p, a)}
          onSave={() => void setMark(p, 'saved', !p.savedAt, onUpdate)}
          onMore={(a) => openMenu(p, a)}
          onUnsnooze={() => void setMark(p, 'snoozed', false, onUpdate)}
          {...(swiped.has(p.key)
            ? {
                swipe: {
                  kind: swiped.get(p.key) ?? 'tray',
                  read: readNow(p),
                  onArchive: () => {
                    swipe.close();
                    track('post_swiped', { kind: swiped.get(p.key) ?? 'tray', ran: 'archive' });
                    void archivePost(p, !archivedNow(p), onUpdate, { via: 'swipe' });
                  },
                  onRead: () => {
                    swipe.close();
                    track('post_swiped', { kind: swiped.get(p.key) ?? 'tray', ran: 'read' });
                    void setRead(p, !readNow(p), 'toggle', onUpdate, 'swipe');
                  },
                },
              }
            : {})}
          onHideAgain={hideAgain}
          {...(select.on ? { select: { selected: select.keys.has(p.key), onToggle: (shift: boolean) => toggleSelect(p.key, order, shift) } } : {})}
        />
        </ContextMenu>
        </RowGuard>
      ))}
      {/* Place the Archived link after the last post, like a mailbox in iOS Mail. */}
      {posts && scope === 'all' && !narrow && !filterLive && !terms.length && !more ? (
        <MailboxRow label="Archived" glyph="archive" onOpen={() => { setScope('archived'); window.scrollTo(0, 0); track('feed_filtered', { scope: 'archived' }); }} />
      ) : null}
    </FeedShell>
  );
}
