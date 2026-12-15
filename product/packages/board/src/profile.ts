// Format GET /api/taste-profile for the taste-profile component.

import type { ProfileGroupRow, ProfileRow, ProfileView, TrendGlyph } from '@humanctl/ui/blocks/taste-profile';

import type { Day } from './days.ts';
import type { TasteProfile } from './score.ts';
import type { Direction, TasteTrend, TrendGroup } from './trend.ts';

export type { ProfileView };

const num = (n: number): string => Number(n || 0).toLocaleString('en-US');
const pctOf = (n: number, of: number): number => (of ? Math.round((n / of) * 100) : 0);
const trP = (r: number): string => `${Math.round(r * 100)}%`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string): string => { const d = new Date(iso); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

const DIR: Record<TrendGlyph, string> = {
  up: 'Getting better', down: 'Getting worse', flat: 'No clear change', unknown: 'Too early to say',
  rose: 'Up since the start, level lately', fell: 'Down since the start, level lately',
};
const dirWord = (d: Direction): string => (d === 'up' ? 'better' : d === 'down' ? 'worse' : 'no clear change');

function groupRows(list: TrendGroup[], name: (g: TrendGroup) => string): ProfileGroupRow[] {
  return list.map((g) => ({
    label: name(g), value: trP(g.exact), exact: g.exact, close: g.close,
    sub: `${num(g.called)} ${plural(g.called, 'answer')} on ${g.boards} ${plural(g.boards, 'board')}`,
    ...(g.window && g.recent !== undefined && g.before !== undefined ? { sub2: `Last ${g.window} boards ${trP(g.recent)} · the ${g.window} before ${trP(g.before)} · ${dirWord(g.direction)}` } : {}),
  }));
}

function trendView(t: TasteTrend, hostName: (h: string) => string): NonNullable<ProfileView['trend']> {
  const far = t.direction === 'flat' && t.long ? t.long.direction : '';
  const glyph: TrendGlyph = far === 'up' ? 'rose' : far === 'down' ? 'fell' : t.direction;
  const n = t.points.length;
  const w = t.window;
  const cells = t.recent && t.before && w ? [
    ...(t.long ? [{ label: `First ${w} boards`, value: trP(t.long.first.exact), now: false }] : []),
    { label: `The ${w} before`, value: trP(t.before.exact), now: false },
    { label: `Last ${w} boards`, value: trP(t.recent.exact), now: true },
  ] : [];
  const lines = [...(cells.length ? [] : [t.headline]), t.detail, ...(t.long ? [t.long.text] : [])];
  const chart = n > 1 ? {
    points: t.points.map((p) => {
      const e = p.expected;
      return {
        title: p.title ?? 'A hidden board', at: day(p.at), exact: p.exact, close: p.close, line: p.line, lineClose: p.lineClose, chance: p.chance,
        ...(e ? { expected: { lo: e.lo, hi: e.hi } } : {}),
        caption: `${day(p.at)} · ${trP(p.exact)} matched of ${num(p.called)} · ${trP(p.close)} matched or close${e ? ` · ${p.inside ? 'inside' : p.exact > e.hi ? 'above' : 'below'} the ${trP(e.lo)} to ${trP(e.hi)} expected` : ''}`,
      };
    }),
    ...(t.next ? { next: { mid: t.next.mid, lo: t.next.lo, hi: t.next.hi } } : {}),
    label: `The share of predictions that matched, board by board, ${n} boards. ${t.headline}`,
    idle: { head: `${n} boards, oldest on the left`, line: 'Touch or point at the chart to read one board.' },
    key: [
      { kind: 'exact' as const, bold: 'Matched', text: ' · the prediction was the answer you gave' },
      { kind: 'close' as const, bold: 'Matched or close', text: ' · your answer or the one next to it, like Like when you said Love' },
      { kind: 'blind' as const, bold: 'Picking blind', text: ' · what a guess with no read of you would match' },
      { kind: 'line' as const, bold: '', text: `Each line is the running share over ${w || 5} boards.${t.skipped ? ` ${t.skipped} ${plural(t.skipped, 'board')} with under ${t.min} answered predictions ${t.skipped === 1 ? 'is' : 'are'} left out.` : ''}` },
      ...(t.next ? [{ kind: 'next' as const, bold: 'Next', text: ' · the range the next board should land in' }] : []),
    ],
  } : undefined;
  const next = t.next ? {
    rows: [
      { value: trP(t.next.mid), text: 'of predictions should match your answer', sub: `Likely between ${trP(t.next.lo)} and ${trP(t.next.hi)}`, close: false },
      { value: trP(t.next.close.mid), text: 'should match or be close', sub: `Likely between ${trP(t.next.close.lo)} and ${trP(t.next.close.hi)}`, close: true },
    ],
    note: t.next.basis + (t.backtest ? ` ${t.backtest.text}` : ''),
  } : { rows: [], note: `An estimate needs four boards with at least ${t.min} answered predictions each. There ${n === 1 ? 'is 1' : `are ${n}`} so far.` };
  const groups: NonNullable<ProfileView['trend']>['groups'] = [];
  const kinds = t.kinds.filter((g) => g.called);
  if (kinds.length > 1) groups.push({ title: 'By kind of card', cap: 'How often a prediction matched your answer, for each kind of card. The bar adds the share that was close.', rows: groupRows(kinds, (g) => g.label) });
  if (t.agents.length > 1) groups.push({ title: 'By agent that predicted', cap: 'How often each agent’s predictions matched your answer.', rows: groupRows(t.agents, (g) => g.label) });
  else if (t.machines.length > 1) groups.push({ title: 'By machine', cap: `Every board so far was predicted by ${t.agents[0]?.label ?? 'one agent'}. This is the share matched by the machine it ran on.`, rows: groupRows(t.machines, (g) => hostName(g.label)) });
  return {
    glyph, title: DIR[glyph], sub: w ? `Your last ${w} boards, the ${w} before${t.long ? `, the first ${w}` : ''}` : `${n} of the ${t.need} boards a trend needs`,
    cells, cellsLabel: t.headline, lines, ...(chart ? { chart } : {}), next, groups,
  };
}

/** The profile screen from the profile and the local days (for "over N days"). `hostName` names a machine. */
export function profileView(p: TasteProfile, days: Record<string, Day>, hostName: (h: string) => string = (h) => h): ProfileView {
  const y = p.you;
  const r = p.predictions;
  const voteDays = Object.values(days).filter((d) => d.c).length;
  const hrs = y.minutes >= 90 ? { text: (y.minutes / 60).toFixed(y.minutes >= 600 ? 0 : 1), unit: 'h' } : { text: String(y.minutes), unit: 'min' };
  const view: ProfileView = {
    tiles: [
      { tone: 'cards', label: 'Cards', value: y.voted, text: num(y.voted), sub: `answered on ${y.boardsVoted} ${plural(y.boardsVoted, 'board')}` },
      { tone: 'notes', label: 'Notes', value: y.notes, text: num(y.notes), sub: `on ${pctOf(y.noted, y.voted)}% of answers` },
      { tone: 'time', label: 'Time', value: null, text: hrs.text, unit: hrs.unit, sub: `voting, over ${voteDays} ${plural(voteDays, 'day')}` },
    ],
    foot: { text: p.unnamed ? `${p.unnamed} ${p.unnamed === 1 ? 'hidden board is' : 'hidden boards are'} counted in the totals and not listed. Agents read the same numbers with ` : 'Agents read the same numbers with ', command: 'humanctl boards score' },
  };
  if (!r.called) view.noReads = 'No board you answered carries sealed predictions yet. When an agent seals its guesses before you vote, how they matched shows here.';
  else {
    view.trend = trendView(p.trend, hostName);
    view.every = {
      pct: pctOf(r.same, r.called), split: { same: r.same, near: r.near, called: r.called },
      legend: [
        { tone: 'same', label: 'Matched', pct: pctOf(r.same, r.called), count: num(r.same) },
        { tone: 'near', label: 'Close', pct: pctOf(r.near, r.called), count: num(r.near) },
        { tone: 'far', label: 'Further off', pct: pctOf(r.far, r.called), count: num(r.far) },
      ],
      note: `Each board seals a prediction for every card before you vote. Of ${num(r.called)} predictions you answered on ${r.boards} ${plural(r.boards, 'board')}: matched means it was the answer you gave, close means the answer next to yours, further off means two or more answers away. Picking blind matches about 1 time in 3, and 1 in 4 on a card with four answers.`,
    };
    // Rank by match rate and break ties in favor of fewer far misses.
    const closeness = (s: { same: number; far: number; called: number }): number => (s.same - s.far / 1000) / (s.called || 1);
    const areas = [...p.areas].sort((a, b) => closeness(b) - closeness(a));
    const n = Math.min(4, Math.floor(areas.length / 2));
    const area = (a: (typeof areas)[number]): ProfileRow => ({ id: `${a.boardId}/${a.section}`, boardId: a.boardId, title: a.title, sub: a.boardTitle, value: `${pctOf(a.same, a.called)}%`, split: { same: a.same, near: a.near, called: a.called } });
    if (n) {
      view.best = { cap: 'The share of predictions that matched your answer, by section of a board. The pale arc adds the share that was close.', rows: areas.slice(0, n).map(area) };
      view.worst = { rows: areas.slice(-n).reverse().map(area) };
    }
  }
  // Show each board’s score and whether it fell within the range predicted by earlier boards, when available.
  const at = new Map(p.trend.points.filter((x) => x.id).map((x) => [x.id!, x]));
  const expect = (id: string): string => {
    const x = at.get(id);
    const e = x?.expected;
    return x && e ? ` · ${x.inside ? 'inside' : x.exact > e.hi ? 'above' : 'below'} the ${Math.round(e.lo * 100)}% to ${Math.round(e.hi * 100)}% expected` : '';
  };
  const voted = p.boards.filter((b) => b.voted).sort((a, b) => String(b.lastVoteAt ?? '').localeCompare(String(a.lastVoteAt ?? '')));
  if (voted.length) {
    view.boards = {
      cap: 'The share of predictions that matched your answer on each board, newest first.',
      rows: voted.map((b) => ({
        id: b.boardId, boardId: b.boardId, title: b.title,
        sub: `${num(b.voted)} ${plural(b.voted, 'answer')} · ${num(b.notes)} ${plural(b.notes, 'note')}${b.called ? expect(b.boardId) : ' · no predictions'}`,
        value: b.called ? `${pctOf(b.same, b.called)}%` : null, split: { same: b.same, near: b.near, called: b.called },
      })),
    };
  }
  return view;
}
