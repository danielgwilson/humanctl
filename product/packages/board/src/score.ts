// GET /api/taste-profile shares these figures with the page and agents. Track voter activity
// (answers, notes and time spent) separately from prediction accuracy. Compare the prediction
// sealed before each vote with the answer, counting exact matches, one step off and further off.
// Use the same judge as votableCards so scoring matches the stored answer. A card without a kind
// or picture defaults to a statement and uses Agree.

import { trendOf, type TasteTrend, type TrendInput } from './trend.ts';
import { judgeVotes, votableCards, type SpecLike } from './spec.ts';

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '');

// Kinds of question, so boards with different judges can be read together.
const KIND: Record<string, string> = { look: 'look', idea: 'idea', agree: 'claim', right: 'claim', avoid: 'claim', fork: 'choice', keep: 'keep', include: 'keep' };
export const KIND_LABEL: Record<string, string> = { look: 'Looks', idea: 'Ideas', claim: 'Claims', choice: 'A or B', keep: 'Keep or cut', decision: 'Decisions' };

export interface Split { called: number; same: number; near: number; far: number }
const zero = (): Split => ({ called: 0, same: 0, near: 0, far: 0 });
function add(to: Split, step: number | null): void {
  if (step === null) return;
  to.called += 1;
  if (step === 0) to.same += 1; else if (step === 1) to.near += 1; else to.far += 1;
}
function sum(to: Split, from: Split): void { to.called += from.called; to.same += from.same; to.near += from.near; to.far += from.far; }

// An answer saved under a three-answer build, read on a card that now has four: where it sits now.
const OLD_ANSWER: Record<string, string> = { maybe: 'mixed', no: 'dislike' };

/** `keys` is the card's answers in order, first to last, and `mid` the place of its middle answer. */
export interface ScoreCard { id: string; n: number | null; title: string; section: number; judge: string; kind: string; keys: string[]; mid: number; call?: string; calls?: Record<string, string> }
export interface BoardCards { sections: { id: string; title: string }[]; cards: ScoreCard[]; callsFor: string[] | null; answers: number }

/** The votable cards of a board JSON with their sealed predictions, in board order. */
export function boardCards(spec: SpecLike): BoardCards {
  const meta = obj(spec.meta);
  const callsFor = Array.isArray(meta.callsFor) && meta.callsFor.length ? meta.callsFor.filter((s): s is string => typeof s === 'string') : null;
  const sections: BoardCards['sections'] = [];
  const at = new Map<string, { section: number; it: J }>();
  for (const s of list(spec.sections)) {
    sections.push({ id: str(s.id, 120) || String(sections.length), title: str(s.kicker, 80) || str(s.title, 80) || str(s.id, 80) });
    for (const f of list(s.families)) for (const it of list(f.items)) if (typeof it.id === 'string' && !at.has(it.id)) at.set(it.id, { section: sections.length - 1, it });
  }
  const cards: ScoreCard[] = [];
  for (const c of votableCards(spec)) {
    const where = at.get(c.id);
    if (!where) continue;
    const { it } = where;
    const votes = judgeVotes(spec, c.judge);
    const keys = votes.map((v) => v[0]);
    const mid = votes.findIndex((v) => v[2] === 'mid');
    const own = obj(obj(spec.judges)[c.judge]);
    const kind = KIND[c.judge] ?? (Array.isArray(own.votes) && votes.some((v) => v[2] === 'pick') ? 'choice' : 'decision');
    const call = str(obj(it.call).v, 64) || undefined;
    const calls: Record<string, string> = {};
    for (const [voter, x] of Object.entries(obj(it.calls))) { const v = str(obj(x).v, 64); if (v) calls[voter] = v; }
    cards.push({
      id: c.id, n: c.n, title: str(it.title, 140) || str(it.statement, 140) || str(it.idea, 140) || c.id, section: where.section,
      judge: c.judge, kind, keys, mid: mid >= 0 ? mid : Math.floor((keys.length - 1) / 2),
      ...(call ? { call } : {}), ...(Object.keys(calls).length ? { calls } : {}),
    });
  }
  return { sections, cards, callsFor, answers: meta.answers === 4 ? 4 : 3 };
}

/** The board JSON and the owner’s votes and notes with timestamps. `voter` is the slug used for voter-specific predictions. */
export interface ScoreInput {
  id: string; title: string; agent: string | null;
  origin: { agent?: unknown; harness?: unknown; host?: unknown } | null;
  spec: SpecLike;
  voter: string | null;
  votes: Map<string, { v: string; t: string }>;
  notes: Map<string, string>;
}

