// Check Taste grouping by iOS date ranges, project, machine and session, along with sort order.
// Use session names from machine digests.

import { describe, expect, it } from 'vitest';

import type { BoardSummary, MachineView } from '../src/lib/api';
import { sessionNamer } from '../src/lib/sessions';
import { dayBucket, facetValues, groupBoards, inFacets, inStatus, sortTime, stageCounts, stageOf, type GroupNames } from '../src/lib/taste-groups';

const plain: GroupNames = { machine: (h) => h, session: (id) => id };

const now = new Date(2026, 11, 4, 10, 0);
const at = (days: number, h = 9): string => new Date(2026, 11, 4 - days, h).toISOString();
const b = (id: string, o: Partial<BoardSummary>): BoardSummary => ({
  boardId: id, title: id, summary: null, host: 'mac', agent: null, cards: 4, voted: 0, createdAt: at(0), updatedAt: at(0), project: null, lastVoteAt: null,
  sitting: 1, sittings: 1, waiting: 4, later: 0, fresh: null, change: null, openedAt: null, ...o,
} as BoardSummary);

describe('Taste groups', () => {
  it('names the days as iOS lists do', () => {
    expect([0, 1, 2, 7, 8, 30, 31].map((d) => dayBucket(at(d), now).label)).toEqual(['Today', 'Yesterday', 'Previous 7 Days', 'Previous 7 Days', 'Previous 30 Days', 'Previous 30 Days', 'November']);
    expect(dayBucket(new Date(2025, 9, 3).toISOString(), now).label).toBe('October 2025');
  });

  it('groups by date made, newest group first, whatever the sort', () => {
    const boards = [b('old', { createdAt: at(10), lastVoteAt: at(0, 9) }), b('new', { createdAt: at(0) }), b('y', { createdAt: at(1) })];
    expect(groupBoards(boards, 'created', 'answered', plain, now).map((g) => [g.label, g.boards.map((x) => x.boardId)])).toEqual([['Today', ['new']], ['Yesterday', ['y']], ['Previous 30 Days', ['old']]]);
  });

  it("groups by project, the group with the newest board first, each group's boards by the sort", () => {
    const boards = [
      b('r1', { project: 'roadmap', createdAt: at(5), updatedAt: at(1) }),
      b('t1', { project: 'tidepool', createdAt: at(2), updatedAt: at(2) }),
      b('r2', { project: 'roadmap', createdAt: at(3), updatedAt: at(3) }),
      b('n1', { project: null, createdAt: at(9), updatedAt: at(9) }),
    ];
    const byCreated = groupBoards(boards, 'project', 'created', plain, now);
    expect(byCreated.map((g) => [g.label, g.boards.map((x) => x.boardId)])).toEqual([['tidepool', ['t1']], ['roadmap', ['r2', 'r1']], ['No project', ['n1']]]);
    const byUpdated = groupBoards(boards, 'project', 'updated', plain, now);
    expect(byUpdated.map((g) => [g.label, g.boards.map((x) => x.boardId)])).toEqual([['roadmap', ['r1', 'r2']], ['tidepool', ['t1']], ['No project', ['n1']]]);
  });

  it('groups by machine, named as the feed names it, and sorts never-answered boards last', () => {
    const boards = [b('a', { host: 'studio-macbook-pro' }), b('c', { host: 'studio', lastVoteAt: at(0, 8) }), b('d', { host: 'studio' })];
    const g = groupBoards(boards, 'machine', 'answered', { ...plain, machine: (h) => (h === 'studio' ? 'Cloud box' : 'MacBook Pro') }, now);
    expect(g.map((x) => [x.label, x.boards.map((y) => y.boardId)])).toEqual([['Cloud box', ['c', 'd']], ['MacBook Pro', ['a']]]);
    expect(sortTime(b('z', {}), 'answered')).toBe(-Infinity);
  });

  it('groups by session, the newest session first, and boards with no session in one group last, whatever the sort', () => {
    const boards = [
      b('old', { session: null, createdAt: at(0, 9), updatedAt: at(0, 9) }),
      b('s1a', { session: 'cc-111', createdAt: at(3), updatedAt: at(3) }),
      b('s2a', { session: 'codex-222', createdAt: at(1), updatedAt: at(1) }),
      b('s1b', { session: 'cc-111', createdAt: at(2), updatedAt: at(2) }),
      b('older', { createdAt: at(8), updatedAt: at(8) }),
    ];
    // The board with no session is the newest, and its group still comes last.
    expect(groupBoards(boards, 'session', 'created', plain, now).map((g) => [g.label, g.boards.map((x) => x.boardId)]))
      .toEqual([['codex-222', ['s2a']], ['cc-111', ['s1b', 's1a']], ['No session', ['old', 'older']]]);
  });

  it("names a session as the Sessions screen does when a machine's digest lists it, else by its id's first 8 characters", () => {
    const digest = (titles: boolean, sessions: Array<{ id: string; harness: string; title: string }>): MachineView => ({
      host: 'mac', name: null, color: null,
      digest: { ts: '2026-12-04T09:00:00Z', needsYou: 0, working: 0, titles, sessions: sessions.map((x) => ({ ...x, repo: '', state: 'idle', stateReason: '', tier: 'hot', lastActiveMs: 0, contextPct: null, costUSD: null })) },
    } as MachineView);
    const name = sessionNamer([
      digest(true, [{ id: 'cc-111', harness: 'claude', title: 'Taste grid follow-ups' }, { id: 'cc-333', harness: 'claude', title: '' }]),
      { ...digest(false, [{ id: 'codex-2222-aaaa', harness: 'codex', title: '' }]), host: 'studio' },
    ]);
    expect(name('cc-111')).toBe('Taste grid follow-ups');
    expect(name('cc-333')).toBe('cc-333');
    expect(name('codex-2222-aaaa')).toBe('codex codex-22');
    expect(name('0b9f6e2c-41a7-4c1e-9d2a-77f0c1e4a9b3')).toBe('Session 0b9f6e2c');
  });

  describe('status, filters and order', () => {
    const mix = [
      b('v1', { project: 'roadmap', host: 'studio', agent: 'claude', createdAt: at(0) }),
      b('p1', { project: 'roadmap', host: 'mbp', agent: 'codex', voted: 2, waiting: 2, createdAt: at(1), lastVoteAt: at(0, 8) }),
      b('p2', { project: 'tidepool', host: 'studio', agent: 'claude', voted: 1, waiting: 9, createdAt: at(2), lastVoteAt: at(1, 8) }),
      b('d1', { project: 'tidepool', host: 'studio', agent: null, voted: 4, waiting: 0, createdAt: at(3), lastVoteAt: at(2, 8) }),
      b('d2', { project: null, host: null, agent: null, voted: 4, waiting: 0, createdAt: at(4) }),
    ];

    it('tells To vote, In progress and Done apart', () => {
      expect(mix.map((x) => stageOf(x))).toEqual(['vote', 'progress', 'progress', 'done', 'done']);
      expect(stageCounts(mix)).toEqual({ vote: 1, progress: 2, done: 2 });
      expect(mix.filter((x) => inStatus(x, 'todo')).length).toBe(3);
      expect(mix.filter((x) => inStatus(x, 'progress')).map((x) => x.boardId)).toEqual(['p1', 'p2']);
    });

    it('a later round keeps a finished round in progress', () => {
      expect(stageOf({ cards: 4, voted: 4, waiting: 0, later: 3 })).toBe('progress');
    });

    it('groups by status in work order, newest first inside, whatever the data order', () => {
      const g = groupBoards([...mix].reverse(), 'status', 'created', plain, now);
      expect(g.map((x) => [x.label, x.boards.map((y) => y.boardId)])).toEqual([['To vote', ['v1']], ['In progress', ['p1', 'p2']], ['Done', ['d1', 'd2']]]);
    });

    it('drops a status group with no boards', () => {
      expect(groupBoards(mix.filter((x) => x.boardId.startsWith('d')), 'status', 'created', plain, now).map((x) => x.label)).toEqual(['Done']);
    });

    it('orders by last vote and by most cards left, ties by newest', () => {
      const ids = (sort: 'answered' | 'left') => groupBoards(mix, 'project', sort, plain, now).flatMap((x) => x.boards.map((y) => y.boardId));
      expect(ids('answered')).toEqual(['p1', 'v1', 'p2', 'd1', 'd2']);
      expect(ids('left')).toEqual(['p2', 'd1', 'v1', 'p1', 'd2']);
    });

    it('filters by project, machine and agent together', () => {
      expect(inFacets(mix, { project: 'roadmap' }).map((x) => x.boardId)).toEqual(['v1', 'p1']);
      expect(inFacets(mix, { project: 'roadmap', machine: 'studio' }).map((x) => x.boardId)).toEqual(['v1']);
      expect(inFacets(mix, { agent: '' }).map((x) => x.boardId)).toEqual(['d1', 'd2']);
      expect(inFacets(mix, {})).toHaveLength(5);
    });

    it('counts each value under the other picks, not its own, and lists the none value last', () => {
      const v = facetValues(mix, { project: 'roadmap' }, 'all', plain);
      expect(v.project.map((x) => [x.id, x.count])).toEqual([['roadmap', 2], ['tidepool', 2], ['', 1]]);
      expect(v.machine.map((x) => [x.id, x.count])).toEqual([['mbp', 1], ['studio', 1]]);
      expect(v.agent.map((x) => [x.label, x.count])).toEqual([['claude', 1], ['codex', 1]]);
      expect(facetValues(mix, {}, 'done', plain).project.map((x) => [x.label, x.count])).toEqual([['tidepool', 1], ['No project', 1]]);
    });

    it('keeps a pick with no boards listed at 0 so it can be put down', () => {
      expect(facetValues(mix, { project: 'roadmap', machine: 'mbp', agent: 'claude' }, 'all', plain).project.find((x) => x.id === 'roadmap')?.count).toBe(0);
    });
  });
});
