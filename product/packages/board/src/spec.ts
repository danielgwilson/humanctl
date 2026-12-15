// Read judges, answer sets and votable cards from board JSON. The page renders the same choices
// the server validates. Keep this file free of imports for Node’s type stripping and the browser bundle.

/** An answer's tone in the engine: the strongest of four, positive, middle, negative, avoid, or one side of a pair. */
export type Tone = 'top' | 'pos' | 'mid' | 'neg' | 'avoid' | 'pick';
/** An answer’s stored value, display label and tone. */
export type Vote = readonly [value: string, label: string, tone: Tone];

const THREE: Record<string, readonly Vote[]> = {
  look: [['love', 'Love', 'pos'], ['maybe', 'Maybe', 'mid'], ['no', 'No', 'neg']],
  idea: [['love', 'Love', 'pos'], ['maybe', 'Maybe', 'mid'], ['no', 'No', 'neg']],
  avoid: [['avoid', 'Yes, avoid it', 'avoid'], ['unsure', 'Unsure', 'mid'], ['fine', 'No, it’s fine', 'neg']],
  agree: [['agree', 'Agree', 'pos'], ['partly', 'Partly', 'mid'], ['disagree', 'Disagree', 'neg']],
  fork: [['a', 'A', 'pick'], ['both', 'Both or neither', 'mid'], ['b', 'B', 'pick']],
  right: [['right', 'Right', 'pos'], ['partly', 'Partly', 'mid'], ['wrong', 'Wrong', 'neg']],
  include: [['include', 'Show it', 'pos'], ['maybe', 'Maybe', 'mid'], ['skip', 'Leave it out', 'neg']],
  keep: [['keep', 'Keep', 'pos'], ['rework', 'Rework', 'mid'], ['cut', 'Cut', 'neg']],
};
// Store “Strongly agree” as `exactly`.
const FOUR: Record<string, readonly Vote[]> = {
  look: [['love', 'Love', 'top'], ['like', 'Like', 'pos'], ['mixed', 'Mixed', 'mid'], ['dislike', 'Dislike', 'neg']],
  idea: [['love', 'Love', 'top'], ['like', 'Like', 'pos'], ['mixed', 'Mixed', 'mid'], ['dislike', 'Dislike', 'neg']],
  agree: [['exactly', 'Strongly agree', 'top'], ['agree', 'Agree', 'pos'], ['partly', 'Partly', 'mid'], ['disagree', 'Disagree', 'neg']],
};
export const PROMPT: Record<string, string> = {
  look: 'Judge the look', idea: 'Judge the idea, not the image', avoid: 'Should we avoid this?', agree: 'Agree?', fork: 'A or B?',
  right: 'Is this right?', include: 'Show it?', keep: 'Keep, rework or cut?',
};
const TONES = new Set<string>(['top', 'pos', 'mid', 'neg', 'avoid', 'pick']);

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** The parts of a board JSON this file reads. */
export interface SpecLike { meta?: { answers?: number; sitting?: number } | J; judges?: unknown; sections?: unknown }

/** A four-answer board (meta.answers 4). */
export const fourBoard = (spec: SpecLike): boolean => obj(spec.meta).answers === 4;

/** A custom judge can offer three choices on any board or four on a four-answer board. */
function ownJudge(spec: SpecLike, judge: string): { votes: Vote[]; prompt?: string } | undefined {
  const own = obj(obj(spec.judges)[judge]);
  if (!Array.isArray(own.votes)) return undefined;
  const votes = own.votes.filter(Array.isArray).map((v: unknown[]): Vote => {
    const t = String(v[2]);
    return [String(v[0] ?? ''), String(v[1] ?? v[0] ?? ''), TONES.has(t) ? (t as Tone) : 'mid'];
  }).filter((v) => v[0]);
  if (votes.length !== 3 && !(fourBoard(spec) && votes.length === 4)) return undefined;
  return { votes, ...(str(own.prompt) ? { prompt: str(own.prompt)! } : {}) };
}

/** A judge the board knows: built in, or its own. */
export const knownJudge = (spec: SpecLike, judge: string): boolean => Boolean(ownJudge(spec, judge) || THREE[judge]);

/** The board header uses `meta.title` when present, then the manifest title. The Taste list always uses the manifest title. */
export function barTitle(board: { spec: SpecLike; title: string }): string {
  const t = obj(board.spec.meta).title;
  return typeof t === 'string' && t.trim() ? t.trim() : board.title;
}

