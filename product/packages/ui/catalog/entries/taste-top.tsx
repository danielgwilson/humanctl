import { useState, type ReactElement } from 'react';
import { TasteTop, type TasteDayCell, type TasteStreak } from '../../src/blocks/taste-top';
import type { CatalogEntry } from '../types';

// Fixtures: a fixed Wednesday, Dec 2 2026, and a record of answers by day. The page builds the same shapes with
// packages/board/src/days.ts (dayGrid, streakOf, streakWords, dayCaption).
const TODAY = '2026-12-02';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number): string => String(n).padStart(2, '0');
const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const back = (n: number): string => { const d = new Date(2026, 11, 2, 12); d.setDate(d.getDate() - n); return ymd(d); };

/** Cards answered n days ago: a steady record with gaps, the last `run` days all voted. */
export function record(run: number, today: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  const pattern = [14, 0, 32, 6, 0, 0, 51, 9, 22, 0, 3, 70, 12, 0, 18];
  for (let n = 0; n < 200; n++) {
    const c = n === 0 ? (today ? 11 : 0) : n <= run ? 4 + ((n * 7) % 30) : n === run + 1 ? 0 : pattern[n % pattern.length]!;
    if (c) out[back(n)] = c;
  }
  return out;
}

function grid(days: Record<string, number>, cols: number): { cols: number; months: string[]; cells: TasteDayCell[] } {
  const counts = Object.values(days).filter(Boolean).sort((a, b) => a - b);
  const q = (f: number): number => (counts.length ? counts[Math.min(counts.length - 1, Math.floor(f * counts.length))]! : 0);
  const cut = [q(0.25), q(0.5), q(0.75)];
  const level = (c: number): 0 | 1 | 2 | 3 | 4 => (!c ? 0 : c <= cut[0]! ? 1 : c <= cut[1]! ? 2 : c <= cut[2]! ? 3 : 4);
  const end = new Date(2026, 11, 2, 12);
  const first = new Date(end);
  first.setDate(first.getDate() - end.getDay() - (cols - 1) * 7);
  const months: string[] = [];
  const cells: TasteDayCell[] = [];
  let lastM = -1;
  let lastAt = -9;
  for (let w = 0; w < cols; w++) {
    for (let d = 0; d < 7; d++) {
      const dt = new Date(first);
      dt.setDate(first.getDate() + w * 7 + d);
      const k = ymd(dt);
      if (d === 0) {
        const m = dt.getMonth();
        const show = m !== lastM && w - lastAt >= 3 && w <= cols - 2;
        months.push(show ? MONTHS[m]! : '');
        if (show) lastAt = w;
        if (m !== lastM && (show || lastM === -1)) lastM = m;
      }
      cells.push(k > TODAY ? null : { key: k, level: level(days[k] ?? 0), today: k === TODAY });
    }
  }
  return { cols, months, cells };
}

const arcs = (cur: number, voted: boolean): boolean[] => Array.from({ length: 7 }, (_, i) => (voted ? 6 - i < cur : 6 - i >= 1 && 6 - i <= cur));
export const STREAKS: Record<string, TasteStreak> = {
  voted: { count: 12, arcs: arcs(12, true), title: '12 days in a row', sub: 'Voted today', tone: 'voted', best: 21 },
  keep: { count: 3, arcs: arcs(3, false), title: '3 days in a row', sub: 'Vote today to keep it', tone: 'warn', best: 21 },
  lost: { count: 0, arcs: arcs(0, false), title: 'No streak right now', sub: 'Your 9 day run ended Nov 27. Answer a card to start again.', tone: 'plain', best: 21 },
  none: { count: 0, arcs: arcs(0, false), title: 'No streak yet', sub: 'Answer a card today to start one', tone: 'plain', best: 0 },
};

