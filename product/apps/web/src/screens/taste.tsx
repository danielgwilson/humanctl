import { storageKey } from '@humanctl/board/storage';
// Taste shows the streak, voting days, profile and Up next above the board list. Request the profile
// from GET /api/taste-profile while Taste is visible and open it at /taste?profile=1. Up next uses
// the current run on this device (lib/run.ts).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { daysOf, profileLine, type Day } from '@humanctl/board/days';
import { profileView } from '@humanctl/board/profile';
import { BoardGroups, BoardList, type BoardListRow } from '@humanctl/ui/blocks/board-list';
import { BoardTiles } from '@humanctl/ui/blocks/board-tiles';
import { FeedShell } from '@humanctl/ui/blocks/feed-shell';
import { TasteFilterSheet, type TasteFilterSection } from '@humanctl/ui/blocks/taste-filter';
import { TasteProfile as ProfileBody } from '@humanctl/ui/blocks/taste-profile';
import { TasteRow } from '@humanctl/ui/blocks/taste-row';
import { BoardListSkeleton } from '@humanctl/ui/blocks/board-skeleton';
import { EmptyState } from '@humanctl/ui/ios/empty-state';
import { Notice } from '@humanctl/ui/ios/notice';
import { LargeTitle } from '@humanctl/ui/ios/large-title';
import { NavBar } from '@humanctl/ui/ios/nav-bar';
import { PushScreen } from '@humanctl/ui/ios/push-screen';
import { hueOf } from '@humanctl/ui/ios/avatar-tile';
import { IconButton } from '@humanctl/ui/primitives/icon-button';
import { SegmentedControl } from '@humanctl/ui/primitives/segmented-control';
import { SearchBar } from '@humanctl/ui/ios/search-bar';
import { MoreMenu, type MoreRow, type MoreShared } from './more-menu';

import { SIGN_IN_LINE, type LoadState } from '../app';
import { StreakTop } from './streak-top';
import { track } from '../lib/analytics';
import { api, type BoardSummary, type MachineView, type TasteProfile } from '../lib/api';
import { hiddenOn, useHidden } from '../lib/hidden';
import { askRun, runLoad, runSave, type RunReply } from '../lib/run';
import { boardTilesGet, onBoardTiles } from '../lib/appearance';
import { boardRow, boardTile, groupedRows } from '../lib/boards';
import { back as goBack, go, onRouteChange } from '../lib/route';
import { machineName } from '../lib/posts';
import { sessionNamer } from '../lib/sessions';
import { FACET_LABEL, facetsActive, facetValues, GROUP_LABEL, groupBoards, groupGet, groupSet, inFacets, inStatus, SORT_LABEL, SORT_MENU, STAGE_LABEL, stageCounts, statusCounts, statusGet, statusSet, sortGet, sortSet, viewGet, viewSet, type BoardStatus, type FacetKind, type Facets, type GroupBy, type SortBy, type Stage, type ViewAs } from '../lib/taste-groups';
import { boardMatches, endTasteSearch, searchTerms, setTasteQuery, tasteSearchBlurred, tasteSearchField, tasteSearchOpened, useBoardHits, useTasteSearch } from '../lib/search';
import { OFFLINE_LINE, SLOW_LINE, useSlow } from '../lib/slow';
import { plural } from '../lib/time';

// Keep expanded project groups when returning from a board during this visit.
const openGroups = new Set<string>();
// Keep project, machine and agent filters when returning from a board. Clear them on a new visit
// so earlier filters cannot unexpectedly hide boards.
let pickedFacets: Facets = {};

export interface TasteScreenProps {
  /** The main list: the boards shown that are not hidden (hidden ones sit under the Hidden row). */
  boards: BoardSummary[] | null;
  /** Archived boards appear only in search, outside the usual lists and counts. */
  archived?: BoardSummary[];
  /** Every board on screen, the Hidden block's too while hidden things show: the captions name a shown hidden board. */
  titled?: BoardSummary[] | null;
  /** Count visible boards, including hidden ones while Hidden is on. */
  shown?: number;
  /** Boards hidden on the server, shown or not: with any, the list is not empty of boards. */
  hiddenBoards?: number;
  state: LoadState;
  /** The list is this device's copy of the last one seen: the server has not answered yet. */
  saved?: boolean;
  tabBar: ReactNode;
  /** Refresh the profile with each feed and board refresh. */
  tick: number;
  /** The address is /taste?profile=1: the profile shows over the list. */
  profileOpen: boolean;
  /** The rows the "..." menu shares with every screen (Hidden, Settings). */
  menu?: MoreShared;
  /** Drawn under the boards: the Hidden block. */
  after?: ReactNode;
  /** Pull down at the top to refresh both Taste and Feed. */
  onRefresh?: () => Promise<void>;
}

