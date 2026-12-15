// All cards (packages/board/src/grid.ts): the engine's grid words and counts (board.template.html:1466-1625).

import { describe, expect, it } from 'vitest';

import { roundWith } from '../src/use-board.ts';
import { faces } from '../src/faces.ts';
import { GRID_FILTERS, gridView } from '../src/grid.ts';
import { votableCards } from '../src/spec.ts';
import type { BoardView } from '../src/views.ts';

const spec = {
  meta: { title: 'Icons', sitting: 1 },
  sections: [
    { id: 'icons', kicker: 'Icons', title: 'Which icon?', lead: 'At home-screen size.', families: [
      { id: 'drops', name: 'Drops', why: 'The plainest mark.', judge: 'look', items: [{ id: 'd1', n: 1, kind: 'image', file: 'a.png', title: 'Drop 1' }, { id: 'd2', n: 2, kind: 'image', file: 'b.png', title: 'Drop 2' }, { id: 'ph', kind: 'placeholder', title: 'Two more' }] },
      { id: 'bad', name: 'Bad', judge: 'avoid', items: [{ id: 'x1', n: 3, kind: 'image', file: 'c.png', title: 'Bad 1' }] },
    ] },
    { id: 'later', title: 'Later', families: [{ id: 'l', name: 'Later', judge: 'agree', items: [{ id: 'l1', n: 4, title: 'Claim', sitting: 2 }] }] },
  ],
};
const board = (votes: Record<string, string>): BoardView => ({
  boardId: 'b', title: 'Icons', summary: null, host: null, agent: null, cards: 4, voted: Object.keys(votes).length, createdAt: '', updatedAt: '', project: null, lastVoteAt: null,
  sitting: 1, sittings: 2, waiting: 0, later: 1, fresh: null, change: null, openedAt: null, next: null, voterId: 'robin',
  cardList: votableCards(spec).map((c) => ({ ...c, answers: [], vote: votes[c.id] ?? null, note: null, pins: [], votedAt: null })), spec,
} as unknown as BoardView);

