// Taste profile calculations in score.ts, trend.ts and days.ts.

import assert from 'node:assert';
import { describe, expect, it } from 'vitest';

import { dayCaption, dayColumns, dayGrid, daysOf, profileLine, ringArcs, streakOf, streakWords, ymd } from '../src/days.ts';
import { scoreBoard, tasteProfile, type ScoreInput } from '../src/score.ts';
import { TREND_MIN, compare, forecast, trendLines, trendOf, type TrendInput } from '../src/trend.ts';

// One board of the trend: `same` of `called` matched, a fifth of the rest far, three answers per card.
function board(i: number, called: number, same: number, more: Partial<TrendInput> = {}): TrendInput {
  const far = Math.floor((called - same) / 5);
  return {
    id: `b${i}`, title: `Board ${i}`, agent: 'Claude Code', host: 'studio', at: new Date(Date.UTC(2026, 9, 1 + i)).toISOString(),
    called, same, near: called - same - far, far, blind: called / 3, blindClose: called * 7 / 9,
    kinds: [{ kind: 'look', label: 'Looks', called, same, near: called - same - far, far }], ...more,
  };
}

describe('prediction trends', () => {
  it('orders points by first vote and counts boards below the threshold as skipped', () => {
    const t = trendOf([board(3, 20, 10), board(1, 40, 10), board(2, TREND_MIN - 1, 7), board(4, 10, 5), board(9, 0, 0)]);
    assert.deepStrictEqual(t.points.map((p) => p.id), ['b1', 'b3', 'b4']);
    assert.deepStrictEqual([t.boards, t.skipped, t.min], [3, 1, TREND_MIN]);
    assert.deepStrictEqual(t.points.map((p) => [p.exact, Math.round(p.chance * 1000)]), [[0.25, 333], [0.5, 333], [0.5, 333]]);
    // The running rate pools the boards, so a long board weighs more than a short one: 25 of 70, not the mean of 25%, 50% and 50%.
    assert.strictEqual(t.points[2]!.line, 25 / 70);
    assert.ok(t.points.every((p) => p.close > p.exact && p.close <= 1));
  });

  it('trend: with too few boards it says so in plain words and calls no direction; an estimate needs four boards', () => {
    const none = trendOf([]);
    assert.deepStrictEqual([none.direction, none.boards, none.next, none.recent], ['unknown', 0, undefined, undefined]);
    assert.ok(/No board has enough answered predictions/.test(none.headline));
    const three = trendOf([board(1, 20, 8), board(2, 20, 9), board(3, 20, 10)]);
    assert.strictEqual(three.direction, 'unknown');
    assert.ok(/on three boards so far/.test(three.headline) && /too few boards to call a trend: it takes six/.test(three.detail), three.headline + three.detail);
    assert.strictEqual(three.next, undefined);
    const five = trendOf([1, 2, 3, 4, 5].map((i) => board(i, 20, 8)));
    assert.ok(five.next && five.direction === 'unknown', 'five boards: an estimate, still no direction');
    assert.strictEqual(compare([1, 2, 3, 4, 5].map((i) => board(i, 20, 8))), null);
  });

  it('trend: up and down are called only when the gap is wider than the spread between boards', () => {
    const up = trendOf([6, 6, 7, 6, 7, 12, 13, 12, 13, 12].map((same, i) => board(i, 20, same)));
    assert.deepStrictEqual([up.direction, up.window, up.recent!.boards, up.before!.boards], ['up', 5, 5, 5]);
    assert.ok(/matched 62% of your answers on your last five boards, up from 32% on the five before\.$/.test(up.headline), up.headline);
    assert.ok(/wider than the usual spread/.test(up.detail));
    const down = trendOf([12, 13, 12, 13, 12, 6, 6, 7, 6, 7].map((same, i) => board(i, 20, same)));
    assert.ok(down.direction === 'down' && /down from 62%/.test(down.headline));
    // The same two averages with boards all over the place: the gap is inside the noise.
    const noisy = trendOf([2, 14, 4, 12, 3, 16, 4, 14, 2, 9].map((same, i) => board(i, 20, same)));
    assert.strictEqual(noisy.direction, 'flat');
    assert.ok(/inside the usual spread/.test(noisy.detail) && Math.abs(noisy.change!) < noisy.margin!);
    // Eight boards compare four with four; a one point gap is never called.
    assert.strictEqual(trendOf([8, 8, 8, 8, 8, 8, 8, 8].map((same, i) => board(i, 20, same))).window, 4);
    assert.strictEqual(trendOf(Array.from({ length: 10 }, (_, i) => board(i, 100, i < 5 ? 40 : 41))).direction, 'flat');
  });

  it('trend: when newer boards give more answers per card, the direction is read above a blind pick and the words say so', () => {
    // Four answers per card on the last five: a blind pick matches 1 in 4 there, 1 in 3 before. The raw share drops six points;
    // above a blind pick it is two points, inside the three point floor.
    const seq = Array.from({ length: 10 }, (_, i) => (i < 5 ? board(i, 100, 45) : board(i, 100, 39, { blind: 25, blindClose: 62.5 })));
    const t = trendOf(seq);
    assert.ok(Math.abs(t.change! + 0.06) < 1e-9);
    assert.ok(t.aboveChance && Math.abs(t.aboveChance.recent - 0.14) < 1e-9 && Math.abs(t.aboveChance.before - (0.45 - 1 / 3)) < 1e-9);
    assert.strictEqual(t.direction, 'flat');
    assert.ok(/more answers per card, so picking blind matches 25% there against 33%/.test(t.detail) && /no clear change\.$/.test(t.detail), t.detail);
    // With the same answers per card on both sides there is no such reading.
    assert.strictEqual(trendOf(Array.from({ length: 10 }, (_, i) => board(i, 100, i < 5 ? 45 : 39))).aboveChance, undefined);
  });

  it('trend: the next board gets the recent share and a range from the spread of recent boards; the range is tried on every past board', () => {
    const same = [8, 12, 10, 9, 11, 10, 12, 8, 10, 10, 9, 11];
    const seq = same.map((n, i) => board(i, 20, n));
    const t = trendOf(seq);
    const mid = same.slice(-5).reduce((a, b) => a + b, 0) / 100;
    assert.ok(t.next && Math.abs(t.next.mid - mid) < 1e-9 && t.next.lo < mid && t.next.hi > mid && t.next.lo >= 0 && t.next.hi <= 1);
    assert.strictEqual(t.next!.spreadBoards, 10);
    assert.ok(/likely between \d+% and \d+%/.test(t.next!.text) && /4 boards in 5/.test(t.next!.basis));
    assert.ok(t.next!.close.mid > t.next!.mid);
    // A board is tried against the range the boards before it gave: the first four have none.
    assert.deepStrictEqual(t.points.map((p) => !!p.expected), same.map((_, i) => i >= 4));
    assert.deepStrictEqual(t.points[4]!.expected, forecast(seq.slice(0, 4)));
    const tested = t.points.filter((p) => p.expected);
    assert.deepStrictEqual([t.backtest!.boards, t.backtest!.inside], [tested.length, tested.filter((p) => p.exact >= p.expected!.lo && p.exact <= p.expected!.hi).length]);
    assert.ok(new RegExp(`${t.backtest!.inside} of the ${t.backtest!.boards} boards`).test(t.backtest!.text));
    // Boards that all land on one share give a range of no width, and a board off it is outside.
    const flat = trendOf([...Array.from({ length: 6 }, (_, i) => board(i, 20, 10)), board(7, 20, 14)]);
    assert.deepStrictEqual([flat.points[6]!.expected, flat.points[6]!.inside], [{ mid: 0.5, lo: 0.5, hi: 0.5 }, false]);
    assert.strictEqual(forecast(seq.slice(0, 3)), null);
  });

  it('trend: the first boards against the last ones, and splits by kind of card, by agent and by machine', () => {
    const seq = Array.from({ length: 15 }, (_, i) => board(i, 20, i < 5 ? 6 : 12, {
      agent: i % 2 ? 'Codex' : 'Claude Code', host: i < 12 ? 'studio' : 'mbp',
      kinds: [{ kind: 'look', label: 'Looks', called: 12, same: i < 5 ? 3 : 8, near: 3, far: 1 }, { kind: 'claim', label: 'Claims', called: 8, same: i < 5 ? 3 : 4, near: 3, far: 1 }],
    }));
    const t = trendOf(seq);
    assert.ok(t.long && t.long.direction === 'up' && /31?0% on your first five boards, 60% on your last five\. That rise is wider/.test(t.long.text), t.long?.text);
    assert.strictEqual(t.direction, 'flat', 'level over the last ten');
    assert.deepStrictEqual(t.kinds.map((k) => [k.key, k.boards, k.called]), [['look', 15, 180], ['claim', 15, 120]]);
    assert.strictEqual(t.kinds[0]!.window, 5);
    assert.deepStrictEqual(t.agents.map((g) => [g.label, g.boards]).sort(), [['Claude Code', 8], ['Codex', 7]]);
    assert.deepStrictEqual(t.machines.map((g) => [g.label, g.boards, g.direction]), [['studio', 12, 'up'], ['mbp', 3, 'unknown']]);
    const lines = trendLines(t).join('\n');
    for (const s of ['by kind of card', 'by agent that predicted', 'by the machine the agent ran on', 'board by board, oldest first', 'expected ']) assert.ok(lines.includes(s), s);
    // A hidden board is a point with no name.
    const hidden = trendOf([board(1, 20, 8, { id: undefined, title: undefined }), board(2, 20, 9)]);
    assert.ok(hidden.points[0]!.id === undefined && trendLines(hidden).join('\n').includes('(hidden)'));
  });
});

