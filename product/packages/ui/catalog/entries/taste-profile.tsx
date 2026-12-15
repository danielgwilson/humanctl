import { TasteProfile, type ChartPoint, type ProfileView } from '../../src/blocks/taste-profile';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// Sample GET /api/taste-profile results formatted by packages/board/src/profile.ts.
const DAYS = ['Oct 14', 'Oct 18', 'Oct 22', 'Oct 27', 'Nov 1', 'Nov 5', 'Nov 9', 'Nov 13', 'Nov 17', 'Nov 20', 'Nov 24', 'Nov 28'];
const EXACT = [0.31, 0.38, 0.29, 0.42, 0.36, 0.33, 0.45, 0.39, 0.35, 0.41, 0.3, 0.37];
const points: ChartPoint[] = EXACT.map((e, i) => {
  const from = Math.max(0, i - 4);
  const run = EXACT.slice(from, i + 1);
  const line = run.reduce((a, b) => a + b, 0) / run.length;
  return {
    title: ['App icon directions', 'Recipe photo styles', 'Diagram styles', 'Studio homepage', 'Alert wording', 'First-run steps', 'Type pairings', 'Empty states', 'Pricing page', 'Onboarding copy', 'Color tokens', 'Booking flow'][i]!,
    at: DAYS[i]!, exact: e, close: Math.min(1, e + 0.42), line, lineClose: Math.min(1, line + 0.42), chance: i > 8 ? 0.25 : 1 / 3,
    ...(i >= 4 ? { expected: { lo: 0.22, hi: 0.5 } } : {}),
    caption: `${DAYS[i]} · ${Math.round(e * 100)}% matched of 60 · ${Math.round(Math.min(1, e + 0.42) * 100)}% matched or close${i >= 4 ? ' · inside the 22% to 50% expected' : ''}`,
  };
});

const tiles: ProfileView['tiles'] = [
  { tone: 'cards', label: 'Cards', value: 4039, text: '4,039', sub: 'answered on 58 boards' },
  { tone: 'notes', label: 'Notes', value: 2251, text: '2,251', sub: 'on 56% of answers' },
  { tone: 'time', label: 'Time', value: null, text: '23', unit: 'h', sub: 'voting, over 41 days' },
];
const foot = { text: '2 hidden boards are counted in the totals and not listed. Agents read the same numbers with ', command: 'humanctl boards score' };
const row = (id: string, title: string, sub: string, same: number, near: number, called: number, boardId = id) => ({ id, boardId, title, sub, value: called ? `${Math.round((same / called) * 100)}%` : null, split: { same, near, called } });

export const fullProfile: ProfileView = {
  tiles,
  trend: {
    glyph: 'flat', title: 'No clear change', sub: 'Your last 5 boards, the 5 before, the first 5',
    cells: [{ label: 'First 5 boards', value: '35%', now: false }, { label: 'The 5 before', value: '38%', now: false }, { label: 'Last 5 boards', value: '36%', now: true }],
    cellsLabel: 'Predictions matched 36% of your answers on your last five boards, and 38% on the five before.',
    lines: ['That gap is inside the usual spread from one board to the next, so there is no clear direction yet.', 'Since the start: 35% on your first five boards, 36% on your last five. That gap is inside the usual spread from one board to the next.'],
    chart: {
      points, next: { mid: 0.35, lo: 0.16, hi: 0.54 }, label: 'The share of predictions that matched, board by board, 12 boards.',
      idle: { head: '12 boards, oldest on the left', line: 'Touch or point at the chart to read one board.' },
      key: [
        { kind: 'exact', bold: 'Matched', text: ' · the prediction was the answer you gave' },
        { kind: 'close', bold: 'Matched or close', text: ' · your answer or the one next to it, like Like when you said Love' },
        { kind: 'blind', bold: 'Picking blind', text: ' · what a guess with no read of you would match' },
        { kind: 'line', bold: '', text: 'Each line is the running share over 5 boards. 3 boards with under 8 answered predictions are left out.' },
        { kind: 'next', bold: 'Next', text: ' · the range the next board should land in' },
      ],
    },
    next: {
      rows: [
        { value: '35%', text: 'of predictions should match your answer', sub: 'Likely between 16% and 54%', close: false },
        { value: '79%', text: 'should match or be close', sub: 'Likely between 66% and 92%', close: true },
      ],
      note: 'The range is where 4 boards in 5 should land, going by how far your last ten boards landed from each other. Checked against your history: 7 of the 8 boards it could be tried on landed inside the range the boards before them would have given.',
    },
    groups: [{
      title: 'By kind of card', cap: 'How often a prediction matched your answer, for each kind of card. The bar adds the share that was close.',
      rows: [
        { label: 'Looks', value: '39%', exact: 0.39, close: 0.83, sub: '1,481 answers on 31 boards', sub2: 'Last 5 boards 41% · the 5 before 37% · no clear change' },
        { label: 'Claims', value: '46%', exact: 0.46, close: 0.8, sub: '563 answers on 14 boards' },
        { label: 'A or B', value: '50%', exact: 0.5, close: 0.71, sub: '291 answers on 9 boards' },
      ],
    }],
  },
  every: {
    pct: 41, split: { same: 1464, near: 1624, called: 3600 },
    legend: [{ tone: 'same', label: 'Matched', pct: 41, count: '1,464' }, { tone: 'near', label: 'Close', pct: 45, count: '1,624' }, { tone: 'far', label: 'Further off', pct: 14, count: '512' }],
    note: 'Each board seals a prediction for every card before you vote. Of 3,600 predictions you answered on 49 boards: matched means it was the answer you gave, close means the answer next to yours, further off means two or more answers away. Picking blind matches about 1 time in 3, and 1 in 4 on a card with four answers.',
  },
  best: { cap: 'The share of predictions that matched your answer, by section of a board. The pale arc adds the share that was close.', rows: [row('a/1', 'Wordmarks', 'App icon directions', 14, 4, 20, 'a'), row('b/2', 'Overhead shots', 'Recipe photo styles', 11, 6, 19, 'b')] },
  worst: { rows: [row('c/3', 'Flow arrows', 'Diagram styles', 2, 8, 18, 'c'), row('d/4', 'Hero copy', 'Studio homepage', 3, 7, 16, 'd')] },
  boards: {
    cap: 'The share of predictions that matched your answer on each board, newest first.',
    rows: [
      row('e', 'Booking flow', '60 answers · 12 notes · inside the 22% to 50% expected', 22, 25, 60),
      row('f', 'Color tokens', '42 answers · 3 notes · below the 22% to 50% expected', 9, 20, 42),
      row('g', 'Gift ideas', '18 answers · 0 notes · no predictions', 0, 0, 0),
    ],
  },
  foot,
};

