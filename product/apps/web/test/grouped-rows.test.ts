// groupedRows in src/lib/boards.ts combines each Taste group into one row.

import { describe, expect, it } from 'vitest';

import { groupedRows } from '../src/lib/boards.ts';
import type { BoardSummary } from '../src/lib/api.ts';

const NOW = new Date('2026-12-09T12:00:00Z');
const board = (boardId: string, o: Partial<BoardSummary> = {}): BoardSummary => ({
  boardId, title: 'Studio homepage', summary: null, host: 'mac', agent: null, cards: 10, voted: 4, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
  project: null, lastVoteAt: null, sitting: 1, sittings: 1, waiting: 6, later: 0, fresh: null, change: null, openedAt: null, group: null, ...o,
});

describe('groupedRows', () => {
  it('leaves boards with no group as they were, same-title boards included', () => {
    const rows = groupedRows([board('a'), board('b')], NOW);
    expect(rows.map((r) => [r.id, r.title, r.parts])).toEqual([['a', 'Studio homepage', undefined], ['b', 'Studio homepage', undefined]]);
  });

  it('makes one row for a first board and the boards that point at it, oldest first, and adds them up', () => {
    const rows = groupedRows([
      board('r2', { group: 'r1', createdAt: '2026-12-05T00:00:00Z', voted: 0, waiting: 10 }),
      board('other', { title: 'Icons' }),
      board('r1', { voted: 10, waiting: 0 }),
    ], NOW);
    expect(rows.map((r) => r.id)).toEqual(['r1', 'other']);
    expect(rows[0]).toMatchObject({ title: 'Studio homepage', facts: expect.stringContaining('2 parts · 10 to go'), progress: { done: 10, total: 20 } });
    expect(rows[0]!.parts!.map((p) => [p.id, p.title])).toEqual([['r1', 'Part 1'], ['r2', 'Part 2']]);
  });

  it('keeps a part its own title when it differs, and a lone member as a plain row', () => {
    const rows = groupedRows([board('p1'), board('p2', { group: 'p1', title: 'Type and spacing' })], NOW);
    expect(rows[0]!.parts!.map((p) => p.title)).toEqual(['Part 1', 'Type and spacing']);
    const lone = groupedRows([board('p2', { group: 'p1' })], NOW);
    expect(lone[0]).toMatchObject({ id: 'p2', title: 'Studio homepage' });
    expect(lone[0]!.parts).toBeUndefined();
  });

  it('names the group by its oldest board when the first is not in the list', () => {
    const rows = groupedRows([board('x', { group: 'gone', title: 'Later', createdAt: '2026-12-06T00:00:00Z' }), board('y', { group: 'gone', title: 'Earlier', createdAt: '2026-12-03T00:00:00Z' })], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'gone', title: 'Earlier' });
  });
});