const input = (spec: ScoreInput['spec'], votes: Record<string, string>, notes: string[] = [], more: Partial<ScoreInput> = {}): ScoreInput => ({
  id: 'x', title: 'X', agent: null, origin: null, spec, voter: 'robin',
  votes: new Map(Object.entries(votes).map(([k, v]) => [k, { v, t: '2026-11-20T10:00:00.000Z' }])),
  notes: new Map(notes.map((k) => [k, '2026-11-20T10:05:00.000Z'])), ...more,
});

describe('board scoring', () => {
  it('a board says what picking blind would match, 1 in 3 on three answers and 1 in 4 on four', () => {
    const three = { meta: { title: 'X' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'a', kind: 'image', call: { v: 'love' } }, { id: 'b', kind: 'image', call: { v: 'no' } }, { id: 'c', kind: 'image' }] }] }] };
    const votes = { a: 'love', b: 'love', c: 'maybe' };
    const r3 = scoreBoard(input(three, votes));
    expect([r3.score.predictions.called, Math.round(r3.score.chance * 1000), Math.round(r3.blindClose * 1000)]).toEqual([2, 333, 1556]);
    const four = { ...three, meta: { title: 'X', answers: 4 } };
    expect(scoreBoard(input(four, votes)).score.chance).toBe(0.25);
    expect(scoreBoard(input(three, {})).score.chance).toBe(0);
  });

  it('prefers a named prediction over a shared one and skips voters excluded by callsFor', () => {
    const items = [{ id: 'a', kind: 'image', call: { v: 'love' }, calls: { robin: { v: 'no' } } }, { id: 'b', kind: 'image', call: { v: 'love' } }];
    const spec = { meta: { title: 'X' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items }] }] };
    expect(scoreBoard(input(spec, { a: 'no', b: 'love' })).score.predictions).toEqual({ called: 1, same: 1, near: 0, far: 0 });
    const others = { meta: { title: 'X', callsFor: ['kelley'] }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'b', kind: 'image', call: { v: 'love' } }] }] }] };
    expect(scoreBoard(input(others, { b: 'love' })).score.sealed).toBe(0);
  });

  it('counts time between answers up to five minutes, middle answers, notes on cards of this build only', () => {
    const spec = { meta: { title: 'X' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }] }] };
    const r = scoreBoard({ ...input(spec, {}, ['a', 'gone']), votes: new Map([
      ['a', { v: 'agree', t: '2026-11-20T10:00:00.000Z' }], ['b', { v: 'partly', t: '2026-11-20T10:04:00.000Z' }],
      ['c', { v: 'agree', t: '2026-11-20T11:00:00.000Z' }], ['gone', { v: 'agree', t: '2026-11-20T10:01:00.000Z' }],
    ]) });
    expect(r.score.you).toMatchObject({ voted: 3, notes: 1, noted: 1, middle: 1, minutes: 4, days: 1 });
  });

  it('a hidden board counts in every total and is named in no list', () => {
    const spec = { meta: { title: 'X' }, sections: [{ id: 's', title: 'Sec', families: [{ id: 'f', judge: 'agree', items: Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, call: { v: 'agree' } })) }] }] };
    const votes = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${i}`, 'agree']));
    const one = input(spec, votes, [], { id: 'one' });
    const two = input(spec, votes, [], { id: 'two' });
    const p = tasteProfile([{ input: one, scored: scoreBoard(one), named: true }, { input: two, scored: scoreBoard(two), named: false }]);
    expect([p.you.voted, p.predictions.called, p.unnamed]).toEqual([18, 18, 1]);
    expect(p.boards.map((b) => b.boardId)).toEqual(['one']);
    expect(p.areas.map((a) => [a.boardId, a.title])).toEqual([['one', 'Sec']]);
    expect(p.hours.every((h) => !('two' in h[3]))).toBe(true);
    expect(p.trend.points.map((x) => x.id ?? null).sort()).toEqual([null, 'one']);
  });
});

// Local days: the test's own clock decides the day, so build hours from local times.
const hourOf = (y: number, m: number, d: number, h = 12): number => Math.floor(new Date(y, m - 1, d, h).getTime() / 3600e3);

describe('the streak and voting days', () => {
  const today = '2026-12-02';
  it('counts days in a row; a run that ended yesterday is alive until today ends', () => {
    const days = daysOf([[hourOf(2026, 11, 29), 3, 0, { a: 3 }], [hourOf(2026, 11, 30), 2, 1, { a: 1, b: 1 }], [hourOf(2026, 12, 1), 5, 0, {}], [hourOf(2026, 11, 20), 9, 0, {}]]);
    const st = streakOf(days, today);
    expect(st).toEqual({ cur: 3, voted: false, best: 3, lastEnd: '2026-12-01', lastRun: 3 });
    expect(ringArcs(st)).toEqual([false, false, false, true, true, true, false]);
    expect(streakWords(st, today)).toEqual({ title: '3 days in a row', sub: 'Vote today to keep it', tone: 'warn' });
    const voted = streakOf({ ...days, [today]: { c: 1, n: 0, b: {} } }, today);
    expect([voted.cur, voted.voted]).toEqual([4, true]);
    expect(ringArcs(voted)).toEqual([false, false, false, true, true, true, true]);
    expect(streakWords(voted, today)).toMatchObject({ title: '4 days in a row', sub: 'Voted today', tone: 'voted' });
  });

  it('a lost run empties the ring and names when it ended', () => {
    const days = daysOf([[hourOf(2026, 11, 29), 3, 0, {}], [hourOf(2026, 11, 30), 2, 0, {}]]);
    const st = streakOf(days, today);
    expect([st.cur, st.lastRun, st.best]).toEqual([0, 2, 2]);
    expect(ringArcs(st).some(Boolean)).toBe(false);
    expect(streakWords(st, today)).toEqual({ title: 'No streak right now', sub: 'Your 2 day run ended on Monday. Answer a card to start again.', tone: 'plain' });
    expect(streakWords(streakOf(days, '2026-12-05'), '2026-12-05').sub).toBe('Your 2 day run ended Nov 30. Answer a card to start again.');
    expect(streakWords(streakOf({}, today), today)).toEqual({ title: 'No streak yet', sub: 'Answer a card today to start one', tone: 'plain' });
  });

  it('draws Sunday-first week columns shaded by daily vote quartiles and leaves future days blank', () => {
    const days = daysOf([1, 2, 3, 4, 8].map((c, i) => [hourOf(2026, 11, 24 + i), c, 0, {}] as [number, number, number, Record<string, number>]));
    const g = dayGrid(days, today, 8);
    expect(g.cells).toHaveLength(56);
    // Dec 2 2026 is a Wednesday: the last column runs Sunday Nov 29 to Saturday Dec 5.
    expect(g.cells.slice(49).map((c) => c?.key ?? null)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', null, null, null]);
    expect(g.cells.find((c) => c?.today)?.key).toBe(today);
    // Cuts at 2, 3 and 4 (the counts at a quarter, half and three quarters): 1 and 2 shade 1, then 2, 3, 4.
    expect(g.cells.filter((c) => c && c.level).map((c) => c!.level)).toEqual([1, 1, 2, 3, 4]);
    expect(g.months.filter(Boolean)).toEqual(['Oct', 'Nov']);
    expect([dayColumns(300), dayColumns(2000), dayColumns(400)]).toEqual([16, 53, 23]);
  });

  it('says the picked day, naming only boards the list shows, else the whole record', () => {
    const days = daysOf([[hourOf(2026, 11, 30), 3, 1, { a: 1, b: 2 }], [hourOf(2026, 12, 1), 2, 0, { c: 2 }]]);
    const name = (id: string): string | null => ({ a: 'Alpha', b: 'Beta' } as Record<string, string>)[id] ?? null;
    expect(dayCaption(days, '2026-11-30', name)).toEqual({ head: 'Mon, Nov 30 · 3 cards · 1 note', line: 'Beta', more: ' and 1 more' });
    expect(dayCaption(days, '2026-12-01', name)).toEqual({ head: 'Tue, Dec 1 · 2 cards', line: '', more: '' });
    expect(dayCaption(days, '2026-11-02', name)).toEqual({ head: 'Mon, Nov 2', line: 'No cards', more: '' });
    expect(dayCaption(days, null, name)).toEqual({ head: '5 cards on 2 days', line: 'Since Nov 30', more: '' });
    expect(dayCaption({}, null, name).head).toBe('No voting days yet');
    expect(ymd(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('the profile row leads with the next board, else the matched share, else cards and notes', () => {
    const t = trendOf(Array.from({ length: 6 }, (_, i) => board(i, 20, 10)));
    expect(profileLine({ you: { voted: 0, notes: 0 } as never, predictions: { called: 0, same: 0 } as never, trend: trendOf([]) })).toBeNull();
    expect(profileLine({ you: { voted: 1, notes: 1 } as never, predictions: { called: 0, same: 0 } as never, trend: trendOf([]) })?.before).toBe('1 card · 1 note');
    expect(profileLine({ you: { voted: 3, notes: 1 } as never, predictions: { called: 0, same: 0 } as never, trend: trendOf([]) })?.before).toBe('3 cards · 1 note');
    expect(profileLine({ you: { voted: 12, notes: 3 } as never, predictions: { called: 0, same: 0 } as never, trend: trendOf([]) })).toEqual({ before: '12 cards · 3 notes', bold: '', after: '' });
    expect(profileLine({ you: { voted: 120, notes: 3 } as never, predictions: { called: 120, same: 60 } as never, trend: t })).toEqual({ before: 'Next board: about ', bold: '50%', after: ' of predictions should match · no clear change' });
    expect(profileLine({ you: { voted: 20, notes: 3 } as never, predictions: { called: 20, same: 5 } as never, trend: trendOf([board(1, 20, 5)]) })).toEqual({ before: 'Predictions matched ', bold: '25%', after: ' of 20 answers · too few boards for a trend' });
  });
});

describe('the profile screen', () => {
  const spec = (n: number) => ({ meta: { title: 'X' }, sections: [{ id: 's', title: 'Sec', families: [{ id: 'f', judge: 'agree', items: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, call: { v: 'agree' } })) }] }] });
  const scoredBoard = (id: string, n: number, same: number, at: string) => {
    const votes = new Map(Array.from({ length: n }, (_, i) => [`c${i}`, { v: i < same ? 'agree' : 'partly', t: new Date(Date.parse(at) + i * 60e3).toISOString() }]));
    const inp: ScoreInput = { id, title: `Board ${id}`, agent: null, origin: null, spec: spec(n), voter: 'robin', votes, notes: new Map([['c0', at]]) };
    return { input: inp, scored: scoreBoard(inp), named: true };
  };

  it('summarizes voter activity, answers, sections and individual boards', async () => {
    const { profileView } = await import('../src/profile.ts');
    const p = tasteProfile(Array.from({ length: 6 }, (_, i) => scoredBoard(`b${i}`, 10, 4 + (i % 3), `2026-11-${10 + i}T10:00:00.000Z`)));
    const v = profileView(p, daysOf(p.hours));
    expect(v.tiles.map((x) => [x.label, x.text, x.sub])).toEqual([
      ['Cards', '60', 'answered on 6 boards'], ['Notes', '6', 'on 10% of answers'], ['Time', '54', 'voting, over 6 days'],
    ]);
    expect(v.tiles[2]!.unit).toBe('min');
    expect(v.trend?.title).toBe('No clear change');
    expect(v.trend?.cells.map((c) => c.label)).toEqual(['The 3 before', 'Last 3 boards']);
    expect(v.every?.legend.map((l) => [l.label, l.pct])).toEqual([['Matched', 50], ['Close', 50], ['Further off', 0]]);
    expect(v.best?.rows).toHaveLength(3);
    expect(v.worst?.rows[0]?.value).toBe('40%');
    expect(v.boards?.rows[0]).toMatchObject({ boardId: 'b5', title: 'Board b5', value: '60%' });
    expect(v.boards?.rows[0]?.sub).toMatch(/^10 answers · 1 note · (inside|above|below) the \d+% to \d+% expected$/);
    expect(v.foot.text).toBe('Agents read the same numbers with ');
  });

  it('with no sealed prediction answered, says so and shows no trend', async () => {
    const { profileView } = await import('../src/profile.ts');
    const plain: ScoreInput = { id: 'p', title: 'P', agent: null, origin: null, spec: { meta: { title: 'P' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'a' }] }] }] }, voter: 'robin', votes: new Map([['a', { v: 'agree', t: '2026-11-20T10:00:00.000Z' }]]), notes: new Map() };
    const p = tasteProfile([{ input: plain, scored: scoreBoard(plain), named: true }]);
    const v = profileView(p, daysOf(p.hours));
    expect(v.noReads).toMatch(/^No board you answered carries sealed predictions yet\./);
    expect([v.trend, v.every, v.best]).toEqual([undefined, undefined, undefined]);
    expect(v.boards?.rows[0]).toMatchObject({ value: null, sub: '1 answer · 0 notes · no predictions' });
  });
});