/** Remember the list position and progress bar values when opening a board. */
const AT_KEY = storageKey('hub:taste-at');
function readAt(): { y: number; bars: Record<string, number>; t: number } | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(AT_KEY) ?? 'null') as { y?: unknown; bars?: unknown; t?: unknown } | null;
    window.sessionStorage.removeItem(AT_KEY);
    if (!v || typeof v.t !== 'number' || Date.now() - v.t > 6 * 3600e3) return null;
    return { y: typeof v.y === 'number' ? v.y : 0, bars: v.bars && typeof v.bars === 'object' ? (v.bars as Record<string, number>) : {}, t: v.t };
  } catch { return null; }
}

// Fade the profile for keyboard navigation and slide it for taps and links. Keep the same motion
// when closing it.
let profileByKey = false;
// Forward and direct links to /taste?profile=1 use the slide. Reset the flag before the page's route
// subscriber runs. The pressing flag protects the keyboard choice from the row's own navigation.
// Back keeps the existing choice for the closing animation.
let pressing = false;
onRouteChange(() => {
  if (!pressing && new URLSearchParams(window.location.search).get('profile') === '1') profileByKey = false;
});

/** Show the profile over Taste. Close it with Escape, Back or a tab. */
function ProfileScreen({ open, profile, days }: { open: boolean; profile: TasteProfile | null; days: Record<string, Day> }): ReactElement {
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!open) return undefined;
    track('taste_profile_opened', {});
    let live = true;
    // Use the feed's machine names in the By machine section.
    void api.machines().then((r) => { if (live && r.ok) setNames(new Map(r.data.machines.filter((m) => m.name).map((m) => [m.host, m.name!]))); });
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) goBack({ screen: 'taste' }); };
    document.addEventListener('keydown', esc);
    return () => { live = false; document.removeEventListener('keydown', esc); };
  }, [open]);
  // Fall back to the short host name for unnamed machines.
  const view = useMemo(() => (profile ? profileView(profile, days, (h) => machineName(names, h)) : null), [profile, days, names]);
  return (
    <PushScreen open={open} fade={profileByKey} bar={<NavBar title="Taste profile" back={{ label: 'Taste', onClick: () => goBack({ screen: 'taste' }) }} hairline />}>
      {view ? <ProfileBody view={view} open={open} onOpenBoard={(id) => go({ screen: 'board', boardId: id })} /> : null}
    </PushScreen>
  );
}