/** Answers in descending order of strength. A custom judge takes precedence over a built-in set. Unknown judges use Look. */
export function judgeVotes(spec: SpecLike, judge: string): Vote[] {
  const own = ownJudge(spec, judge);
  if (own) return own.votes;
  const set = (name: string): Vote[] | undefined => (fourBoard(spec) && FOUR[name] ? [...FOUR[name]] : THREE[name] ? [...THREE[name]] : undefined);
  return set(judge) ?? set('look')!;
}

/** Use the custom prompt first, then the built-in prompt, then “Your call?” */
export const judgePrompt = (spec: SpecLike, judge: string): string => ownJudge(spec, judge)?.prompt ?? PROMPT[judge] ?? 'Your call?';

/** The stored answer words a judge takes on this board, strongest first. */
export const judgeAnswers = (spec: SpecLike, judge: string): string[] => judgeVotes(spec, judge).map((v) => v[0]);

export interface VotableCard { id: string; n: number | null; judge: string; title: string | null; sitting: number }

/** Resolve the round from the card, its family or its section, in that order, defaulting to 1.
 *  `meta.sitting` specifies which round opens when visiting the board. */
export function cardSitting(it: Record<string, unknown>, fam: Record<string, unknown>, sec: Record<string, unknown>): number {
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : 0);
  return n(it.sitting) || n(fam.sitting) || n(sec.sitting) || 1;
}

/** In board order, use a recognized card judge or the family judge. Ignore section judges. Statements,
 *  including cards without a kind or file, default to Agree. Other cards default to Look. */
export function votableCards(spec: SpecLike): VotableCard[] {
  const out: VotableCard[] = [];
  for (const sec of list(spec.sections)) for (const fam of list(sec.families)) for (const it of list(fam.items)) {
    if (typeof it.id !== 'string' || it.kind === 'placeholder') continue;
    const kind = str(it.kind) ?? (str(it.file) ? 'image' : 'statement');
    const own = str(it.judge);
    out.push({
      id: it.id, n: typeof it.n === 'number' ? it.n : null, judge: own && knownJudge(spec, own) ? own : (str(fam.judge) ?? (kind === 'statement' ? 'agree' : 'look')),
      title: str(it.title) ?? str(it.statement) ?? null, sitting: cardSitting(it, fam, sec),
    });
  }
  return out;
}

// Detect visible changes after a board update.

/** Represent each card’s visible content as a string and collect the section IDs. Exclude sealed predictions
 *  and card numbers. Sort keys recursively so different key orders yield the same result. */
export interface CardsMark { cards: Map<string, string>; sections: Set<string> }

const stable = (v: unknown): unknown => (Array.isArray(v) ? v.map(stable)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as J).sort().map((k) => [k, stable((v as J)[k])])) : v);

export function cardsMark(spec: SpecLike): CardsMark {
  const out: CardsMark = { cards: new Map(), sections: new Set() };
  list(spec.sections).forEach((s, i) => {
    out.sections.add(typeof s.id === 'string' ? s.id : String(i));
    for (const f of list(s.families)) for (const it of list(f.items)) {
      if (typeof it.id !== 'string' || it.kind === 'placeholder') continue;
      const seen = Object.keys(it).filter((k) => k !== 'call' && k !== 'calls' && k !== 'n').sort().map((k) => [k, stable(it[k])]);
      out.cards.set(it.id, JSON.stringify(seen));
    }
  });
  return out;
}

export interface CardsChange { added: number; changed: number; removed: number; sections: number }

/** Summarize the changes after a board update, or return null if nothing visible changed. */
export function cardsChange(prev: CardsMark, next: CardsMark): CardsChange | null {
  let added = 0;
  let changed = 0;
  let removed = 0;
  let sections = 0;
  for (const [id, body] of next.cards) {
    const was = prev.cards.get(id);
    if (was === undefined) added += 1;
    else if (was !== body) changed += 1;
  }
  for (const id of prev.cards.keys()) if (!next.cards.has(id)) removed += 1;
  for (const id of next.sections) if (!prev.sections.has(id)) sections += 1;
  return added || changed || removed || sections ? { added, changed, removed, sections } : null;
}

/** A board with cards is new until its first answer. It is updated if cards changed after the latest visit or vote. */
export function boardFresh(d: { cards: number; voted: number; lastVoteAt?: string | null; openedAt?: string | null; change?: { at: string } | null }): 'new' | 'updated' | null {
  if (d.cards && !d.voted) return 'new';
  const seen = [d.openedAt ?? '', d.lastVoteAt ?? ''].sort()[1] ?? '';
  return d.change && d.change.at > seen ? 'updated' : null;
}
