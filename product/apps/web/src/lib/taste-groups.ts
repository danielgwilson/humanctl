// Keep the Taste grouping, sort and view on this device. By default, group boards by creation date,
// newest first, using iOS date groups (Today, Yesterday, Previous 7 Days, Previous 30 Days, then month).
// Project rows expand in place and machine groups use sections. Use origin.project or the repository,
// the host that posted the board, and origin.session when available. Older boards may have no session.

import type { BoardSummary } from './api';
import { MONTHS } from './time';

export type GroupBy = 'created' | 'status' | 'project' | 'machine' | 'session';
export type SortBy = 'created' | 'updated' | 'answered' | 'left';

export const GROUP_LABEL: Record<GroupBy, string> = { created: 'Date', status: 'Status', project: 'Project', machine: 'Machine', session: 'Session' };
export const SORT_LABEL: Record<SortBy, string> = { created: 'Newest board', updated: 'Date updated', answered: 'Last vote', left: 'Most cards left' };
/** The Display menu offers these orders. Continue accepting the saved value 'updated'. */
export const SORT_MENU: readonly SortBy[] = ['created', 'answered', 'left'];

const GROUP_KEY = 'humanctl:taste-group';
const SORT_KEY = 'humanctl:taste-sort';
const read = <T extends string>(key: string, ok: readonly T[], fallback: T): T => {
  try { const v = window.localStorage.getItem(key); return v && (ok as readonly string[]).includes(v) ? (v as T) : fallback; } catch { return fallback; }
};
const write = (key: string, v: string, fallback: string): void => {
  try { if (v === fallback) window.localStorage.removeItem(key); else window.localStorage.setItem(key, v); } catch { /* storage off: this visit only */ }
};
export const groupGet = (): GroupBy => read(GROUP_KEY, ['created', 'status', 'project', 'machine', 'session'] as const, 'created');
export const sortGet = (): SortBy => read(SORT_KEY, ['created', 'updated', 'answered', 'left'] as const, 'created');
export const groupSet = (v: GroupBy): void => write(GROUP_KEY, v, 'created');
export const sortSet = (v: SortBy): void => write(SORT_KEY, v, 'created');

// Default to a list. The button beside the title switches to a grid and remembers the choice on this device.
export type ViewAs = 'list' | 'grid';
const VIEW_KEY = 'humanctl:taste-view';
export const viewGet = (): ViewAs => read(VIEW_KEY, ['list', 'grid'] as const, 'list');
export const viewSet = (v: ViewAs): void => write(VIEW_KEY, v, 'list');

// The All, Unfinished and Done tabs show counts. A board is unfinished while any current or future
// round has cards left. The Filter sheet divides these into To vote and In progress.
export type BoardStatus = 'all' | 'todo' | 'vote' | 'progress' | 'done';
export type Stage = 'vote' | 'progress' | 'done';
export const STAGE_LABEL: Record<Stage, string> = { vote: 'To vote', progress: 'In progress', done: 'Done' };
const STATUS_KEY = 'humanctl:taste-status';
export const statusGet = (): BoardStatus => read(STATUS_KEY, ['all', 'todo', 'vote', 'progress', 'done'] as const, 'all');
export const statusSet = (v: BoardStatus): void => write(STATUS_KEY, v, 'all');
type Progress = Pick<BoardSummary, 'cards' | 'waiting' | 'later'> & Partial<Pick<BoardSummary, 'voted'>>;
export const unfinished = (b: Progress): boolean => b.waiting > 0 || b.later > 0;
/** To vote: nothing answered yet. In progress: some answered, more to go. Done: nothing left. */
export const stageOf = (b: Progress): Stage => (!unfinished(b) ? 'done' : (b.voted ?? 0) > 0 ? 'progress' : 'vote');
export const inStatus = (b: Progress, s: BoardStatus): boolean => s === 'all' || (s === 'todo' ? unfinished(b) : stageOf(b) === s);
export const statusCounts = (boards: readonly Progress[]): { todo: number; done: number } => {
  const todo = boards.filter(unfinished).length;
  return { todo, done: boards.length - todo };
};
export const stageCounts = (boards: readonly Progress[]): Record<Stage, number> => {
  const n: Record<Stage, number> = { vote: 0, progress: 0, done: 0 };
  for (const b of boards) n[stageOf(b)]++;
  return n;
};

// The Filter sheet allows one choice each for project, machine and agent, using origin.project,
// the posting host and origin.agent. An empty string matches boards missing that field.
export type FacetKind = 'project' | 'machine' | 'agent';
export type Facets = Partial<Record<FacetKind, string>>;
export const FACET_LABEL: Record<FacetKind, string> = { project: 'Project', machine: 'Machine', agent: 'Agent' };
const FACET_NONE: Record<FacetKind, string> = { project: 'No project', machine: 'No machine', agent: 'No agent' };
const facetOf = (b: BoardSummary, k: FacetKind): string => (k === 'project' ? b.project : k === 'machine' ? b.host : b.agent) ?? '';
export const facetsActive = (f: Facets): number => Object.values(f).filter((v) => v !== undefined).length;
/** The boards that carry every picked value, leaving `skip` out so a kind's own counts show its alternatives. */
export const inFacets = (boards: readonly BoardSummary[], f: Facets, skip?: FacetKind): BoardSummary[] =>
  boards.filter((b) => (Object.keys(FACET_LABEL) as FacetKind[]).every((k) => k === skip || f[k] === undefined || facetOf(b, k) === f[k]));
