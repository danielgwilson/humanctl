// Build the Taste streak and calendar from the hours returned by GET /api/taste-profile.
// The browser’s time zone determines which day an answer falls on. The caller supplies today’s date.

import type { TasteProfile } from './score.ts';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n: number): string => String(n).padStart(2, '0');
/** A local day as YYYY-MM-DD. */
export const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Noon of a local day, so a step of one day never lands on the day before across a clock change. */
export const dayOf = (k: string): Date => { const [y, m, d] = k.split('-').map(Number); return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12); };
export const stepDay = (k: string, by: number): string => { const d = dayOf(k); d.setDate(d.getDate() + by); return ymd(d); };

/** One local day: cards answered, notes typed, and cards by board. */
export interface Day { c: number; n: number; b: Record<string, number> }

/** Folds the server's hours into local days. */
export function daysOf(hours: TasteProfile['hours']): Record<string, Day> {
  const days: Record<string, Day> = {};
  for (const [h, cards, notes, boards] of hours) {
    const k = ymd(new Date(h * 3600e3));
    const o = days[k] ?? (days[k] = { c: 0, n: 0, b: {} });
    o.c += cards; o.n += notes;
    for (const [id, n] of Object.entries(boards)) o.b[id] = (o.b[id] ?? 0) + n;
  }
  return days;
}

export interface Streak { cur: number; voted: boolean; best: number; lastEnd: string; lastRun: number }

/** Count consecutive days with an answer. A streak through yesterday remains active until today ends. */
export function streakOf(days: Record<string, Day>, today: string): Streak {
  const has = (k: string): boolean => Boolean(days[k]?.c);
  const run = (end: string): number => { let n = 0; for (let k = end; has(k); k = stepDay(k, -1)) n += 1; return n; };
  const voted = has(today);
  const cur = voted ? run(today) : run(stepDay(today, -1));
  let best = 0;
  let lastEnd = '';
  for (const k of Object.keys(days).filter((x) => has(x) && x <= today).sort()) { best = Math.max(best, run(k)); lastEnd = k; }
  return { cur, voted, best, lastEnd, lastRun: lastEnd ? run(lastEnd) : 0 };
}

/** The ring shows seven days, oldest first. Only days in the active streak light up, so a broken streak leaves it empty. */
export const ringArcs = (st: Streak): boolean[] => Array.from({ length: 7 }, (_, i) => {
  const ago = 6 - i;
  return st.voted ? ago < st.cur : ago >= 1 && ago <= st.cur;
});

/** The streak title, caption and caption tone. */
export function streakWords(st: Streak, today: string): { title: string; sub: string; tone: 'voted' | 'warn' | 'plain' } {
  const title = st.cur ? `${st.cur} ${st.cur === 1 ? 'day in a row' : 'days in a row'}` : st.lastEnd ? 'No streak right now' : 'No streak yet';
  if (st.voted) return { title, sub: 'Voted today', tone: 'voted' };
  if (st.cur) return { title, sub: 'Vote today to keep it', tone: 'warn' };
  if (st.lastRun > 1) {
    const last = dayOf(st.lastEnd);
    const when = stepDay(today, -2) === st.lastEnd ? `on ${DAYS[last.getDay()]}` : `${MONTHS[last.getMonth()]} ${last.getDate()}`;
    return { title, sub: `Your ${st.lastRun} day run ended ${when}. Answer a card to start again.`, tone: 'plain' };
  }
  return { title, sub: 'Answer a card today to start one', tone: 'plain' };
}

/** Fit 8 to 53 week columns into the available width. Allow 34 px for weekday labels, 13 px per square and 3 px per gap. */
export const dayColumns = (width: number): number => Math.max(8, Math.min(53, Math.floor((width - 34 + 3) / 16)));

/** One square of the grid: its day, its shade (0 for none, 1 to 4), today's outline; null for a day still to come. */
export type DayCell = { key: string; level: 0 | 1 | 2 | 3 | 4; today: boolean } | null;
export interface DayGrid { cols: number; months: string[]; cells: DayCell[] }

/** Each week runs down a column starting on Sunday, with the latest week on the right. The four shades follow
 *  quartiles of daily vote counts on active days. Label each month above its first full week when space allows. */
