// Each Taste row shows a tile in the project color, up to two title lines, a summary of changes and facts,
// progress through the open round and a chevron. Tap to open a board. BoardGroups nests the same rows
// under expandable groups, such as the boards in a project.
import { Fragment, useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { AvatarTile } from '../ios/avatar-tile';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';
import type { Hue } from '../lib/post-types';

export interface BoardListRow {
  id: string;
  title: string;
  /** "50 cards · 28 to go · last vote 5:10 PM". */
  facts: string;
  /** Changes since the last visit appear in the accent color before other facts, such as “5 new cards”. */
  change?: string;
  /** The open round: answered of all, and its words for assistive tech. */
  progress?: { done: number; total: number; label: string };
  /** The board's project color. */
  hue: Hue;
  /** Expand the group to see related boards. The group row summarizes their facts and combined progress. */
  parts?: BoardListRow[];
}

export interface BoardListProps {
  boards: BoardListRow[];
  onOpen: (id: string) => void;
  /** Progress bars animate from their previous values when the user returns to the list. */
  from?: Record<string, number>;
  /** Heading above the group, such as “Boards” below the voting calendar. */
  label?: string;
  /** Rows with parts that start open. */
  opened?: readonly string[];
}

// Each bar's value as last drawn on this page, by board (today taste.bars, lib/hub-taste-page.ts:99-114). The list
// unmounts while a board is open; when it mounts again, a bar whose value moved starts where it was and glides, however
// the board was opened (a row, a feed card, a link). A row tap's saved values (`from`) come first: they also survive
// a reload.
const drawn = new Map<string, number>();
const valueOf = (b: BoardListRow): number => (b.progress && b.progress.total > 0 ? Math.max(0, Math.min(1, b.progress.done / b.progress.total)) : 0);

/** One board's row (a search hit inside a board has no bar): tile, title, facts, the open round's bar at `p`, a chevron. `sub`: under a group row. `parts`: it stands for a group, and a tap opens its boards. */
function Row({ b, p, onOpen, sub = false, open, onToggle }: { b: BoardListRow; p: number; onOpen: (id: string) => void; sub?: boolean; open?: boolean; onToggle?: (id: string) => void }): ReactElement {
  const parts = b.parts !== undefined && onToggle !== undefined;
  return (
    <Pressable type="button" {...(parts ? { 'aria-expanded': Boolean(open) } : {})} onClick={() => (parts ? onToggle(b.id) : onOpen(b.id))} className={cn('board-list-row w-full text-left', sub && 'is-sub')}>
      <AvatarTile mark="board" hue={b.hue} />
      <span className="min-w-0">
        <span className="board-list-title type-body">{b.title}</span>
        <span className="board-list-facts mt-2 type-subheadline text-label-secondary tabular-nums">
          {b.change ? <b className="font-semibold text-tint-text">{`${b.change} · `}</b> : null}
          {b.facts}
        </span>
        {b.progress ? <span role="img" aria-label={b.progress.label} className="board-list-bar mt-board-row-bar" style={{ '--p': p } as CSSProperties} /> : null}
      </span>
      <Glyph name="chev" className={cn('size-glyph-mini text-label-tertiary', parts && 'board-list-disclosure', parts && open && 'is-open')} />
    </Pressable>
  );
}

export function BoardList({ boards, onOpen, from, label, opened: startOpen }: BoardListProps): ReactElement {
  const [start, setStart] = useState<Record<string, number> | undefined>(() => {
    const s: Record<string, number> = {};
    for (const b of boards) {
      const was = from?.[b.id] ?? drawn.get(b.id);
      if (typeof was === 'number' && Math.abs(was - valueOf(b)) > 0.0005) s[b.id] = was;
    }
    return Object.keys(s).length ? s : undefined;
  });
  // Two frames: one to draw the old values, one to move to the new ones, so the bar's transition runs.
  useEffect(() => {
    if (!start) return undefined;
    let b = 0;
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setStart(undefined)); });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, []);
  // What is now drawn (or gliding to) is what the next mount starts from.
  useEffect(() => {
    for (const b of boards) { drawn.set(b.id, valueOf(b)); for (const x of b.parts ?? []) drawn.set(x.id, valueOf(x)); }
  }, [boards]);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(startOpen));
  const toggle = (id: string): void => setOpened((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <>
    {label ? <p className="board-list-label">{label}</p> : null}
    <div data-slot="board-list" className="squircle relative mx-gutter mt-8 overflow-hidden rounded-control bg-bg-grouped">
      {boards.map((b) => {
        const now = valueOf(b);
        const p = start && typeof start[b.id] === 'number' ? start[b.id]! : now;
        const on = opened.has(b.id);
        return (
          <Fragment key={b.id}>
            <Row b={b} p={p} onOpen={onOpen} open={on} onToggle={toggle} />
            {on ? b.parts?.map((x) => <Row key={x.id} b={x} p={valueOf(x)} onOpen={onOpen} sub />) : null}
          </Fragment>
        );
      })}
    </div>
    </>
  );
}

export interface BoardGroup {
  id: string;
  /** The group's name: a project. */
  title: string;
  /** "3 boards · 12 to go". */
  facts: string;
  hue: Hue;
  boards: BoardListRow[];
}

export interface BoardGroupsProps {
  groups: BoardGroup[];
  /** The groups shown open. */
  open: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  label?: string;
}

/** Boards under group rows: a tap on a group row shows or hides its boards in place, under it, in the same box. */
export function BoardGroups({ groups, open, onToggle, onOpen, label }: BoardGroupsProps): ReactElement {
  // What each bar now draws, so a list drawn later glides from here (the same map as BoardList's).
  useEffect(() => {
    for (const g of groups) for (const b of g.boards) drawn.set(b.id, valueOf(b));
  }, [groups]);
  return (
    <>
    {label ? <p className="board-list-label">{label}</p> : null}
    <div data-slot="board-list" className="squircle relative mx-gutter mt-8 overflow-hidden rounded-control bg-bg-grouped">
      {groups.map((g) => {
        const on = open.has(g.id);
        return (
          <Fragment key={g.id}>
            <Pressable type="button" aria-expanded={on} onClick={() => onToggle(g.id)} className="board-list-row w-full text-left">
              <AvatarTile mark="board" hue={g.hue} />
              <span className="min-w-0">
                <span className="board-list-title type-body">{g.title}</span>
                <span className="board-list-facts mt-2 type-subheadline text-label-secondary tabular-nums">{g.facts}</span>
              </span>
              <Glyph name="chev" className={cn('board-list-disclosure size-glyph-mini text-label-tertiary', on && 'is-open')} />
            </Pressable>
            {on ? g.boards.map((b) => <Row key={b.id} b={b} p={valueOf(b)} onOpen={onOpen} sub />) : null}
          </Fragment>
        );
      })}
    </div>
    </>
  );
}
