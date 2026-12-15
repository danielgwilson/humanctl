// Track prediction accuracy and estimate the match rate on the next board. Each point comes from
// score.ts. GET /api/taste-profile returns the trend for the profile screen and `humanctl boards score`.
//
// `exact` is the fraction of predictions that matched the answer. `close` also counts adjacent answers.
// `chance` is the expected match rate for a random guess, one in three or one in four depending on the card.
//
// Order boards by first vote, the closest available time to when predictions were sealed.
// A board needs at least TREND_MIN answered predictions to count toward the trend.
//
// The direction compares the last few boards with the same number before
// them, each set pooled over its answers. It is called up or down only when
// the gap is wider than twice its standard error, with the boards as the
// unit, since answers on one board move together. The estimate for the next
// board is the recent rate, with a range from how far recent boards landed
// from each other (a t interval sized for 4 boards in 5). Every past board is
// then checked against the range the boards before it would have given, so
// the range's own record is on the page beside it.

export const TREND_MIN = 8;      // answered predictions before a board is a point
export const TREND_WINDOW = 5;   // boards in "the last five" and in the running line
export const TREND_NEED = 6;     // boards before a direction is called: three against three
export const TREND_SPREAD = 10;  // recent boards the range is measured on
const FORECAST_NEED = 4;
// Student t, 0.90 quantile (a two-sided 80% range), by degrees of freedom 1 to 9.
const T80 = [3.078, 1.886, 1.638, 1.533, 1.476, 1.44, 1.415, 1.397, 1.383];

export interface TrendInput {
  id?: string; title?: string;   // absent on a board the caller may not name (hidden)
  agent: string; host?: string;
  at: string;                    // time of the first vote on the board
  called: number; same: number; near: number; far: number;
  blind: number; blindClose: number; // summed over the answered predictions: a blind pick's odds of matching, and of landing close
  kinds: { kind: string; label: string; called: number; same: number; near: number; far: number }[];
}
export interface Range { mid: number; lo: number; hi: number }
export interface TrendPoint {
  id?: string; title?: string; agent: string; host?: string; at: string;
  called: number; same: number; near: number; far: number;
  exact: number; close: number; chance: number;
  // The running rate: this board and up to four before it, pooled.
  line: number; lineClose: number;
  // The range the boards before this one would have given it, and whether it landed inside.
  expected?: Range; inside?: boolean;
}
export interface TrendWindow { boards: number; called: number; exact: number; close: number; chance: number; from: string; to: string }
export type Direction = 'up' | 'down' | 'flat' | 'unknown';
export interface TrendGroup {
  key: string; label: string; boards: number; called: number; exact: number; close: number;
  // Its own last few boards against the same number before, when it has TREND_NEED of them.
  recent?: number; before?: number; window?: number; direction: Direction;
}
export interface TasteTrend {
  boards: number;          // boards in the trend
  skipped: number;         // boards with answered predictions, but fewer than `min`
  min: number; need: number;
  points: TrendPoint[];
  window?: number;         // boards on each side of the comparison
  recent?: TrendWindow; before?: TrendWindow;
  direction: Direction;
  change?: number;         // recent minus before, matched
  margin?: number;         // the gap a direction needs
  // Set when the two sides give a different number of answers per card: the change counted above a blind pick.
  aboveChance?: { recent: number; before: number };
  headline: string;        // one plain sentence with the numbers, the same on the page and in the CLI
  detail: string;          // what the gap means, in a sentence or two
  // Compare the first and most recent windows once there are enough boards for three windows.
  long?: { first: TrendWindow; last: TrendWindow; direction: Direction; text: string };
  next?: Range & { close: Range; spreadBoards: number; text: string; basis: string };
  backtest?: { boards: number; inside: number; text: string };
  kinds: TrendGroup[];
  agents: TrendGroup[];
  machines: TrendGroup[];
}

interface S { called: number; same: number; near: number }
const rate = (n: number, of: number): number => (of ? n / of : 0);
const pool = (list: S[]): S => list.reduce((a, b) => ({ called: a.called + b.called, same: a.same + b.same, near: a.near + b.near }), { called: 0, same: 0, near: 0 });
const pct = (r: number): string => `${Math.round(r * 100)}%`;
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n: number): string => WORDS[n] ?? String(n);