export function dayGrid(days: Record<string, Day>, today: string, cols: number): DayGrid {
  const counts = Object.values(days).map((d) => d.c).filter(Boolean).sort((a, b) => a - b);
  const q = (f: number): number => (counts.length ? counts[Math.min(counts.length - 1, Math.floor(f * counts.length))]! : 0);
  const cut = [q(0.25), q(0.5), q(0.75)] as const;
  const level = (c: number): 0 | 1 | 2 | 3 | 4 => (!c ? 0 : c <= cut[0] ? 1 : c <= cut[1] ? 2 : c <= cut[2] ? 3 : 4);
  const end = dayOf(today);
  const first = new Date(end);
  first.setDate(first.getDate() - end.getDay() - (cols - 1) * 7);
  const months: string[] = [];
  const cells: DayCell[] = [];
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
      if (k > today) { cells.push(null); continue; }
      cells.push({ key: k, level: level(days[k]?.c ?? 0), today: k === today });
    }
  }
  return { cols, months, cells };
}

const num = (n: number): string => Number(n || 0).toLocaleString('en-US');

/** Summarize the selected day or the full voting history. `titleOf` names only boards visible in the list. */
export function dayCaption(days: Record<string, Day>, picked: string | null, titleOf: (id: string) => string | null): { head: string; line: string; more: string } {
  const o = picked ? days[picked] : undefined;
  if (picked) {
    const d = dayOf(picked);
    const head = `${(DAYS[d.getDay()] ?? '').slice(0, 3)}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
    if (!o?.c) return { head, line: o?.n ? `${num(o.n)} ${o.n === 1 ? 'note' : 'notes'}, no cards` : 'No cards', more: '' };
    const ids = Object.keys(o.b).sort((x, y) => (o.b[y] ?? 0) - (o.b[x] ?? 0));
    const names = ids.map(titleOf).filter((t): t is string => Boolean(t));
    const more = ids.length - 1;
    return {
      head: `${head} · ${num(o.c)} ${o.c === 1 ? 'card' : 'cards'}${o.n ? ` · ${num(o.n)} ${o.n === 1 ? 'note' : 'notes'}` : ''}`,
      line: names[0] ?? '', more: names[0] && more > 0 ? ` and ${more} more` : '',
    };
  }
  const all = Object.keys(days).filter((k) => days[k]?.c).sort();
  if (!all.length) return { head: 'No voting days yet', line: 'A day fills in when you answer a card.', more: '' };
  const total = all.reduce((n, k) => n + (days[k]?.c ?? 0), 0);
  const f = dayOf(all[0]!);
  return { head: `${num(total)} ${total === 1 ? 'card' : 'cards'} on ${all.length} ${all.length === 1 ? 'day' : 'days'}`, line: `Since ${MONTHS[f.getMonth()]} ${f.getDate()}`, more: '' };
}

/** The Taste profile row shows the forecast and trend, then falls back to the match rate or card and note counts.
 *  `bold` holds the figure to emphasize. A null result hides the row. */
export function profileLine(p: Pick<TasteProfile, 'you' | 'predictions' | 'trend'>): { before: string; bold: string; after: string } | null {
  const r = p.predictions;
  if (!r.called && !p.you.voted) return null;
  if (!r.called) {
    const { voted, notes } = p.you;
    return { before: `${num(voted)} ${voted === 1 ? 'card' : 'cards'} · ${num(notes)} ${notes === 1 ? 'note' : 'notes'}`, bold: '', after: '' };
  }
  const t = p.trend;
  if (t.next) {
    const dir = t.direction === 'unknown' ? '' : ` · ${t.direction === 'up' ? 'getting better' : t.direction === 'down' ? 'getting worse' : 'no clear change'}`;
    return { before: 'Next board: about ', bold: `${Math.round(t.next.mid * 100)}%`, after: ` of predictions should match${dir}` };
  }
  return { before: 'Predictions matched ', bold: `${Math.round((r.same / r.called) * 100)}%`, after: ` of ${num(r.called)} ${r.called === 1 ? 'answer' : 'answers'} · too few boards for a trend` };
}
