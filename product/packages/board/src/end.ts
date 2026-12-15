// The end of a round shows three totals, an answer grid in card order with a color key, and cards to revisit.
// Revealing the predictions adds the match rate and a ring for each section.

import type { BoardTone } from '@humanctl/ui/lib/board-types';

import { answersFor } from './faces.ts';
import { judgeVotes } from './spec.ts';
import type { BoardCardView, BoardView } from './views.ts';

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export interface Call { v: string; why?: string }
export interface EndSquare { id: string; n: number | null; tone: BoardTone | null; title: string; mark?: 'near' | 'far'; tip: EndTip }
/** A square’s tooltip shows the card number, family, title and answer or “No answer”.
 *  After reveal, it also shows how close the prediction came. */
export interface EndTip { head: string; title: string; you: { label: string; tone: BoardTone | null } | null; call?: { text: string; word?: string } }
export interface EndKey { tone: BoardTone | null; word: string; mark?: 'near' | 'far' }
export interface EndRing { label: string; matched: number; of: number; hue: number }
export interface EndPassRow { id: string; n: number | null; title: string; answer?: { label: string; tone: BoardTone } }

export interface EndData {
  total: number;
  done: number;
  notes: number;
  minutes: number;
  squares: EndSquare[];
  key: EndKey[];
  /** The agent whose predictions these are: meta.agent, shortened, "Claude" by default. */
  agent: string;
  /** Null when the round's cards carry no prediction for this voter. */
  calls: null | { revealed: boolean; rated: number; same: number; near: number; rings: EndRing[] };
  pass: EndPassRow[];
}

/** The agent's name on the page: "Claude" or "Codex" for their harness names (lib/hub-taste-host.ts:378). */
export function agentName(spec: Record<string, unknown>): string {
  const a = String(obj(spec.meta).agent ?? '').trim();
  if (!a) return 'Claude';
  return /^claude\b/i.test(a) ? 'Claude' : /^codex\b/i.test(a) ? 'Codex' : a.slice(0, 24);
}

/** Each card's family name, else its section's title, as today's tip heads it (lib/hub-end-host.ts endCards). */
function familyNames(spec: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  for (const section of list(spec.sections)) for (const fam of list(section.families)) for (const it of list(fam.items)) {
    if (typeof it.id === 'string') out.set(it.id, str(fam.name) ?? str(section.title) ?? '');
  }
  return out;
}

/** Each card's item in the board JSON, with its section. */
function items(spec: Record<string, unknown>): Map<string, { it: J; section: J }> {
  const out = new Map<string, { it: J; section: J }>();
  for (const section of list(spec.sections)) for (const fam of list(section.families)) for (const it of list(fam.items)) if (typeof it.id === 'string') out.set(it.id, { it, section });
  return out;
}

/** The prediction this voter sees on a card (engine callFor :1262): their own when the board predicts them by
 *  name, else the shared one, and none when meta.callsFor leaves them out. */
export function callsFor(spec: Record<string, unknown>, voter: string | null): Map<string, Call> {
  const all = items(spec);
  const own = new Set<string>();
  let shared = false;
  for (const { it } of all.values()) {
    for (const [slug, c] of Object.entries(obj(it.calls))) if (str(obj(c).v)) own.add(slug);
    if (str(obj(it.call).v)) shared = true;
  }
  const mine = Boolean(voter && own.has(voter));
  const callsFor0 = obj(spec.meta).callsFor;
  const allowed = mine || (shared && (!Array.isArray(callsFor0) || !callsFor0.length || (voter !== null && callsFor0.includes(voter))));
  const out = new Map<string, Call>();
  if (!allowed) return out;
  for (const [id, { it }] of all) {
    const c = mine ? obj(obj(it.calls)[voter!]) : obj(it.call);
    const v = str(c.v);
    if (v) out.set(id, { v, ...(str(c.why) ? { why: str(c.why)! } : {}) });
  }
  return out;
}

/** A predictor this voter has on the board, and its prediction per card. */
export interface Predictor { name: string; calls: Map<string, Call> }

/** The predictors this voter has, the board's own agent first (engine PREDS :1174, :1291). The server's `predictions`
 *  hold every set: the board JSON's `call` is sealed under meta.agent at each put, and agents seal others through the
 *  API. A read with none (an older server) falls back to the board JSON alone. */