// The pooled rate of a set of boards and its squared standard error, boards as clusters (a ratio estimate).
function pooled(list: S[], hit: (s: S) => number): { p: number; var: number } {
  const called = list.reduce((n, s) => n + s.called, 0);
  const p = rate(list.reduce((n, s) => n + hit(s), 0), called);
  if (list.length < 2 || !called) return { p, var: 0 };
  const ss = list.reduce((n, s) => n + (hit(s) - p * s.called) ** 2, 0);
  return { p, var: (list.length / (list.length - 1)) * ss / (called * called) };
}

// One set of boards against an earlier one. A gap under three points is never called. `shift` is taken
// off the change: the difference in a blind pick's odds between the two sets.
export function versus(later: S[], earlier: S[], shift = 0): { recent: number; before: number; change: number; margin: number; direction: Direction } {
  const a = pooled(later, (s) => s.same); const b = pooled(earlier, (s) => s.same);
  const margin = Math.max(0.03, 2 * Math.sqrt(a.var + b.var));
  const change = a.p - b.p - shift;
  return { recent: a.p, before: b.p, change, margin, direction: change > margin ? 'up' : change < -margin ? 'down' : 'flat' };
}
// The last few boards of a sequence against the same number before them.
export function compare(seq: S[]): (ReturnType<typeof versus> & { window: number }) | null {
  if (seq.length < TREND_NEED) return null;
  const w = Math.min(TREND_WINDOW, Math.floor(seq.length / 2));
  return { window: w, ...versus(seq.slice(-w), seq.slice(-2 * w, -w)) };
}

// What the next board is likely to score, from the boards given: the pooled rate of the last few, and
// a range from the spread of the last ten.
export function forecast(seq: S[], hit: (s: S) => number = (s) => s.same): Range | null {
  if (seq.length < FORECAST_NEED) return null;
  const mid = pooled(seq.slice(-TREND_WINDOW), hit).p;
  const last = seq.slice(-TREND_SPREAD).map((s) => rate(hit(s), s.called));
  const mean = last.reduce((n, r) => n + r, 0) / last.length;
  const sd = Math.sqrt(last.reduce((n, r) => n + (r - mean) ** 2, 0) / (last.length - 1));
  const half = (T80[last.length - 2] ?? T80[T80.length - 1]!) * sd * Math.sqrt(1 + 1 / last.length);
  return { mid, lo: Math.max(0, mid - half), hi: Math.min(1, mid + half) };
}

function group(key: string, label: string, seq: S[]): TrendGroup {
  const all = pool(seq); const c = compare(seq);
  return { key, label, boards: seq.length, called: all.called, exact: rate(all.same, all.called), close: rate(all.same + all.near, all.called), recent: c?.recent, before: c?.before, window: c?.window, direction: c ? c.direction : 'unknown' };
}
function groupsBy(points: TrendInput[], keyOf: (p: TrendInput) => string): TrendGroup[] {
  const by = new Map<string, TrendInput[]>();
  for (const p of points) { const k = keyOf(p); if (!k) continue; const l = by.get(k); if (l) l.push(p); else by.set(k, [p]); }
  return [...by.entries()].map(([k, l]) => group(k, k, l)).sort((a, b) => b.called - a.called);
}