export interface FacetValue { id: string; label: string; count: number }
/** Each kind's values with the number of boards (under the other picked values and the status), most boards first. */
export function facetValues(boards: readonly BoardSummary[], f: Facets, status: BoardStatus, names: Pick<GroupNames, 'machine'>): Record<FacetKind, FacetValue[]> {
  const out = { project: [], machine: [], agent: [] } as Record<FacetKind, FacetValue[]>;
  for (const k of Object.keys(out) as FacetKind[]) {
    const n = new Map<string, number>();
    for (const b of inFacets(boards, f, k)) if (inStatus(b, status)) n.set(facetOf(b, k), (n.get(facetOf(b, k)) ?? 0) + 1);
    // A picked value that no board has under the others stays listed with 0, so it can be put down.
    if (f[k] !== undefined && !n.has(f[k]!)) n.set(f[k]!, 0);
    out[k] = [...n].map(([id, count]) => ({ id, count, label: id ? (k === 'machine' ? names.machine(id) : id) : FACET_NONE[k] }))
      .sort((a, b) => Number(a.id === '') - Number(b.id === '') || b.count - a.count || a.label.localeCompare(b.label));
  }
  return out;
}

/** The time a board sorts by: when it was made, last changed, or last answered (never answered sorts last). */
export const sortTime = (b: Pick<BoardSummary, 'createdAt' | 'updatedAt' | 'lastVoteAt'>, by: SortBy): number => {
  const t = Date.parse(by === 'created' ? b.createdAt : by === 'updated' ? b.updatedAt : b.lastVoteAt ?? '');
  return Number.isFinite(t) ? t : -Infinity;
};

/** The number a board sorts by under `by`: a time, or for 'left' the cards still to answer (this round and later). */
export const sortValue = (b: Pick<BoardSummary, 'createdAt' | 'updatedAt' | 'lastVoteAt' | 'waiting' | 'later'>, by: SortBy): number =>
  by === 'left' ? Math.max(0, b.waiting) + b.later : sortTime(b, by);

const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The bucket a day falls in, as iOS lists name them: Today, Yesterday, Previous 7 Days, Previous 30 Days, a month. */
export function dayBucket(iso: string, now: Date = new Date()): { key: string; label: string } {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return { key: 'none', label: 'No date' };
  const d = new Date(t);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return { key: 'today', label: 'Today' };
  if (days === 1) return { key: 'yesterday', label: 'Yesterday' };
  if (days <= 7) return { key: 'week', label: 'Previous 7 Days' };
  if (days <= 30) return { key: 'month', label: 'Previous 30 Days' };
  const name = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()] ?? MONTHS[d.getMonth()]!;
  return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.getFullYear() === now.getFullYear() ? name : `${name} ${d.getFullYear()}` };
}

export interface Group { id: string; label: string; boards: BoardSummary[] }

/** How a machine and a session are named in their groups' headings. */
export interface GroupNames { machine: (host: string) => string; session: (id: string) => string }

/**
 * The boards in groups, each group's boards newest first by `sort`, and the groups by their newest board. Date groups
 * go by when each board was made, whatever the sort. Boards with no session sit in one group, last.
 */
export function groupBoards(boards: readonly BoardSummary[], by: GroupBy, sort: SortBy, names: GroupNames, now: Date = new Date()): Group[] {
  const groups = new Map<string, Group>();
  for (const b of boards) {
    const g = by === 'created' ? dayBucket(b.createdAt, now)
      : by === 'project' ? { key: `p:${b.project ?? ''}`, label: b.project ?? 'No project' }
        : by === 'status' ? { key: `st:${stageOf(b)}`, label: STAGE_LABEL[stageOf(b)] }
        : by === 'session' ? { key: `s:${b.session ?? ''}`, label: b.session ? names.session(b.session) : 'No session' }
          : { key: `m:${b.host ?? ''}`, label: b.host ? names.machine(b.host) : 'No machine' };
    const at = groups.get(g.key);
    if (at) at.boards.push(b); else groups.set(g.key, { id: g.key, label: g.label, boards: [b] });
  }
  const newest = (g: Group, k: SortBy): number => Math.max(...g.boards.map((b) => sortValue(b, k)));
  for (const g of groups.values()) g.boards.sort((a, b) => sortValue(b, sort) - sortValue(a, sort) || sortTime(b, 'created') - sortTime(a, 'created'));
  const last = (g: Group): number => (g.id === 's:' ? 1 : 0);
  // Status groups keep their own order, the one a person works down: To vote, In progress, Done.
  const stage = (g: Group): number => ['st:vote', 'st:progress', 'st:done'].indexOf(g.id);
  if (by === 'status') return [...groups.values()].sort((a, b) => stage(a) - stage(b));
  return [...groups.values()].sort((a, b) => last(a) - last(b) || (by === 'created' ? newest(b, 'created') - newest(a, 'created') : newest(b, sort) - newest(a, sort)));
}
