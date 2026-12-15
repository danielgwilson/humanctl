// The feed and Taste share the PostMenu control. Machine, session, type and sort open their own
// lists. Machine and session choices use lib/narrow.ts, just like tapping a name on a post.

import { useState, type ReactElement } from 'react';
import { PostMenu, type MenuRow } from '@humanctl/ui/blocks/post-menu';
import { IconButton } from '@humanctl/ui/primitives/icon-button';

import { track } from '../lib/analytics';
import type { PostView } from '../lib/api';
import { unreadOf } from '../lib/archive';
import { filterSet, setFeedFilter, SORT_LABEL, TYPE_LABEL, type FeedFilter, type FeedSort, type FeedType } from '../lib/feed-filter';
import { narrowKey, setNarrow, type Narrow } from '../lib/narrow';

type View = 'main' | 'machine' | 'session' | 'type' | 'sort';
const VIEW_LABEL: Record<Exclude<View, 'main'>, string> = { machine: 'Machine', session: 'Session', type: 'Type', sort: 'Sort by' };
/** Limit the menu to the busiest sessions so it stays easy to scan. */
const SESSIONS_SHOWN = 12;

export interface FilterEntry { p: PostView; label: { machine: string; session: string } }

export interface FeedFilterMenuProps {
  /** Every post the feed holds that is not archived, with the words each one is listed under. */
  entries: FilterEntry[];
  filter: FeedFilter;
  narrow: Narrow | null;
}

interface Option { v: string; label: string; n: number }

/** The options of one attribute, busiest first. */
function options(entries: FilterEntry[], by: 'machine' | 'agent'): Option[] {
  const m = new Map<string, Option>();
  for (const { p, label } of entries) {
    const v = narrowKey(p, by);
    if (!v) continue;
    const o = m.get(v);
    if (o) o.n += 1;
    else m.set(v, { v, label: by === 'machine' ? label.machine : label.session, n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

export function FeedFilterMenu({ entries, filter, narrow }: FeedFilterMenuProps): ReactElement {
  const [menu, setMenu] = useState<{ anchor: HTMLElement; view: View; byKey: boolean } | null>(null);
  const on = filterSet(filter) || Boolean(narrow);
  const close = (): void => setMenu(null);
  const pickNarrow = (by: 'machine' | 'agent', v: string | null): void => {
    setNarrow(v ? { by, v } : null);
    track('feed_narrowed', { by: v ? by : 'none', from: 'menu' });
    close();
    window.scrollTo(0, 0);
  };
  const change = (next: Partial<FeedFilter>, what: string): void => {
    setFeedFilter(next);
    track('feed_filter_set', { what });
    close();
    window.scrollTo(0, 0);
  };
  const machines = options(entries, 'machine');
  const everySession = options(entries, 'agent');
  // The busiest sessions, and the one narrowed to even when it is not among them, so its row shows checked.
  const sessions = everySession.filter((o, i) => i < SESSIONS_SHOWN || (narrow?.by === 'agent' && o.v === narrow.v));
  const nameOf = (list: Option[], by: 'machine' | 'agent'): string => (narrow?.by === by ? list.find((o) => o.v === narrow.v)?.label ?? narrow.v : 'Any');
  const unreadN = entries.filter((e) => unreadOf(e.p)).length;

  const rows: MenuRow[][] = !menu ? [] : menu.view === 'main'
    ? [
      [{ id: 'unread', label: 'Unread only', hint: String(unreadN), checked: filter.unread, onSelect: () => change({ unread: !filter.unread }, 'unread') }],
      [
        { id: 'machine', label: 'Machine', hint: nameOf(machines, 'machine'), opens: true, onSelect: () => setMenu({ ...menu, view: 'machine' }) },
        { id: 'session', label: 'Session', hint: nameOf(everySession, 'agent'), opens: true, onSelect: () => setMenu({ ...menu, view: 'session' }) },
        { id: 'type', label: 'Type', hint: TYPE_LABEL[filter.type], opens: true, onSelect: () => setMenu({ ...menu, view: 'type' }) },
        { id: 'sort', label: 'Sort by', hint: SORT_LABEL[filter.sort], opens: true, onSelect: () => setMenu({ ...menu, view: 'sort' }) },
      ],
      ...(on ? [[{ id: 'clear', label: 'Clear filters', onSelect: () => { setNarrow(null); change({ unread: false, type: 'all', sort: 'new' }, 'clear'); } }]] : []),
    ]
    : menu.view === 'machine'
      ? [[{ id: 'any', label: 'Any machine', checked: narrow?.by !== 'machine', onSelect: () => pickNarrow('machine', null) },
        ...machines.map((o) => ({ id: o.v, label: o.label, hint: String(o.n), checked: narrow?.by === 'machine' && narrow.v === o.v, onSelect: () => pickNarrow('machine', o.v) }))]]
      : menu.view === 'session'
        ? [[{ id: 'any', label: 'Any session', checked: narrow?.by !== 'agent', onSelect: () => pickNarrow('agent', null) },
          ...sessions.map((o) => ({ id: o.v, label: o.label, hint: String(o.n), checked: narrow?.by === 'agent' && narrow.v === o.v, onSelect: () => pickNarrow('agent', o.v) }))]]
        : menu.view === 'type'
          ? [(Object.keys(TYPE_LABEL) as FeedType[]).map((k) => ({ id: k, label: TYPE_LABEL[k], checked: k === filter.type, onSelect: () => change({ type: k }, 'type') }))]
          : [(Object.keys(SORT_LABEL) as FeedSort[]).map((k) => ({ id: k, label: SORT_LABEL[k], checked: k === filter.sort, onSelect: () => change({ sort: k }, 'sort') }))];

  return (
    <>
      <IconButton variant="header" glyph="filter" label={on ? 'Filter, on' : 'Filter'} menu dot={on} onClick={(el) => setMenu({ anchor: el, view: 'main', byKey: false })} />
      {/* Mounted only while open: the post menu is the one [data-slot="post-menu"] the rest of the page looks for. */}
      {menu ? <PostMenu
        open

        anchor={menu?.anchor ?? null}
        groups={rows}
        {...(menu && menu.view !== 'main' ? { back: { label: VIEW_LABEL[menu.view], onBack: () => setMenu({ ...menu, view: 'main' }) } } : {})}
        byKey={menu?.byKey ?? false}
        onClose={close}
        label="Filter the feed"
      /> : null}
    </>
  );
}