export function trendOf(input: TrendInput[]): TasteTrend {
  const sorted = input.filter((p) => p.called > 0).sort((a, b) => a.at.localeCompare(b.at));
  const inp = sorted.filter((p) => p.called >= TREND_MIN);
  const points: TrendPoint[] = inp.map((p, i) => {
    const run = pool(inp.slice(Math.max(0, i + 1 - TREND_WINDOW), i + 1));
    const expected = forecast(inp.slice(0, i)) || undefined;
    const exact = rate(p.same, p.called);
    return {
      id: p.id, title: p.title, agent: p.agent, host: p.host, at: p.at, called: p.called, same: p.same, near: p.near, far: p.far,
      exact, close: rate(p.same + p.near, p.called), chance: rate(p.blind, p.called),
      line: rate(run.same, run.called), lineClose: rate(run.same + run.near, run.called),
      expected, inside: expected ? exact >= expected.lo && exact <= expected.hi : undefined,
    };
  });
  const n = points.length;
  const out: TasteTrend = { boards: n, skipped: sorted.length - n, min: TREND_MIN, need: TREND_NEED, points, direction: 'unknown', headline: '', detail: '', kinds: [], agents: [], machines: [] };

  const all = pool(inp);
  const side = (list: TrendInput[]): TrendWindow => {
    const s = pool(list);
    return { boards: list.length, called: s.called, exact: rate(s.same, s.called), close: rate(s.same + s.near, s.called), chance: rate(list.reduce((x, p) => x + p.blind, 0), s.called), from: list[0]?.at ?? '', to: list[list.length - 1]?.at ?? '' };
  };
  const probe = compare(inp);
  if (!probe) {
    out.headline = !n ? 'No board has enough answered predictions for a trend yet.' : `Predictions matched ${pct(rate(all.same, all.called))} of your answers on ${n === 1 ? 'one board' : word(n) + ' boards'} so far.`;
    out.detail = !n ? `A board counts once ${TREND_MIN} of its predictions have your answer.` : `That is too few boards to call a trend: it takes ${word(TREND_NEED)}, three recent ones set against three earlier ones.`;
  } else {
    const w = probe.window;
    const recent = side(inp.slice(-w)); const before = side(inp.slice(-2 * w, -w));
    // A board with four answers per card is harder to match blind than one with three. When the two
    // sides differ in that, the direction is read above a blind pick, and the headline says so.
    const shifted = Math.abs(recent.chance - before.chance) >= 0.02;
    const c = shifted ? versus(inp.slice(-w), inp.slice(-2 * w, -w), recent.chance - before.chance) : probe;
    out.window = w; out.recent = recent; out.before = before; out.direction = c.direction; out.change = recent.exact - before.exact; out.margin = c.margin;
    const boards = `${word(w)} boards`;
    const first = `Predictions matched ${pct(recent.exact)} of your answers on your last ${boards}, `;
    if (shifted) {
      const a = { recent: recent.exact - recent.chance, before: before.exact - before.chance };
      out.aboveChance = a;
      const pts = (r: number): string => `${Math.round(r * 100)} points`;
      const more = recent.chance < before.chance;
      out.headline = `${first}against ${pct(before.exact)} on the ${word(w)} before.`;
      out.detail = `The newer boards give ${more ? 'more' : 'fewer'} answers per card, so picking blind matches ${pct(recent.chance)} there against ${pct(before.chance)}. Counted above a blind pick that is ${pts(a.recent)} against ${pts(a.before)}: ${c.direction === 'up' ? 'better' : c.direction === 'down' ? 'worse' : 'no clear change'}.`;
    } else if (c.direction === 'flat') {
      out.headline = `${first}and ${pct(before.exact)} on the ${word(w)} before.`;
      out.detail = `That gap is inside the usual spread from one board to the next, so there is no clear direction yet.`;
    } else {
      out.headline = `${first}${c.direction} from ${pct(before.exact)} on the ${word(w)} before.`;
      out.detail = `The gap is wider than the usual spread from one board to the next.`;
    }
  }

  if (out.recent && out.window && n >= 3 * out.window) {
    const w = out.window; const first = side(inp.slice(0, w));
    const v = versus(inp.slice(-w), inp.slice(0, w), out.recent.chance - first.chance);
    out.long = { first, last: out.recent, direction: v.direction, text: `Since the start: ${pct(first.exact)} on your first ${word(w)} boards, ${pct(out.recent.exact)} on your last ${word(w)}. ${v.direction === 'up' ? 'That rise is wider than the usual spread from one board to the next.' : v.direction === 'down' ? 'That drop is wider than the usual spread from one board to the next.' : 'That gap is inside the usual spread from one board to the next.'}` };
  }

  const next = forecast(inp); const nextClose = forecast(inp, (s) => s.same + s.near);
  if (next && nextClose) {
    const spread = Math.min(n, TREND_SPREAD);
    const basis = `The range is where 4 boards in 5 should land, going by how far your last ${word(spread)} boards landed from each other.`;
    out.next = { ...next, close: nextClose, spreadBoards: spread, basis, text: `On the next board, expect about ${pct(next.mid)} of predictions to match your answer, likely between ${pct(next.lo)} and ${pct(next.hi)}. ${basis}` };
    const tested = points.filter((p) => p.expected);
    if (tested.length) {
      const inside = tested.filter((p) => p.inside).length;
      out.backtest = { boards: tested.length, inside, text: `Checked against your history: ${inside} of the ${tested.length} ${tested.length === 1 ? 'board' : 'boards'} it could be tried on landed inside the range the boards before ${tested.length === 1 ? 'it' : 'them'} would have given.` };
    }
  }

  // By kind of card: each kind's own run of boards, a board counting once it has five answered predictions of that kind.
  const kinds = new Map<string, { label: string; seq: S[] }>();
  for (const p of sorted) for (const k of p.kinds) {
    if (!k.called) continue;
    let to = kinds.get(k.kind);
    if (!to) { to = { label: k.label, seq: [] }; kinds.set(k.kind, to); }
    to.seq.push(k);
  }
  out.kinds = [...kinds.entries()].map(([key, v]) => {
    const g = group(key, v.label, v.seq.filter((s) => s.called >= 5));
    const whole = pool(v.seq);
    return { ...g, called: whole.called, exact: rate(whole.same, whole.called), close: rate(whole.same + whole.near, whole.called) };
  }).sort((a, b) => b.called - a.called);
  out.agents = groupsBy(inp, (p) => p.agent);
  out.machines = groupsBy(inp, (p) => p.host || '');
  return out;
}