describe('All cards', () => {
  it('counts the open round, names each section, family and filter as the engine does', () => {
    const b = board({ d1: 'love' });
    const v = gridView(b, faces(b), new Map([['d1', 'love']]), new Map([['d1', 'Clean']]), GRID_FILTERS, false);
    expect(v.progress.text).toBe('1 of 3 voted in round 1');
    expect(v.toc).toEqual([{ id: 'icons', label: 'Icons', count: '1/3' }]);
    expect(v.judges.map((j) => j.label)).toEqual(['All card types', 'Look cards (2)', 'Anti-example cards (1)', 'Statement cards (1)']);
    const [drops, bad] = v.sections[0]!.families;
    expect(drops).toMatchObject({ name: 'Drops', count: '1 of 2 voted · 1 coming', why: 'The plainest mark.' });
    expect(drops!.cards.map((c) => [c.id, c.chip?.label ?? null, c.note ?? null])).toEqual([['d1', 'Love', '“Clean”'], ['d2', null, null], ['ph', null, null]]);
    expect(drops!.cards[2]!.placeholder).toEqual({ label: 'Coming tomorrow', title: 'Two more' });
    expect(drops!.cards[0]!.answers.map((a) => [a.value, a.key])).toEqual([['love', 1], ['maybe', 2], ['no', 3]]);
    expect(bad!.anti).toBe('Anti-examples, grouped on purpose. For each one: Should we avoid this?');
    expect(v.sections.map((s) => s.id)).toEqual(['icons']);
  });

  it("keeps the red avoid tone on the answer and chip of an Avoid card", () => {
    const b = board({ x1: 'avoid' });
    const v = gridView(b, faces(b), new Map([['x1', 'avoid']]), new Map(), GRID_FILTERS, false);
    const x1 = v.sections[0]!.families[1]!.cards[0]!;
    expect(x1.chip).toEqual({ label: 'Yes, avoid it', tone: 'avoid' });
    expect(x1.answers.map((a) => [a.value, a.tone])).toEqual([['avoid', 'avoid'], ['unsure', 'mixed'], ['fine', 'no']]);
    // A three-answer Look card uses the same green Love tone as the card stack.
    expect(v.sections[0]!.families[0]!.cards[0]!.answers.map((a) => a.tone)).toEqual(['yes', 'mixed', 'no']);
  });

  it("uses the tones of a custom judge regardless of answer order", () => {
    const own = { ...spec, judges: { vibe: { prompt: 'Vibe?', votes: [['meh', 'Meh', 'neg'], ['wow', 'Wow', 'top'], ['ok', 'OK', 'pos']] } }, sections: [{ id: 'v', title: 'Vibes', families: [{ id: 'v', name: 'Vibes', judge: 'vibe', items: [{ id: 'v1', n: 1, title: 'One' }] }] }] };
    const b = { ...board({ v1: 'wow' }), spec: own, cardList: votableCards(own).map((c) => ({ ...c, answers: [], vote: c.id === 'v1' ? 'wow' : null, note: null, pins: [], votedAt: null })) } as unknown as BoardView;
    const v = gridView(b, faces(b), new Map([['v1', 'wow']]), new Map(), GRID_FILTERS, false);
    const v1 = v.sections[0]!.families[0]!.cards[0]!;
    expect(v1.answers.map((a) => [a.value, a.tone])).toEqual([['meh', 'no'], ['wow', 'star'], ['ok', 'yes']]);
    expect(v1.chip).toEqual({ label: 'Wow', tone: 'star' });
    // A four-answer board whose own judge does not lead with top (rebuild-keep's Change, Keep, Unsure, Drop): each
    // answer keeps its own tone, where the board's side mapping makes the first one Love blue.
    const four = { ...own, meta: { ...own.meta, answers: 4 }, judges: { keep4: { votes: [['change', 'Change', 'mid'], ['keep', 'Keep', 'pos'], ['unsure', 'Unsure', 'mid'], ['drop', 'Drop', 'neg']] } }, sections: [{ id: 'k', title: 'Keep', families: [{ id: 'k', name: 'Keep', judge: 'keep4', items: [{ id: 'k1', n: 1, title: 'One' }] }] }] };
    const b4 = { ...board({}), spec: four, cardList: votableCards(four).map((c) => ({ ...c, answers: [], vote: null, note: null, pins: [], votedAt: null })) } as unknown as BoardView;
    const k1 = gridView(b4, faces(b4), new Map(), new Map(), GRID_FILTERS, false).sections[0]!.families[0]!.cards[0]!;
    expect(k1.answers.map((a) => [a.value, a.tone])).toEqual([['change', 'mixed'], ['keep', 'yes'], ['unsure', 'mixed'], ['drop', 'no']]);
  });

  it('filters: unrated only, one card type, all rounds with a round tag', () => {
    const b = board({ d1: 'love' });
    const f = faces(b);
    const votes = new Map([['d1', 'love']]);
    const unrated = gridView(b, f, votes, new Map(), { ...GRID_FILTERS, unrated: true }, false);
    expect(unrated.sections[0]!.families[0]!.cards.map((c) => c.id)).toEqual(['d2']);
    const avoid = gridView(b, f, votes, new Map(), { ...GRID_FILTERS, judge: 'avoid' }, false);
    expect(avoid.sections.flatMap((s) => s.families.flatMap((x) => x.cards.map((c) => c.id)))).toEqual(['x1']);
    const all = gridView(b, f, votes, new Map(), { ...GRID_FILTERS, allRounds: true }, false);
    expect(all.progress.text).toBe('1 of 4 voted (all rounds)');
    expect(all.sections[1]!.families[0]!.cards[0]).toMatchObject({ id: 'l1', round: 'Round 2' });
  });
});

describe('a grid tile from another round', () => {
  it('inserts the selected card in board order', () => {
    const card = (id: string, sitting: number) => ({ id, sitting }) as unknown as BoardView['cardList'][number];
    const b = { cardList: [card('a', 1), card('b', 2), card('c', 1), card('d', 2)] };
    const round = [b.cardList[0]!, b.cardList[2]!];
    expect(roundWith(b, round, 'b').map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(roundWith(b, round, 'c')).toBe(round);
    expect(roundWith(b, round, 'zz')).toBe(round);
    expect(roundWith(b, round, null)).toBe(round);
  });
});