export function predictorsOf(board: Pick<BoardView, 'spec' | 'voterId' | 'predictions'>): Predictor[] {
  const agent = agentName(board.spec);
  // A callsBy id is sealed as the predictor; meta.predictors names it (engine PREDS :1174-1177). Any other name goes
  // through today's host rule, so "Claude Code" reads "Claude" (lib/hub-taste-host.ts:378). Sets that read the same
  // are one agent; a later set's call on a card wins.
  // An entry with no name shows its id as written (engine :1175 `p.name || id`), so "claude-2" stays its own agent.
  const named = new Map<string, string>();
  for (const p of list(obj(board.spec.meta).predictors)) {
    const id = typeof p.id === 'string' ? p.id : '';
    const raw = String((typeof p.name === 'string' && p.name.trim()) || id).trim();
    const nm = raw.length > 24 ? `${raw.slice(0, 23)}…` : raw;
    if (id && nm && !named.has(id)) named.set(id, nm);
  }
  const nameOf = (predictor: string): string => named.get(predictor) ?? agentName({ meta: { agent: predictor } });
  const sets = new Map<string, Map<string, Call>>();
  for (const p of board.predictions ?? []) {
    const name = nameOf(p.predictor);
    const calls = sets.get(name) ?? new Map<string, Call>();
    for (const [k, c] of Object.entries(p.calls)) calls.set(k, { v: c.v, ...(c.why ? { why: c.why } : {}) });
    if (calls.size) sets.set(name, calls);
  }
  if (!sets.size) {
    const own = callsFor(board.spec, board.voterId);
    return own.size ? [{ name: agent, calls: own }] : [];
  }
  const api = [...sets].map(([name, calls]) => ({ name, calls }));
  const mine = api.findIndex((p) => p.name === agent);
  return mine > 0 ? [api[mine]!, ...api.filter((_, i) => i !== mine)] : api;
}

/** How far apart two answers are on a card's set, in steps: 0 the same, 1 a near miss (engine stepsApart :1214). */
export function stepsApart(spec: Record<string, unknown>, judge: string, a: string, b: string): number {
  const set = judgeVotes(spec, judge);
  const step = (v: string): number => { const k = set.findIndex((x) => x[0] === v); return k < 0 ? 1 : k; };
  return Math.abs(step(a) - step(b));
}

/** The details drawer compares each agent’s prediction with the vote and includes its explanation.
 *  The caller controls when to reveal predictions on answered cards. */
export function drawerCalls(board: Pick<BoardView, 'spec' | 'voterId' | 'predictions'>, card: Pick<BoardCardView, 'id' | 'judge'>, v: string | undefined): Array<{ text: string; why?: string }> {
  if (!v) return [];
  const spec = board.spec;
  const answers = answersFor(spec, card);
  const four = judgeVotes(spec, card.judge).length === 4;
  return predictorsOf(board).flatMap((p) => {
    const call = p.calls.get(card.id);
    if (!call) return [];
    const d = stepsApart(spec, card.judge, v, call.v);
    const apart = d === 0 ? 'same as you' : d === 1 && four ? 'one step from you' : 'you differ';
    return [{ text: `${p.name}’s prediction: ${answers.labelOf(call.v)} · ${apart}`, ...(call.why ? { why: call.why } : {}) }];
  });
}

/** Minutes spent voting: the gaps between this round's votes, leaving out any pause over five minutes (dMinutes :3493). */
function minutesOf(times: number[]): number {
  const ts = [...times].sort((a, b) => a - b);
  let ms = 0;
  for (let k = 1; k < ts.length; k += 1) { const g = ts[k]! - ts[k - 1]!; if (g < 300000) ms += g; }
  return ts.length ? Math.max(1, Math.round(ms / 60000)) : 0;
}

const CATS: Array<{ tone: BoardTone; word: string }> = [{ tone: 'love', word: 'Strongest' }, { tone: 'yes', word: 'Yes' }, { tone: 'mixed', word: 'Mixed' }, { tone: 'no', word: 'No' }];