// Time spent: the gaps between one answer and the next, leaving out any gap over five minutes.
function minutesOf(times: string[]): number {
  const ms = times.map((t) => Date.parse(t)).sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < ms.length; i++) { const gap = ms[i]! - ms[i - 1]!; if (gap <= 300e3) total += gap; }
  return Math.round(total / 60e3);
}
const weekStart = (t: string): string => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

export interface ScoreRow extends Split { id: string; title: string; cards: number; voted: number; notes: number }
/** One card returned by GET /api/boards/{id}/score?cards=1. */
export interface ScoreListCard { id: string; n?: number; title: string; section: string; judge: string; answers: string[]; vote?: string; prediction?: string; step: number | null; note: boolean; t?: string }
export interface KindRow extends Split { kind: string; label: string; voted: number }
export interface BoardScore {
  id: string; title: string; agent: string | null; voter: string | null;
  cards: number; sealed: number;
  you: { voted: number; notes: number; noted: number; middle: number; minutes: number; days: number; firstVoteAt?: string; lastVoteAt?: string };
  predictions: Split;
  /** What picking blind would have matched on the answered predictions: 1 in 3 on a card with three answers, 1 in 4 with four. */
  chance: number;
  sections: ScoreRow[];
  kinds: KindRow[];
  /** For three-answer cards, rows give the predicted position and columns give the actual position, from first to last. */
  matrix: number[][];
  /** The same for four-answer cards, when the board has any answered. */
  matrix4?: number[][];
  answers: number;
  /** Include cards on request with ?cards=1. Show predictions only for answered cards. */
  list?: ScoreListCard[];
}
interface Buckets { hours: Map<number, [number, number]>; weeks: Map<string, Split & { voted: number; notes: number }> }
export interface Scored { score: BoardScore; buckets: Buckets; blind: number; blindClose: number }