export function TasteScreen({ boards, archived = [], titled, shown = boards?.length ?? 0, hiddenBoards = 0, state, saved = false, tabBar, tick, profileOpen, menu, after, onRefresh }: TasteScreenProps): ReactElement {
  const now = new Date();
  const [at] = useState(readAt);
  const back = useRef(false);
  // Start Taste at the top so scrolling a board grid cannot shift the list. Returning to a saved
  // list position is handled below.
  useLayoutEffect(() => { window.scrollTo(0, 0); }, []);
  const hiddenNow = useHidden().on;
  // Remember whether the profile request included hidden boards because the response names them.
  const [read, setRead] = useState<{ profile: TasteProfile; hidden: boolean } | null>(null);
  // When Hidden turns off, clear the profile and its row until the response without hidden boards arrives.
  const profile = read && !(read.hidden && !hiddenNow) ? read.profile : null;
  const days = useMemo(() => (profile ? daysOf(profile.hours) : {}), [profile]);
  // Up next: asked with each read, like the profile; a failed ask keeps the last answer.
  const [asked, setAsked] = useState<{ data: RunReply; hidden: boolean } | null>(null);
  // Restore scroll only after the profile and Up next requests settle and the area above the list renders.
  const [answered, setAnswered] = useState({ profile: false, run: false });
  useEffect(() => {
    let live = true;
    const m = runLoad();
    // Include hidden boards in Up next only while Hidden is on.
    void askRun({ played: m.played, skip: m.skip, resume: m.cur, limit: 1 }, hiddenNow).then((r) => {
      if (!live) return;
      if (r.ok) setAsked({ data: r.data, hidden: hiddenNow });
      setAnswered((x) => (x.run ? x : { ...x, run: true }));
    });
    return () => { live = false; };
  }, [tick, hiddenNow]);
  // Immediately suppress a plan that included hidden boards when Hidden turns off. Wait for a fresh plan.
  const run = asked && !(asked.hidden && !hiddenNow) ? asked.data : null;
  const up = run?.run.next ?? null;
  const upLine = up && run ? (() => {
    const cards = (k: number): string => `${k.toLocaleString('en-US')} ${k === 1 ? 'card' : 'cards'}`;
    // A stint is its section's unanswered cards, all of them; one resumed or cut at the address cap says how many the section holds.
    const of = up.sectionLeft > up.todo ? ` of ${up.sectionLeft.toLocaleString('en-US')} in this section` : '';
    const rest = run.run.cards - up.todo;
    const more = run.run.boards - 1;
    const then = rest <= 0 ? '' : more > 0 ? ` · then ${rest.toLocaleString('en-US')} on ${more} ${more === 1 ? 'more board' : 'more boards'}` : ` · then ${rest.toLocaleString('en-US')} more on this board`;
    return `${cards(up.todo)}${of}${then}`;
  })() : '';
  const line = profile ? profileLine(profile) : null;
  // Refresh the profile with the list and whenever Hidden changes. Retain the last response on failure.
  useEffect(() => {
    let live = true;
    // call() adds ?hidden=1 from hiddenOn() as it starts, so the same read tags the answer.
    const asked = hiddenOn();
    void api.tasteProfile().then((r) => {
      if (!live) return;
      if (r.ok) setRead({ profile: r.data.profile, hidden: asked });
      setAnswered((x) => (x.profile ? x : { ...x, profile: true }));
    });
    return () => { live = false; };
  }, [tick, hiddenNow]);
  // Use manual scroll restoration for the Taste entry so popstate cannot override the saved position.
  // Restore browser behavior for the board entry pushed before this screen unmounts.
  useEffect(() => {
    const was = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = was; };
  }, []);
  // Restore the previous scroll position once, after the boards and the section above them have rendered.
  useEffect(() => {
    if (back.current || !at || !boards?.length || !answered.profile || !answered.run) return;
    back.current = true;
    if (at.y > 0 && window.scrollY < 2) window.scrollTo(0, at.y);
  }, [boards, answered]);
  // Match the query against board titles, projects and tags. Hide the sections above the list during search.
  const ts = useTasteSearch();
  const terms = searchTerms(ts.q);
  // Count boards by status in All, Unfinished and Done. Search spans all tabs.
  const [status, setStatus] = useState<BoardStatus>(statusGet);
  const [facets, setFacets] = useState<Facets>(pickedFacets);
  const [filterOpen, setFilterOpen] = useState(false);
  // A pick no board has any more (the board was deleted, hidden) is left out, so it never hides everything.
  const live = boards ? inFacets(boards, facets) : null;
  const counts = live ? statusCounts(live) : { todo: 0, done: 0 };
  const tabs = Boolean(boards && boards.length > 1 && !terms.length);
  const tab: BoardStatus = status === 'all' || (status === 'todo' ? counts.todo : status === 'done' ? counts.done : stageCounts(live ?? [])[status]) > 0 ? status : 'all';
  // Include archived boards in search only and mark their rows.
  const found = boards && terms.length ? [...boards, ...archived].filter((b) => boardMatches(b, terms)) : live && tabs ? live.filter((b) => inStatus(b, tab)) : boards;
  // Below the matching boards, list matching cards and notes with their board names.
  const inside = useBoardHits(ts.q, hiddenNow);
  const insideRows = inside.map((h): BoardListRow => {
    const board = boards?.find((x) => x.boardId === h.boardId);
    return { id: `${h.boardId}\u0000${h.cardId}\u0000${h.kind}`, title: h.cardTitle ?? h.text, facts: `${h.kind === 'note' ? 'Your note · ' : ''}On ${h.boardTitle}${h.cardTitle && h.text !== h.cardTitle ? ` · ${h.text}` : ''}`, hue: hueOf(board?.repo ?? '') };
  });
  const onFieldKey = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (ts.q) setTasteQuery(''); else endTasteSearch();
    } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
      const first = document.querySelector<HTMLElement>('[data-slot="board-list"] .board-list-row, [data-slot="board-tiles"] .board-tile');
      if (first) { e.preventDefault(); first.focus({ preventScroll: true }); }
    }
  };
  // Escape outside the field ends the search too, as on the feed; over the profile, the profile closes first.
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || profileOpen || e.defaultPrevented) return;
      const s = ts.open || ts.q;
      if (s && !(e.target instanceof HTMLInputElement)) endTasteSearch();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [ts.open, ts.q, profileOpen]);
  const rows = found ? found.map((b) => boardRow(b, now)) : [];
  // Keep grouping and sort choices on this device. Both menus open in place.
  const [groupBy, setGroupBy] = useState<GroupBy>(groupGet);
  const [sortBy, setSortBy] = useState<SortBy>(sortGet);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(openGroups));
  const toggle = (id: string): void => {
    if (openGroups.has(id)) openGroups.delete(id); else openGroups.add(id);
    setOpened(new Set(openGroups));
  };
  // Use machine digests to label sessions just as the Sessions screen does.
  const [machines, setMachines] = useState<MachineView[]>([]);
  useEffect(() => {
    if (groupBy !== 'machine' && groupBy !== 'session' && !filterOpen && facets.machine === undefined) return undefined;
    let live = true;
    void api.machines().then((r) => { if (live && r.ok) setMachines(r.data.machines); });
    return () => { live = false; };
  }, [groupBy, filterOpen, facets.machine]);
  const names = useMemo(() => {
    const byHost = new Map(machines.filter((m) => m.name).map((m) => [m.host, m.name!]));
    return { machine: (h: string) => machineName(byHost, h), session: sessionNamer(machines) };
  }, [machines]);
  // Count each filter option under the other selections and the active status tab.
  const stageN = stageCounts(live ?? []);
  const values = boards ? facetValues(boards, facets, tab, names) : null;
  const picked = facetsActive(facets) + (tab === 'vote' || tab === 'progress' ? 1 : 0);
  const sections: TasteFilterSection[] = values ? [
    { id: 'status', title: 'Status', values: (['vote', 'progress', 'done'] as Stage[]).map((k) => ({ id: k, label: STAGE_LABEL[k], count: stageN[k], on: tab === k })) },
    ...(Object.keys(FACET_LABEL) as FacetKind[]).filter((k) => values[k].some((v) => v.id !== '' || values[k].length > 1)).map((k) => ({ id: k, title: FACET_LABEL[k], values: values[k].map((v) => ({ id: v.id, label: v.label, count: v.count, on: facets[k] === v.id })) })),
  ] : [];
  const pickValue = (section: string, id: string): void => {
    if (section === 'status') { const v: BoardStatus = tab === id ? 'all' : (id as Stage); setStatus(v); statusSet(v); track('taste_filtered', { kind: 'status' }); return; }
    const k = section as FacetKind;
    const { [k]: was, ...rest } = facets;
    const next: Facets = was === id ? rest : { ...rest, [k]: id };
    pickedFacets = next;
    setFacets(next);
    track('taste_filtered', { kind: k });
  };
  const clearFilters = (): void => { pickedFacets = {}; setFacets({}); setStatus('all'); statusSet('all'); };
  // Groups are made from what the search finds, so "roadmap" grouped by project shows the Roadmap project.
  const groups = found ? groupBoards(found, groupBy, sortBy, names, now) : [];
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const pick = (kind: 'group' | 'sort', v: string): void => {
    if (kind === 'group') { setGroupBy(v as GroupBy); groupSet(v as GroupBy); track('taste_grouped', { by: v }); }
    else { setSortBy(v as SortBy); sortSet(v as SortBy); track('taste_sorted', { by: v }); }
    window.scrollTo(0, 0);
  };
  // The one Filter control: a header icon that opens the Filter sheet, with a dot while any filter is on.
  const filterButton = <IconButton variant="header" glyph="filter" label={picked ? 'Filter, on' : 'Filter'} dot={picked > 0} onClick={() => { setFilterOpen(true); track('taste_filter_opened', {}); }} />;
  // Default to the list and remember the list or grid choice on this device.
  const [view, setView] = useState<ViewAs>(viewGet);
  const slow = useSlow(!boards && state === 'loading');
  const tilesShow = useSyncExternalStore(onBoardTiles, boardTilesGet, boardTilesGet);
  const switchView = (): void => {
    const v: ViewAs = view === 'grid' ? 'list' : 'grid';
    setView(v);
    viewSet(v);
    track('taste_view_set', { view: v });
  };
  // Use the status line for loading, sign-in and connection messages.
  const meta = !boards ? [state === 'signed-out' ? SIGN_IN_LINE : state === 'offline' ? OFFLINE_LINE : slow ? SLOW_LINE : 'Loading']
    : saved && state === 'offline' ? ['Can not reach humanctl, showing a saved list'] : [];
  // The "..." menu: how the list is shown (grid or list, group, order), then what every screen shares.
  const moreGroups: MoreRow[][] = [
    boards && boards.length ? [{ id: 'view', label: view === 'grid' ? 'Show as a list' : 'Show as a grid', glyph: view === 'grid' ? 'list' : 'grid', onSelect: switchView }] : [],
    boards && boards.length > 1 ? [
      { id: 'group', label: 'Group by', hint: GROUP_LABEL[groupBy], sub: (Object.keys(GROUP_LABEL) as GroupBy[]).map((k) => ({ id: k, label: GROUP_LABEL[k], checked: k === groupBy, onSelect: () => pick('group', k) })) },
      { id: 'sort', label: 'Order', hint: SORT_LABEL[sortBy], sub: SORT_MENU.map((k) => ({ id: k, label: SORT_LABEL[k], checked: k === sortBy, onSelect: () => pick('sort', k) })) },
    ] : [],
    menu?.rows ?? [],
  ];
  return (
    <>
    <FeedShell
      {...(onRefresh ? { onRefresh } : {})}
      labelledBy="taste-title"
      inlineTitle="Taste"
      header={<LargeTitle id="taste-title" title="Taste" meta={meta} actions={<MoreMenu groups={moreGroups} dot={Boolean(menu?.dot)} pressed={Boolean(menu?.pressed)} />} />}
      {...(tabs ? { filter: (
        <SegmentedControl
          size="chips"
          label="Show boards"
          value={tab === 'vote' || tab === 'progress' ? 'todo' : tab}
          onChange={(id) => { const v = id as BoardStatus; setStatus(v); statusSet(v); window.scrollTo(0, 0); track('taste_status_set', { status: v }); }}
          segments={[{ id: 'all', label: 'All' }, { id: 'todo', label: 'Unfinished', ...(counts.todo ? { count: counts.todo } : {}) }, { id: 'done', label: 'Done', ...(counts.done ? { count: counts.done } : {}) }]}
        />
      ), filterEnd: filterButton } : {})}
      tabBar={
        <>
          {tabBar}
          <SearchBar
            open={ts.open}
            value={ts.q}
            onChange={setTasteQuery}
            onOpen={() => tasteSearchOpened()}
            onClear={() => setTasteQuery('')}
            onKeyDown={onFieldKey}
            onFocus={tasteSearchOpened}
            onBlur={tasteSearchBlurred}
            fieldRef={tasteSearchField}
            label="Search boards"
          />
        </>
      }
    >
      {!boards && state === 'loading' ? <BoardListSkeleton /> : null}
      {!boards && state === 'offline' && onRefresh ? (
        <Notice title="Can not load boards" text="The connection dropped or the server did not answer. It keeps trying." action={{ label: 'Try again', onPress: () => void onRefresh() }} />
      ) : null}
      {!terms.length && boards && boards.length && found && !found.length ? <EmptyState title="No boards match" detail="Tap the Filter button at the top and put a filter down." /> : null}
      {terms.length && boards && found && !found.length && !insideRows.length ? <EmptyState title="No boards match" detail="Search reads each board's title, project and tags, and the words on its cards." /> : null}

      {terms.length ? null : (<>
      {profile && boards ? <StreakTop titleOf={(id) => (titled ?? boards).find((x) => x.boardId === id)?.title ?? null} days={days} /> : null}
      {/* Show the empty state only if no board exists, including hidden boards. */}
      {boards && !shown && !hiddenBoards ? <EmptyState title="No boards yet" detail="Boards your agents post show here." /> : null}
      {line ? <TasteRow title="Taste profile" mark="profile" hue="indigo" line={line} onOpen={(byKey) => { profileByKey = byKey; pressing = true; try { go({ screen: 'taste', profile: true }); } finally { pressing = false; } }} /> : null}
      {/* A different Board or set of cards gets its own button. A held press must not start a replacement run. */}
      {up ? <TasteRow key={JSON.stringify([up.boardId, up.cards])} title={`Up next: ${up.title}`} mark="run" hue="tint" line={{ before: up.section.title }} more={[upLine]} onOpen={() => {
        // The run remembers whether hidden things showed when it was opened, and deals hidden boards only then.
        const m = runLoad();
        if (hiddenNow) m.hidden = true; else delete m.hidden;
        runSave(m);
        go({ screen: 'board', boardId: up.boardId, run: up.cards });
      }} /> : null}
      </>)}
      {found && found.length ? (() => {
        const openBoard = (id: string): void => {
          const bars = Object.fromEntries(rows.map((r) => [r.id, r.progress?.total ? r.progress.done / r.progress.total : 0]));
          try { window.sessionStorage.setItem(AT_KEY, JSON.stringify({ y: window.scrollY, bars, t: Date.now() })); } catch { /* storage off: no glide */ }
          track('board_opened', { from: 'taste' });
          go({ screen: 'board', boardId: id });
        };
        // The grid: each group a heading over its tiles, a project's too (no rows that open inside a grid).
        if (view === 'grid') return groups.map((g) => <BoardTiles key={g.id} label={g.label} tiles={g.boards.map((b) => boardTile(b, tilesShow, now))} onOpen={openBoard} />);
        const rowsOf = (g: { boards: BoardSummary[] }) => g.boards.map((b) => rowOf.get(b.boardId)!).filter(Boolean);
        // Project: one row per project, opening in place to its boards (all open while search words narrow them).
        // Else a box per group, under its name.
        if (groupBy === 'project') {
          return (
            <BoardGroups
              label="Projects"
              open={terms.length ? new Set(groups.map((g) => g.id)) : opened}
              onToggle={toggle}
              onOpen={openBoard}
              groups={groups.map((g) => {
                const togo = g.boards.reduce((n, b) => n + b.waiting, 0);
                return { id: g.id, title: g.label, facts: `${plural(g.boards.length, 'board')} · ${togo ? `${togo} to go` : 'Done'}`, hue: hueOf(g.boards[0]?.repo ?? ''), boards: rowsOf(g) };
              })}
            />
          );
        }
        // Status: To vote and In progress are boxes under their counts; Done is one row, "Done (7)", opening in place.
        if (groupBy === 'status') {
          const done = groups.find((g) => g.id === 'st:done');
          return (
            <>
              {groups.filter((g) => g !== done).map((g) => <BoardList key={g.id} boards={groupedRows(g.boards, now)} label={`${g.label} (${g.boards.length})`} {...(at ? { from: at.bars } : {})} onOpen={openBoard} />)}
              {done ? (
                <BoardGroups
                  open={groups.length === 1 || terms.length ? new Set([done.id]) : opened}
                  onToggle={toggle}
                  onOpen={openBoard}
                  groups={[{ id: done.id, title: `Done (${done.boards.length})`, facts: 'Finished boards', hue: 'teal', boards: rowsOf(done) }]}
                />
              ) : null}
            </>
          );
        }
        return groups.map((g) => <BoardList key={g.id} boards={groupedRows(g.boards, now)} label={g.label} {...(at ? { from: at.bars } : {})} onOpen={openBoard} />);
      })() : null}
      {terms.length && insideRows.length ? <BoardList boards={insideRows} label="Inside boards" onOpen={(id) => { track('board_opened', { from: 'taste-search' }); go({ screen: 'board', boardId: id.split('\u0000')[0]! }); }} /> : null}
      {after}
    </FeedShell>
    <TasteFilterSheet
      open={filterOpen}
      onOpenChange={setFilterOpen}
      sections={sections}
      onPick={pickValue}
      {...(picked ? { onClear: clearFilters } : {})}
      summary={boards ? `${found?.length ?? 0} of ${plural(boards.length, 'board')}` : ''}
    />
    <ProfileScreen open={profileOpen} profile={profile} days={days} />
    </>
  );
}