/** `predictor`: which of predictorsOf(board) the marks, count and rings are for (engine setPredictor :1299). */
export function endOf(board: BoardView, cards: BoardCardView[], votes: Map<string, string>, notes: Map<string, string>, revealed: boolean, predictor = 0): EndData {
  const spec = board.spec;
  const all = items(spec);
  const preds = predictorsOf(board);
  const pick = preds[predictor] ?? preds[0];
  const calls = pick?.calls ?? new Map<string, Call>();
  const callsHere = cards.some((c) => calls.has(c.id));
  const showMarks = callsHere && revealed;
  const toneOf = (c: BoardCardView, v: string): BoardTone | null => answersFor(spec, c).toneOf(v) ?? null;
  const agent = pick?.name ?? agentName(spec);
  const famOf = familyNames(spec);
  let near = 0;
  let far = 0;
  const squares: EndSquare[] = cards.map((c) => {
    const v = votes.get(c.id) ?? '';
    const call = calls.get(c.id);
    const a = answersFor(spec, c);
    const it = all.get(c.id)?.it ?? {};
    const pair = obj(it.a).label && obj(it.b).label ? [str(obj(it.a).label), str(obj(it.b).label)].filter(Boolean).join(' or ') : '';
    const tip: EndTip = {
      head: `#${c.n ?? ''}${famOf.get(c.id) ? ` · ${famOf.get(c.id)}` : ''}`,
      title: str(it.title) ?? str(it.statement) ?? str(it.idea) ?? pair,
      you: v ? { label: a.labelOf(v), tone: toneOf(c, v) } : null,
    };
    const sq: EndSquare = { id: c.id, n: c.n, tone: v ? toneOf(c, v) : null, title: `#${c.n ?? ''} · ${v ? a.labelOf(v) : 'No answer'}`, tip };
    if (showMarks && v && call && call.v !== v) {
      const d = stepsApart(spec, c.judge, v, call.v);
      if (d >= 2) { sq.mark = 'far'; far += 1; } else { sq.mark = 'near'; near += 1; }
      // The engine names the prediction in a missed square's title (:3586); the tip says how far off it was.
      sq.title += ` · ${agent}: ${a.labelOf(call.v)}`;
      tip.call = { text: `${agent}: ${a.labelOf(call.v)}`, word: d >= 2 ? 'further off' : 'one answer away' };
    } else if (showMarks && v && call) tip.call = { text: 'Predicted the same' };
    return sq;
  });
  // One word per color when every card's set uses that word there; the plain word otherwise (dEndWords :3529).
  const words = CATS.map(() => new Set<string>());
  const picks = new Set<string>();
  for (const c of cards) {
    for (const a of answersFor(spec, c).answers) {
      if (a.tone === 'pick') { picks.add(a.letter ? '' : a.label); continue; }
      const k = CATS.findIndex((x) => x.tone === (a.tone === 'star' ? 'love' : a.tone));
      if (k >= 0) words[k]!.add(a.label);
    }
  }
  const key: EndKey[] = [];
  CATS.forEach((x, k) => { const ws = [...words[k]!]; if (ws.length) key.push({ tone: x.tone, word: ws.length === 1 ? ws[0]! : x.word }); });
  if (picks.size) {
    const pw = [...picks];
    key.push({ tone: 'pick', word: pw.length === 2 && !picks.has('') ? pw.join(' or ') : pw.length === 1 && pw[0] ? pw[0] : picks.has('') && pw.length === 1 ? 'A or B' : 'A choice' });
  }
  const done = cards.filter((c) => votes.get(c.id)).length;
  if (done < cards.length) key.push({ tone: null, word: 'No answer' });
  if (showMarks && near) key.push({ tone: null, word: `${agent} one answer away`, mark: 'near' });
  if (showMarks && far) key.push({ tone: null, word: `${agent} further off`, mark: 'far' });

  let callsOut: EndData['calls'] = null;
  if (callsHere) {
    const rated = cards.filter((c) => calls.has(c.id) && votes.get(c.id));
    const same = rated.filter((c) => votes.get(c.id) === calls.get(c.id)!.v).length;
    const nearN = rated.filter((c) => stepsApart(spec, c.judge, votes.get(c.id)!, calls.get(c.id)!.v) <= 1).length;
    // One ring per section, named by its short label, or its title when two sections share a label.
    const sections = list(spec.sections);
    const labelCount = new Map<string, number>();
    for (const sec of sections) { const k0 = str(sec.kicker) ?? str(sec.title) ?? str(sec.id) ?? ''; labelCount.set(k0, (labelCount.get(k0) ?? 0) + 1); }
    const rings: EndRing[] = [];
    for (const sec of sections) {
      const its = rated.filter((c) => all.get(c.id)?.section === sec);
      if (!its.length) continue;
      const k0 = str(sec.kicker) ?? str(sec.title) ?? str(sec.id) ?? '';
      rings.push({ label: (labelCount.get(k0) ?? 0) > 1 ? (str(sec.title) ?? k0) : k0, matched: its.filter((c) => votes.get(c.id) === calls.get(c.id)!.v).length, of: its.length, hue: rings.length });
    }
    callsOut = { revealed, rated: rated.length, same, near: nearN, rings };
  }
  // The cards worth one more look: no answer, or a middle answer with no note (dPassList :3503).
  const pass: EndPassRow[] = cards.filter((c) => {
    const v = votes.get(c.id);
    return !v || (toneOf(c, v) === 'mixed' && !notes.get(c.id));
  }).map((c) => {
    const v = votes.get(c.id);
    const tone = v ? toneOf(c, v) : null;
    const it = all.get(c.id)?.it ?? {};
    const title = (str(it.kind) ?? (str(it.file) ? 'image' : 'statement')) === 'statement' ? (str(it.statement) ?? str(it.title) ?? '') : (str(it.title) ?? '');
    return { id: c.id, n: c.n, title, ...(v && tone ? { answer: { label: answersFor(spec, c).labelOf(v), tone } } : {}) };
  });
  return {
    total: cards.length,
    done,
    notes: cards.filter((c) => notes.get(c.id)).length,
    minutes: minutesOf(cards.filter((c) => votes.get(c.id) && c.votedAt).map((c) => Date.parse(c.votedAt!)).filter(Number.isFinite)),
    squares,
    key,
    agent,
    calls: callsOut,
    pass,
  };
}