// The same chart with no next-board capsule: an estimate needs four boards.
const fullChart = { points, label: fullProfile.trend!.chart!.label, idle: fullProfile.trend!.chart!.idle, key: fullProfile.trend!.chart!.key };
const early: ProfileView = {
  tiles,
  trend: {
    glyph: 'unknown', title: 'Too early to say', sub: '3 of the 6 boards a trend needs', cells: [], cellsLabel: '',
    lines: ['Predictions matched 41% of your answers on three boards so far.', 'That is too few boards to call a trend: it takes six, three recent ones set against three earlier ones.'],
    chart: { ...fullChart, points: points.slice(0, 3), key: fullChart.key.filter((k) => k.kind !== 'next'), idle: { head: '3 boards, oldest on the left', line: 'Touch or point at the chart to read one board.' } },
    next: { rows: [], note: 'An estimate needs four boards with at least 8 answered predictions each. There are 3 so far.' },
    groups: [],
  },
  every: fullProfile.every!,
  foot: { text: 'Agents read the same numbers with ', command: 'humanctl boards score' },
};

const none: ProfileView = {
  tiles: [{ ...tiles[0]!, value: 120, text: '120', sub: 'answered on 3 boards' }, { ...tiles[1]!, value: 14, text: '14', sub: 'on 12% of answers' }, { ...tiles[2]!, text: '38', unit: 'min', sub: 'voting, over 2 days' }],
  noReads: 'No board you answered carries sealed predictions yet. When an agent seals its guesses before you vote, how they matched shows here.',
  boards: { cap: 'The share of predictions that matched your answer on each board, newest first.', rows: [row('g', 'Gift ideas', '18 answers · 0 notes · no predictions', 0, 0, 0)] },
  foot: { text: 'Agents read the same numbers with ', command: 'humanctl boards score' },
};

const entry: CatalogEntry = {
  item: 'taste-profile',
  summary: 'Open your profile from Taste to see voting activity, prediction trends, a forecast for the next board and breakdowns by category. A two-tone ring summarizes all answers. Section and board results show where predictions matched.',
  props: [
    { name: 'view', type: 'ProfileView', description: 'Words and numbers from packages/board profileView(profile, days).' },
    { name: 'onOpenBoard', type: '(boardId: string) => void', description: 'A section\'s or a board\'s row was tapped.' },
    { name: 'open', type: 'boolean', description: 'The screen is showing: the figures count up, the rings and lines draw.' },
  ],
  usage: '<TasteProfile view={profileView(profile, days)} open={open} onOpenBoard={(id) => go({ screen: \'board\', boardId: id })} />',
  states: [
    { id: 'full', title: 'Twelve boards: the trend, the chart, the next board, the splits', frame: 'column', render: () => <TasteProfile view={fullProfile} onOpenBoard={noop} open={false} /> },
    { id: 'early', title: 'Three boards: too early to say', frame: 'column', render: () => <TasteProfile view={early} onOpenBoard={noop} open={false} /> },
    { id: 'no-predictions', title: 'No sealed predictions answered yet', frame: 'column', render: () => <TasteProfile view={none} onOpenBoard={noop} open={false} /> },
    // Open, with Reduced Motion: the figures stand at their values. Open without it they count up on a timer the shot
    // cannot hold still, so that state is not shot.
    { id: 'reduced-motion', title: 'Open, with Reduced Motion', frame: 'column', render: () => <TasteProfile view={fullProfile} onOpenBoard={noop} open />, reducedMotion: true },
    { id: 'focus', title: 'Keyboard focus on a board row', frame: 'column', render: () => <TasteProfile view={none} onOpenBoard={noop} open={false} />, force: { selector: '[data-slot="taste-profile"] button', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
