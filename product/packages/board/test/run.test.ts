// The run planner in packages/board/src/run.ts orders sections across boards. The caller handles visibility and tile colors.

import assert from 'node:assert';
import { describe, it } from 'vitest';

import { planRun, runOrder, runSections, type RunBoard } from '../src/run.ts';

const ids = (p: string, n: number, from = 1): string[] => Array.from({ length: n }, (_, i) => `${p}${i + from}`);
const board = (id: string, voted: number, updatedAt: string, sections: Record<string, string[][]>, lastVoteAt?: string): RunBoard => ({
  id, title: id.toUpperCase(), project: 'lab', updatedAt, lastVoteAt: voted ? lastVoteAt || updatedAt : null, voted,
  sections: Object.entries(sections).map(([sid, families]) => ({ id: sid, title: `Section ${sid}`, families })),
});
const sectionStint = (families: string[][]): string[] => families.flat();

describe('a run across boards', () => {
  it('keeps a section together in one stint up to the URL length limit', () => {
    assert.deepStrictEqual(sectionStint([]), []);
    assert.deepStrictEqual(sectionStint([ids('a', 20), ids('b', 3), ids('c', 9), ids('d', 12)]), [...ids('a', 20), ...ids('b', 3), ...ids('c', 9), ...ids('d', 12)], 'every card once, in order');
    // All 148 card IDs fit in this stint’s URL.
    const big = planRun([board('big', 1, '2026-11-01', { s: [ids('card-number-', 100), ids('card-number-x', 48)] })], {}, 5);
    assert.deepStrictEqual(big.stints.map((s) => [s.cards.length, s.todo, s.sectionLeft]), [[148, 148, 148]]);
    assert.ok(big.stints[0]!.url.length < 6000);
    // Past the address cap the stint carries the cards that fit, and the section says how many are left.
    const huge = planRun([board('huge', 1, '2026-11-01', { s: [ids('a-very-long-card-id-for-the-cap-', 400)] })], {}, 5).stints[0]!;
    assert.ok(huge.url.length <= 6000 && huge.cards.length < 400 && huge.sectionLeft === 400 && huge.todo === huge.cards.length);
  });

  it('run: the turn order alternates the board closest to done with the newest board not started', () => {
    const boards = [
      board('big', 5, '2026-11-02', { s: [ids('g', 40)] }), board('fresh-old', 0, '2026-11-01', { s: [ids('o', 9)] }),
      board('small', 30, '2026-11-04', { s: [ids('s', 2)] }), board('fresh-new', 0, '2026-11-05', { s: [ids('n', 9)] }), board('mid', 3, '2026-11-03', { s: [ids('m', 12)] }),
    ];
    assert.deepStrictEqual(runOrder(boards).map((b) => b.id), ['small', 'fresh-new', 'mid', 'fresh-old', 'big']);
  });

  it('run: boards take turns, a board\'s sections come in order, and two stints in a row share a board only when no other waits', () => {
    const boards = [
      board('a', 4, '2026-11-01', { s1: [ids('a', 3)], s2: [ids('b', 4)], s3: [ids('c', 2)] }),
      board('b', 0, '2026-11-02', { s1: [ids('p', 5)] }),
      board('c', 9, '2026-11-03', { s1: [ids('x', 40)] }),
    ];
    const plan = planRun(boards, {}, 50);
    assert.deepStrictEqual(plan.stints.map((s) => `${s.boardId}:${s.section.id}:${s.todo}`), ['a:s1:3', 'b:s1:5', 'c:s1:40', 'a:s2:4', 'a:s3:2']);
    assert.deepStrictEqual([plan.cards, plan.boards, plan.skipped, plan.next!.boardId], [54, 3, 0, 'a']);
    for (let i = 1; i < plan.stints.length; i++) if (plan.stints[i]!.boardId === plan.stints[i - 1]!.boardId) assert.ok(plan.stints.slice(i).every((s) => s.boardId === plan.stints[i]!.boardId), 'only the last board repeats');
    assert.deepStrictEqual(plan.stints[0]!.cards, ['a1', 'a2', 'a3']);
    assert.strictEqual(plan.stints[0]!.url, '/taste/a?run=a1,a2,a3');
    assert.deepStrictEqual([plan.stints[2]!.sectionLeft, plan.stints[2]!.boardLeft, plan.stints[2]!.cards.length], [40, 40, 40]);
    assert.deepStrictEqual([plan.stints[3]!.sectionLeft, plan.stints[3]!.boardLeft, plan.stints[4]!.boardLeft], [4, 6, 2]);
    assert.strictEqual(planRun(boards, {}, 1).stints.length, 1, 'the limit');
    assert.deepStrictEqual(planRun(boards, {}, 1).cards, 54, 'the totals do not depend on the limit');
    assert.deepStrictEqual(planRun([], {}, 5), { next: null, stints: [], cards: 0, boards: 0, skipped: 0 });
  });

  it('run: what a device remembers moves the turn on, holds skipped cards back and brings the stint in hand first', () => {
    const boards = [board('a', 4, '2026-11-01', { s1: [ids('a', 3)], s2: [ids('b', 4)] }), board('b', 0, '2026-11-02', { s1: [ids('p', 5)] }), board('c', 9, '2026-11-03', { s1: [ids('x', 6)] })];
    // a and b had their turn: c is next, then a again.
    assert.deepStrictEqual(planRun(boards, { played: ['a', 'b'] }, 3).stints.map((s) => s.boardId), ['c', 'a', 'b']);
    assert.deepStrictEqual(planRun(boards, { played: ['b', 'a'] }, 2).stints.map((s) => s.boardId), ['c', 'b']);
    // Skipped cards are out of the plan and counted; a board with only skipped cards has no turn.
    const skip = planRun(boards, { skip: { a: ['a2'], b: ids('p', 5), zz: ['nope'] } }, 9);
    assert.deepStrictEqual(skip.stints.map((s) => `${s.boardId}:${s.cards.join(',')}`), ['c:x1,x2,x3,x4,x5,x6', 'a:a1,a3', 'a:b1,b2,b3,b4']);
    assert.deepStrictEqual([skip.cards, skip.boards, skip.skipped], [12, 2, 6]);
    assert.deepStrictEqual(planRun(boards, { skip: { a: [...ids('a', 3), ...ids('b', 4)], b: ids('p', 5), c: ids('x', 6) } }, 9), { next: null, stints: [], cards: 0, boards: 0, skipped: 18 });
    // The stint in hand: a2 and a3 were answered elsewhere since (they are no longer in the board's open cards), b1 is open.
    const resume = planRun(boards, { played: ['c', 'a'], resume: { boardId: 'a', cards: ['zz1', 'zz2', 'b1'] } }, 3);
    assert.deepStrictEqual(resume.stints.map((s) => `${s.boardId}:${s.cards.join(',')}:${s.todo}`), ['a:zz1,zz2,b1:1', 'b:p1,p2,p3,p4,p5:5', 'c:x1,x2,x3,x4,x5,x6:6']);
    assert.strictEqual(resume.cards, 18, 'a held card is counted once');
    assert.deepStrictEqual(planRun(boards, { resume: { boardId: 'a', cards: ['gone'] } }, 2).stints.map((s) => `${s.boardId}:${s.cards[0]}`), ['c:x1', 'b:p1'], 'nothing left of it: the plan as it stands');
  });
  it('reads a board\'s sections: the open round, no answer, no placeholder, title else kicker else id', () => {
    const spec = { sections: [
      { id: 'one', kicker: 'First', families: [{ items: [{ id: 'a1' }, { id: 'a2' }, { id: 'ph', kind: 'placeholder' }] }, { items: [{ id: 'a3' }] }] },
      { id: 'two', title: 'The second', families: [{ items: [{ id: 'b1' }, { id: 'b2' }] }] },
      { id: 'three', families: [{ items: [{ id: 'c1' }] }] },
    ] };
    const sitting = new Map([['a1', 1], ['a2', 1], ['a3', 1], ['b1', 1], ['b2', 2], ['c1', 1]]);
    assert.deepStrictEqual(runSections(spec, sitting, 1, new Set(['a2', 'c1'])), [
      { id: 'one', title: 'First', families: [['a1'], ['a3']] },
      { id: 'two', title: 'The second', families: [['b1']] },
    ]);
  });
});