export function scoreBoard(input: ScoreInput, board: BoardCards = boardCards(input.spec), withList = false): Scored {
  const ids = new Set(board.cards.map((c) => c.id));
  const votes = new Map([...input.votes].filter(([id, x]) => ids.has(id) && x.v));
  const notes = new Map([...input.notes].filter(([id]) => ids.has(id)));
  // A voter with predictions of their own gets only those; everyone else the shared one, when it is meant for them.
  const who = input.voter ?? '';
  const ownCalls = board.cards.some((c) => c.calls?.[who]);
  const shared = !board.callsFor || board.callsFor.includes(who);
  const callOf = (c: ScoreCard): string | undefined => (ownCalls ? c.calls?.[who] : shared ? c.call : undefined);
  const sections: ScoreRow[] = board.sections.map((s) => ({ id: s.id, title: s.title, cards: 0, voted: 0, notes: 0, ...zero() }));
  const kinds = new Map<string, KindRow>();
  const total = zero();
  const matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const matrix4 = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const cardList: ScoreListCard[] = [];
  const buckets: Buckets = { hours: new Map(), weeks: new Map() };
  const hour = (t: string): [number, number] => { const h = Math.floor(Date.parse(t) / 3600e3); let b = buckets.hours.get(h); if (!b) { b = [0, 0]; buckets.hours.set(h, b); } return b; };
  const week = (t: string): Split & { voted: number; notes: number } => { const k = weekStart(t); let b = buckets.weeks.get(k); if (!b) { b = { voted: 0, notes: 0, ...zero() }; buckets.weeks.set(k, b); } return b; };
  const times: string[] = [];
  let sealed = 0; let noted = 0; let middle = 0; let blind = 0; let blindClose = 0;
  for (const c of board.cards) {
    const sec = sections[c.section];
    const call = callOf(c);
    const vote = votes.get(c.id);
    const note = notes.get(c.id);
    if (sec) sec.cards += 1;
    if (call) sealed += 1;
    if (note) { if (sec) sec.notes += 1; hour(note)[1] += 1; week(note).notes += 1; }
    const listed = (step: number | null): void => {
      if (withList) cardList.push({ id: c.id, ...(c.n !== null ? { n: c.n } : {}), title: c.title, section: sec ? sec.title : '', judge: c.judge, answers: c.keys, ...(vote ? { vote: vote.v, t: vote.t } : {}), ...(vote && call ? { prediction: call } : {}), step, note: !!note });
    };
    if (!vote) { listed(null); continue; }
    times.push(vote.t);
    // An answer the card no longer has reads as its middle one, as read_votes.py reads it.
    const place = (v: string): number => { const i = c.keys.indexOf(v); const old = OLD_ANSWER[v]; return i < 0 && old ? c.keys.indexOf(old) : i; };
    const pos = (v: string): number => { const i = place(v); return i < 0 ? c.mid : i; };
    if (pos(vote.v) === c.mid && c.keys.length > 2) middle += 1;
    if (note) noted += 1;
    if (sec) sec.voted += 1;
    let k = kinds.get(c.kind);
    if (!k) { k = { kind: c.kind, label: KIND_LABEL[c.kind] ?? c.kind, voted: 0, ...zero() }; kinds.set(c.kind, k); }
    k.voted += 1;
    hour(vote.t)[0] += 1;
    const w = week(vote.t); w.voted += 1;
    if (call) {
      // The same answer, or an old name for it; an answer the card does not know is never "the same".
      const step = call === vote.v || (place(call) >= 0 && place(call) === place(vote.v)) ? 0 : Math.max(1, Math.abs(pos(call) - pos(vote.v)));
      add(total, step); if (sec) add(sec, step); add(k, step); add(w, step);
      // A blind pick among n answers matches 1 time in n, and lands on the answer or beside it (3n - 2) times in n squared.
      const n = c.keys.length; blind += 1 / n; blindClose += (3 * n - 2) / (n * n);
      if (c.keys.length === 3) matrix[pos(call)]![pos(vote.v)]! += 1;
      else if (c.keys.length === 4) matrix4[pos(call)]![pos(vote.v)]! += 1;
      listed(step);
    } else listed(null);
  }
  times.sort();
  const score: BoardScore = {
    id: input.id, title: input.title, agent: input.agent, voter: input.voter, cards: board.cards.length, sealed,
    you: {
      voted: times.length, notes: notes.size, noted, middle, minutes: minutesOf(times), days: new Set(times.map((t) => t.slice(0, 10))).size,
      ...(times[0] ? { firstVoteAt: times[0] } : {}), ...(times.length ? { lastVoteAt: times[times.length - 1]! } : {}),
    },
    predictions: total,
    chance: total.called ? blind / total.called : 0,
    sections: sections.filter((s) => s.cards),
    kinds: [...kinds.values()].sort((a, b) => b.voted - a.voted),
    matrix,
    ...(matrix4.some((r) => r.some(Boolean)) ? { matrix4 } : {}),
    answers: board.answers,
    ...(withList ? { list: cardList } : {}),
  };
  return { score, buckets, blind, blindClose };
}

export interface AreaRow extends Split { boardId: string; boardTitle: string; section: string; title: string }
export interface BoardRow extends Split { boardId: string; title: string; agent: string | null; cards: number; voted: number; notes: number; minutes: number; lastVoteAt?: string }
export interface WeekRow extends Split { start: string; voted: number; notes: number }
export interface TasteProfile {
  you: { boards: number; boardsVoted: number; voted: number; notes: number; noted: number; middle: number; minutes: number; firstVoteAt?: string; lastVoteAt?: string };
  predictions: Split & { sealed: number; boards: number };
  kinds: KindRow[];
  /** Sections with at least AREA_MIN answered predictions, on boards the caller may see by name. */
  areas: AreaRow[];
  boards: BoardRow[];
  weeks: WeekRow[];
  /** Hourly activity, oldest first. Each entry contains hours since the Unix epoch, card and note counts, and counts
   *  by board. The browser groups hours into days using its local time zone. */
  hours: Array<[number, number, number, Record<string, number>]>;
  /** Boards counted above but not named here (hidden ones). */
  unnamed: number;
  /** Whether the predictions are getting better, board by board, and what to expect next (trend.ts). */
  trend: TasteTrend;
}
export const AREA_MIN = 8;

// The agent whose predictions a board carries: the one that put the board.
const HARNESS_NAME: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', openclaw: 'OpenClaw' };
export function predictorOf(b: Pick<ScoreInput, 'agent' | 'origin'>): string {
  const h = typeof b.origin?.harness === 'string' ? b.origin.harness : '';
  const agent = typeof b.origin?.agent === 'string' ? b.origin.agent : '';
  return b.agent || agent || (h && h !== 'unknown' ? HARNESS_NAME[h] ?? h : '') || 'Unknown agent';
}