// The trend as lines of text, for `humanctl boards score`.
export function trendLines(t: TasteTrend): string[] {
  const lines = [`${t.headline} ${t.detail}`];
  if (t.long) lines.push(t.long.text);
  if (t.next) lines.push(t.next.text);
  if (t.backtest) lines.push(t.backtest.text);
  if (t.next) lines.push(`Matched or close (the same answer or the one next to it): about ${pct(t.next.close.mid)}, likely between ${pct(t.next.close.lo)} and ${pct(t.next.close.hi)}.`);
  const row = (g: TrendGroup): string => `  ${g.label.slice(0, 28).padEnd(28)} ${pct(g.exact).padStart(4)} matched ${pct(g.close).padStart(4)} matched or close  ${String(g.called).padStart(5)} answers on ${g.boards} boards${g.recent !== undefined && g.before !== undefined ? `  last ${g.window}: ${pct(g.recent)}, the ${g.window} before: ${pct(g.before)} (${g.direction === 'flat' ? 'no clear change' : g.direction})` : ''}`;
  if (t.kinds.length > 1) { lines.push('by kind of card'); for (const g of t.kinds) lines.push(row(g)); }
  if (t.agents.length > 1) { lines.push('by agent that predicted'); for (const g of t.agents) lines.push(row(g)); }
  else if (t.agents[0]) lines.push(`every board in the trend was predicted by ${t.agents[0].label}`);
  if (t.machines.length > 1) { lines.push('by the machine the agent ran on'); for (const g of t.machines) lines.push(row(g)); }
  if (t.points.length) {
    lines.push('board by board, oldest first (matched, matched or close, the running rate over five boards, and the range expected beforehand)');
    for (const p of t.points) lines.push(`  ${p.at.slice(0, 10)} ${(p.id || '(hidden)').slice(0, 26).padEnd(26)} ${pct(p.exact).padStart(4)} ${pct(p.close).padStart(4)}  running ${pct(p.line).padStart(4)}  ${p.expected ? `expected ${pct(p.expected.lo)} to ${pct(p.expected.hi)}${p.inside ? '' : ', outside'}` : ''}`);
  }
  if (t.skipped) lines.push(`${t.skipped} more ${t.skipped === 1 ? 'board has' : 'boards have'} answered predictions but fewer than ${t.min}, and ${t.skipped === 1 ? 'is' : 'are'} left out`);
  return lines;
}