/** The block as the Taste screen holds it: it fits the columns to its width and keeps the picked day. */
export function Demo({ streak, days, closing = null, picked: first = null, compact = false }: { streak: TasteStreak; days: Record<string, number>; closing?: { from: number; first: boolean } | null; picked?: string | null; compact?: boolean }): ReactElement {
  const [cols, setCols] = useState(20);
  const [picked, setPicked] = useState<string | null>(first);
  const g = grid(days, cols);
  const total = Object.values(days).reduce((a, b) => a + b, 0);
  const n = Object.keys(days).length;
  const caption = picked
    ? (days[picked] ? { head: `Mon, Nov 30 · ${days[picked]} cards · 2 notes`, line: 'App icon directions', more: ' and 2 more' } : { head: 'Mon, Nov 30', line: 'No cards' })
    : n ? { head: `${total.toLocaleString('en-US')} cards on ${n} days`, line: 'Since May 16' } : { head: 'No voting days yet', line: 'A day fills in when you answer a card.' };
  return <TasteTop streak={streak} days={g} caption={caption} picked={picked} onPick={setPicked} onWidth={(w) => setCols(Math.max(8, Math.min(53, Math.floor((w - 34 + 3) / 16))))} closing={closing} compact={compact} />;
}

const entry: CatalogEntry = {
  item: 'taste-top',
  summary: 'Above the Taste list, in one grouped box: the streak as a ring of the last seven days with a flame, the title and what to do, and the best run; then the voting days, one square per day in week columns shaded in four steps, with a caption for the day a finger or the pointer picks.',
  props: [
    { name: 'streak', type: 'TasteStreak', description: 'count, arcs (seven, oldest first), title, sub, tone (voted, warn, plain), best.' },
    { name: 'days', type: '{ cols, months, cells }', description: 'Week columns: a month name per column and the cells down each column; a null cell is a day still to come.' },
    { name: 'caption', type: '{ head, line, more? }', description: 'The line under the grid: the picked day, else the whole record.' },
    { name: 'picked', type: 'string | null', description: 'The picked day, YYYY-MM-DD.' },
    { name: 'onPick', type: '(day: string | null) => void', description: 'A day was picked, or the pick cleared.' },
    { name: 'onWidth', type: '(width: number) => void', description: 'The box\'s inner width, to fit the week columns (8 to 53).' },
    { name: 'compact', type: 'boolean', description: 'On a board\'s end screen: no side margin, and from a tablet up the ring and its words without the days.' },
    { name: 'closing', type: '{ from: number; first: boolean } | null', description: 'Today\'s arc closes and the number rolls up from `from`: once a day.' },
  ],
  usage: '<TasteTop streak={streak} days={dayGrid(days, today, cols)} caption={dayCaption(days, picked, titleOf)} picked={picked} onPick={setPicked} onWidth={(w) => setCols(dayColumns(w))} />',
  states: [
    { id: 'voted', title: 'Voted today, 12 days in a row', frame: 'column', render: () => <Demo streak={STREAKS.voted!} days={record(12, true)} /> },
    { id: 'keep', title: 'A run still open: vote today to keep it', frame: 'column', render: () => <Demo streak={STREAKS.keep!} days={record(3, false)} /> },
    { id: 'lost', title: 'A lost run: the ring empties, the flame turns gray', frame: 'column', render: () => <Demo streak={STREAKS.lost!} days={record(0, false)} /> },
    { id: 'empty', title: 'No votes yet', frame: 'column', render: () => <Demo streak={STREAKS.none!} days={{}} /> },
    { id: 'picked', title: 'A day picked: the caption says that day', frame: 'column', render: () => <Demo streak={STREAKS.voted!} days={record(12, true)} picked="2026-11-30" /> },
    { id: 'closing', title: 'Today\'s first vote: the arc closes, the number rolls up', frame: 'column', render: () => <Demo streak={STREAKS.voted!} days={record(12, true)} closing={{ from: 11, first: true }} /> },
    { id: 'reduced-motion', title: 'Reduced motion: no closing', frame: 'column', render: () => <Demo streak={STREAKS.voted!} days={record(12, true)} closing={{ from: 11, first: true }} />, reducedMotion: true },
    { id: 'compact', title: 'On a board\'s end screen', frame: 'column', render: () => <Demo compact streak={STREAKS.voted!} days={record(12, true)} /> },
  ],
  reference: ['phone-956-light/taste.png', 'laptop-797-light/taste.png'],
};
export default entry;