/** Across every board given, scored (scoreBoard) and marked named or not. An unnamed board (a hidden one) adds to
 *  every count and is left out of every list that would name it: boards, areas and the per-hour board names. */
export function tasteProfile(boards: Array<{ input: ScoreInput; scored: Scored; named: boolean }>): TasteProfile {
  const you: TasteProfile['you'] = { boards: 0, boardsVoted: 0, voted: 0, notes: 0, noted: 0, middle: 0, minutes: 0 };
  const predictions: TasteProfile['predictions'] = { sealed: 0, boards: 0, ...zero() };
  const kinds = new Map<string, KindRow>();
  const weeks = new Map<string, WeekRow>();
  const hours = new Map<number, [number, number, number, Record<string, number>]>();
  const areas: AreaRow[] = []; const rows: BoardRow[] = []; const points: TrendInput[] = [];
  let left = 0;
  for (const { input, scored: r, named } of boards) {
    const s = r.score;
    you.boards += 1;
    if (!s.you.voted && !s.you.notes) { if (named) rows.push({ boardId: s.id, title: s.title, agent: s.agent, cards: s.cards, voted: 0, notes: 0, minutes: 0, ...zero() }); else left += 1; continue; }
    you.boardsVoted += 1; you.voted += s.you.voted; you.notes += s.you.notes; you.noted += s.you.noted; you.middle += s.you.middle; you.minutes += s.you.minutes;
    if (s.you.firstVoteAt && (!you.firstVoteAt || s.you.firstVoteAt < you.firstVoteAt)) you.firstVoteAt = s.you.firstVoteAt;
    if (s.you.lastVoteAt && (!you.lastVoteAt || s.you.lastVoteAt > you.lastVoteAt)) you.lastVoteAt = s.you.lastVoteAt;
    sum(predictions, s.predictions); predictions.sealed += s.sealed; if (s.predictions.called) predictions.boards += 1;
    for (const k of s.kinds) {
      let to = kinds.get(k.kind);
      if (!to) { to = { kind: k.kind, label: k.label, voted: 0, ...zero() }; kinds.set(k.kind, to); }
      to.voted += k.voted; sum(to, k);
    }
    for (const [start, w] of r.buckets.weeks) {
      let to = weeks.get(start);
      if (!to) { to = { start, voted: 0, notes: 0, ...zero() }; weeks.set(start, to); }
      to.voted += w.voted; to.notes += w.notes; sum(to, w);
    }
    // One point per board with answered predictions, in the trend whether or not the board is named.
    const host = typeof input.origin?.host === 'string' ? input.origin.host : undefined;
    if (s.predictions.called && s.you.firstVoteAt) points.push({
      ...(named ? { id: s.id, title: s.title } : {}), agent: predictorOf(input), ...(host ? { host } : {}), at: s.you.firstVoteAt,
      called: s.predictions.called, same: s.predictions.same, near: s.predictions.near, far: s.predictions.far, blind: r.blind, blindClose: r.blindClose,
      kinds: s.kinds.map((k) => ({ kind: k.kind, label: k.label, called: k.called, same: k.same, near: k.near, far: k.far })),
    });
    for (const [h, [cards, notes]] of r.buckets.hours) {
      let to = hours.get(h);
      if (!to) { to = [h, 0, 0, {}]; hours.set(h, to); }
      to[1] += cards; to[2] += notes;
      if (named && cards) to[3][s.id] = (to[3][s.id] ?? 0) + cards;
    }
    if (!named) { left += 1; continue; }
    rows.push({ boardId: s.id, title: s.title, agent: s.agent, cards: s.cards, voted: s.you.voted, notes: s.you.notes, minutes: s.you.minutes, ...(s.you.lastVoteAt ? { lastVoteAt: s.you.lastVoteAt } : {}), ...s.predictions });
    for (const sec of s.sections) if (sec.called >= AREA_MIN) areas.push({ boardId: s.id, boardTitle: s.title, section: sec.id, title: sec.title, called: sec.called, same: sec.same, near: sec.near, far: sec.far });
  }
  return {
    you, predictions,
    kinds: [...kinds.values()].sort((a, b) => b.voted - a.voted),
    areas, boards: rows,
    weeks: [...weeks.values()].sort((a, b) => a.start.localeCompare(b.start)),
    hours: [...hours.values()].sort((a, b) => a[0] - b[0]),
    unnamed: left,
    trend: trendOf(points),
  };
}