// ---- Results (board.template.html:3753-3844 dRenderResults, dRsAnswers, dRsCalls) ---------------------------------

export interface ResultsAnswer { label: string; tone: BoardTone }
export interface ResultsData {
  heading: string;
  rows: Array<{ id: string; n: number | null; title: string; pins: number; answer: ResultsAnswer | null }>;
  /** Null when the round has no prediction for this voter. */
  calls: null
    | { sealed: true; text: string }
    | { sealed: false; figures: Array<{ value: string; words: string }>; empty?: string; rows: ResultsCallRow[] };
  agent: string;
  /** Two or more agents predicted: Results lists every agent's prediction on each card (engine dRsCalls :3798). */
  many: boolean;
}

/** A single prediction sits beside the voter’s answer in `agentAnswer`. Multiple predictions use one row per agent in `agents`. */
export interface ResultsCallRow {
  id: string; n: number | null; title: string; you: ResultsAnswer; same: boolean; why?: string;
  agentAnswer?: ResultsAnswer;
  agents?: Array<{ name: string; answer: ResultsAnswer; same: boolean; why?: string }>;
}

export function resultsOf(board: BoardView, cards: BoardCardView[], votes: Map<string, string>, pins: Map<string, unknown[]>, revealed: boolean, predictor = 0): ResultsData {
  const spec = board.spec;
  const all = items(spec);
  const preds = predictorsOf(board);
  const pick = preds[predictor] ?? preds[0];
  const calls = pick?.calls ?? new Map<string, Call>();
  const agent = pick?.name ?? agentName(spec);
  const titleOf = (id: string): string => {
    const it = all.get(id)?.it ?? {};
    return (str(it.kind) ?? (str(it.file) ? 'image' : 'statement')) === 'statement' ? (str(it.statement) ?? str(it.title) ?? '') : (str(it.title) ?? '');
  };
  const answerOf = (c: BoardCardView, v: string): ResultsAnswer | null => {
    const a = answersFor(spec, c);
    const tone = a.toneOf(v);
    return tone ? { label: a.labelOf(v), tone } : null;
  };
  const done = cards.filter((c) => votes.get(c.id)).length;
  const heading = `${board.sittings > 1 ? `Round ${board.sitting} · ` : ''}${done} of ${cards.length} answered`;
  const rows = cards.map((c) => {
    const v = votes.get(c.id);
    return { id: c.id, n: c.n, title: titleOf(c.id), pins: (pins.get(c.id) ?? []).length, answer: v ? answerOf(c, v) : null };
  });
  let out: ResultsData['calls'] = null;
  const called = cards.filter((c) => calls.has(c.id));
  const many = preds.length > 1;
  if (many) {
    // Every agent at once, whichever one the end screen shows (engine dRsCalls :3800-3842).
    const withCall = cards.filter((c) => preds.some((p) => p.calls.has(c.id)));
    const rated = withCall.filter((c) => votes.get(c.id));
    const by = preds.map((p) => {
      const k = cards.filter((c) => p.calls.has(c.id));
      const r = k.filter((c) => votes.get(c.id));
      return { name: p.name, cards: k.length, rated: r.length, same: r.filter((c) => votes.get(c.id) === p.calls.get(c.id)!.v).length };
    }).filter((x) => x.cards);
    const and = (n: string[]): string => (n.length > 2 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n.join(' and '));
    if (!revealed) {
      out = { sealed: true, text: `${and(by.map((x) => `${x.name} (${x.cards} ${x.cards === 1 ? 'card' : 'cards'})`))} each predicted the answers before anyone voted. Showing them reveals the predictions only on cards you answered: ${rated.length} so far.` };
    } else {
      out = {
        sealed: false,
        figures: by.map((x) => ({ value: x.rated ? `${Math.round((x.same / x.rated) * 100)}%` : '–', words: `same answer as ${x.name}${x.rated ? `, ${x.same} of ${x.rated}` : ''}` })),
        ...(rated.length ? {} : { empty: 'Answer a card and the predictions on it show here.' }),
        rows: rated.flatMap((c) => {
          const v = votes.get(c.id)!;
          const you = answerOf(c, v);
          if (!you) return [];
          const agents = preds.flatMap((p) => {
            const call = p.calls.get(c.id);
            const answer = call ? answerOf(c, call.v) : null;
            return call && answer ? [{ name: p.name, answer, same: call.v === v, ...(call.why ? { why: call.why } : {}) }] : [];
          });
          return agents.length ? [{ id: c.id, n: c.n, title: titleOf(c.id), you, same: false, agents }] : [];
        }),
      };
    }
    return { heading, rows, calls: out, agent, many };
  }
  if (called.length) {
    const rated = called.filter((c) => votes.get(c.id));
    if (!revealed) {
      out = { sealed: true, text: `${agent} predicted the answer on ${called.length} ${called.length === 1 ? 'card' : 'cards'} before anyone voted. Showing them reveals the predictions only on cards you answered: ${rated.length} so far.` };
    } else {
      const n = rated.length;
      const same = rated.filter((c) => votes.get(c.id) === calls.get(c.id)!.v).length;
      const near = rated.filter((c) => stepsApart(spec, c.judge, votes.get(c.id)!, calls.get(c.id)!.v) <= 1).length;
      const pct = (k: number): string => (n ? `${Math.round((k / n) * 100)}%` : '–');
      out = {
        sealed: false,
        figures: [{ value: pct(same), words: `same as ${agent}` }, { value: pct(near), words: 'same or one answer away' }, { value: String(n), words: n === 1 ? 'answered card with a prediction' : 'answered cards with a prediction' }],
        ...(n ? {} : { empty: `Answer a card and ${agent}’s prediction on it shows here.` }),
        rows: rated.flatMap((c) => {
          const v = votes.get(c.id)!;
          const call = calls.get(c.id)!;
          const you = answerOf(c, v);
          const them = answerOf(c, call.v);
          if (!you || !them) return [];
          return [{ id: c.id, n: c.n, title: titleOf(c.id), you, agentAnswer: them, same: v === call.v, ...(call.why ? { why: call.why } : {}) }];
        }),
      };
    }
  }
  return { heading, rows, calls: out, agent, many };
}

/** The slip after an answer with the prediction after each answer on (engine dSlip :3677-3694): the predicted answer,
 *  and "Same as you", "One answer away" (only on a four-answer card) or "Missed". */
export function slipWords(spec: Record<string, unknown>, judge: string, v: string, call: Call): { label: string; tone: BoardTone | undefined; word: string; why?: string } {
  const a = answersFor(spec, { judge });
  const d = stepsApart(spec, judge, v, call.v);
  return { label: a.labelOf(call.v), tone: a.toneOf(call.v), word: d === 0 ? 'Same as you' : d === 1 && a.answers.length === 4 ? 'One answer away' : 'Missed', ...(call.why ? { why: call.why } : {}) };
}
