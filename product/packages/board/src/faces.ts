// Each card's face, from its item, family and section in the board JSON (board.template.html:1218-1232,
// :3105-3137, :3969), and each card's answers with their swipe directions and colors (:2830 DIRS, :2888-2909).

import type { BoardAnswer, BoardCardData, BoardCardDetails, BoardDir, BoardFact, BoardPairSide, BoardPraise, BoardSwatch, BoardTone } from '@humanctl/ui/lib/board-types';

import { colorTokens } from '@humanctl/ui/tokens/values';
import { fourBoard, judgePrompt, judgeVotes, type SpecLike, type Tone } from './spec.ts';
import type { BoardCardView, BoardView } from './views.ts';

type J = Record<string, unknown>;
const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** The swipe map (board.template.html:2830): three answers right, up, left; four up, right, down, left; a
 *  three-answer card on a four-answer board right, down, left. */
function dirsOf(n: number, four: boolean): BoardDir[] {
  if (n === 4) return ['up', 'right', 'down', 'left'];
  return four ? ['right', 'down', 'left'] : ['right', 'up', 'left'];
}

/** An answer's color and glyph (board.template.html:2893-2910 dColor, dGlyph): a pick is the accent; the strongest
 *  of four (up) is Love blue, a heart when it is Love and a star otherwise; then the answer's role, green, orange or
 *  red; an answer with no role (the avoid set's "Yes, avoid it") takes its side's: right green, left red, else orange. */
function toneOf(t: Tone, value: string, dir: BoardDir, n: number): BoardTone {
  if (t === 'pick') return 'pick';
  if (dir === 'up' && n === 4) return value === 'love' ? 'love' : 'star';
  if (t === 'pos') return 'yes';
  if (t === 'neg') return 'no';
  if (t === 'mid') return 'mixed';
  return dir === 'right' ? 'yes' : dir === 'left' ? 'no' : 'mixed';
}

/** A pick with a word of one or two letters shows its first letter; a longer word gets an arrow (dLetter :2905). */
const letterOf = (t: Tone, label: string): string | undefined => (t === 'pick' && label.trim().length <= 2 ? label.trim().charAt(0).toUpperCase() || undefined : undefined);

export interface CardAnswers {
  answers: BoardAnswer[];
  /** The directions in the set's order, strongest first: key 1 is the first (engine keyDir :2841). */
  byStrength: BoardDir[];
  valueOf: (d: BoardDir) => string | undefined; dirOf: (v: string) => BoardDir | undefined; labelOf: (v: string) => string; toneOf: (v: string) => BoardTone | undefined }

export function answersFor(spec: SpecLike, card: Pick<BoardCardView, 'judge'>): CardAnswers {
  const votes = judgeVotes(spec, card.judge);
  const dirs = dirsOf(votes.length, fourBoard(spec));
  const rows = votes.map(([value, label, tone], i) => ({ value, label, dir: dirs[i]!, tone: toneOf(tone, value, dirs[i]!, votes.length), letter: letterOf(tone, label) }));
  return {
    answers: rows.map((r) => ({ dir: r.dir, label: r.label, tone: r.tone, ...(r.letter ? { letter: r.letter } : {}) })),
    byStrength: rows.map((r) => r.dir),
    valueOf: (d) => rows.find((r) => r.dir === d)?.value,
    dirOf: (v) => rows.find((r) => r.value === v)?.dir,
    labelOf: (v) => rows.find((r) => r.value === v)?.label ?? v,
    toneOf: (v) => rows.find((r) => r.value === v)?.tone,
  };
}

/** Where a board's picture is served. */
export const boardFileUrl = (boardId: string, file: string): string => `/api/boards/${encodeURIComponent(boardId)}/files/${file.split('/').map(encodeURIComponent).join('/')}`;

/** One side of an A or B card (board.template.html:3122-3130). */
function sideOf(boardId: string, v: unknown, letter: 'A' | 'B', hidden = false): BoardPairSide {
  const o = v && typeof v === 'object' ? (v as J) : {};
  const file = str(o.file);
  const label = str(o.label);
  const sub = str(o.sub);
  return {
    ...(label ? { label } : {}),
    ...(sub ? { sub } : {}),
    // A side's picture is named by its alt, else its label, else its letter (engine img(side.alt || side.label || x[0]) :3124).
    ...(file ? { picture: { url: `${boardFileUrl(boardId, file)}${hidden ? '?hidden=1' : ''}`, alt: str(o.alt) ?? label ?? letter } } : {}),
  };
}

/** "figma.com ↗": a link's host, as the drawer shows it (board.template.html:3911 dHost). */
function hostOf(u: string): string {
  try { return `${new URL(u).host.replace(/^www\./, '')} ↗`; } catch { return 'Open ↗'; }
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** What the drawer says about a card beyond its face (board.template.html:3913-3969 dOpenSheet). */
function detailsOf(it: J): BoardCardDetails | undefined {
  const facts: BoardFact[] = [];
  const by = [str(it.credit), typeof it.year === 'number' ? String(it.year) : str(it.year)].filter(Boolean).join(' · ');
  if (by) facts.push({ label: 'By', value: by });
  if (strs(it.fonts).length) facts.push({ label: 'Type', value: strs(it.fonts).join(', ') });
  if (strs(it.tags).length) facts.push({ label: 'Tags', value: strs(it.tags).join(' · ') });
  if (str(it.capture)) facts.push({ label: 'Capture', value: str(it.capture)! });
  if (str(it.live)) facts.push({ label: 'View it live', value: hostOf(str(it.live)!), href: str(it.live)! });
  if (str(it.src)) facts.push({ label: 'Source', value: hostOf(str(it.src)!), href: str(it.src)! });
  const colors: BoardSwatch[] = list(it.palette).filter((c) => str(c.hex)).map((c) => {
    const hex = String(c.hex).toUpperCase();
    return { hex: String(c.hex), name: str(c.name) ?? hex, note: hex + (str(c.role) ? ` · ${String(c.role)}` : '') };
  });
  const praise: BoardPraise[] = list(it.praise).slice(0, 4).map((q) => {
    const text = str(q.text) ?? '';
    const who = [str(q.who), str(q.date)].filter(Boolean).join(', ');
    return { text: text.replace(/^counterpoint:\s*/i, ''), counter: /^counterpoint/i.test(text), ...(who ? { by: who } : {}), ...(str(q.url) ? { href: str(q.url)! } : {}) };
  });
  const statement = str(it.statement);
  const kind = str(it.kind) ?? (str(it.file) ? 'image' : 'statement');
  const d: BoardCardDetails = {
    ...(kind === 'statement' && statement && str(it.title) ? { sub: str(it.title)! } : {}),
    ...(str(it.desc) ? { desc: str(it.desc)! } : {}),
    ...(facts.length ? { facts } : {}),
    ...(colors.length ? { palette: { heading: str(it.file) ? 'Palette pulled from it' : 'Palette', colors } } : {}),
    ...(str(it.familiar) ? { familiar: str(it.familiar)! } : {}),
    ...(praise.length ? { praise } : {}),
    ...(str(it.why) ? { why: str(it.why)! } : {}),
  };
  return Object.keys(d).length ? d : undefined;
}

/** The ink that reads on a color: dark on a light one, white on a dark one (engine lum, onColor :1357-1363). */
function inkOn(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return colorTokens.faceInkDark;
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(h.substr(i, 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  return lum > 0.36 ? colorTokens.faceInkDark : colorTokens.faceInkLight;
}

/** How wide a palette band is, by its role (engine roleWeight :1366-1372). */
function weightOf(role: string | undefined): number {
  const r = String(role ?? '').toLowerCase();
  if (/dominant|ground|background|base|primary/.test(r)) return 3;
  if (/secondary|surface|support/.test(r)) return 2;
  if (/accent|highlight|signal|pop/.test(r)) return 1;
  return 1.6;
}

/** Each card's face, keyed by card id. */
export function faces(board: BoardView): Map<string, BoardCardData> {
  const out = new Map<string, BoardCardData>();
  for (const sec of list(board.spec.sections)) {
    for (const fam of list(sec.families)) {
      for (const it of list(fam.items)) {
        const id = str(it.id);
        const card = id ? board.cardList.find((c) => c.id === id) : undefined;
        if (!id || !card) continue;
        const file = str(it.file);
        const statement = str(it.statement);
        const pair = it.kind === 'pair';
        const kind0 = str(it.kind) ?? (file ? 'image' : 'statement');
        const video = kind0 === 'video' && !!file;
        const html = kind0 === 'html';
        const palette = kind0 === 'palette' && !file;
        const image = !pair && !video && !html && !palette && !!file && it.kind !== 'statement';
        const famName = str(fam.name) ?? str(fam.title);
        const prompt = str(it.prompt) ?? str(fam.prompt) ?? str(sec.prompt) ?? judgePrompt(board.spec, card.judge);
        const why = str(fam.why);
        const idea = str(it.idea);
        out.set(id, {
          id,
          n: card.n ?? 0,
          section: famName ?? str(sec.kicker) ?? str(sec.title) ?? '',
          kind: pair ? 'pair' : video ? 'video' : html ? 'html' : palette ? 'palette' : image ? 'image' : 'statement',
          // A card with no title shows none (engine dFoot :3077 it.title || ''); a statement's claim is its words.
          title: str(it.title) ?? statement ?? '',
          ...(statement && str(it.title) ? { statement } : {}),
          ...(idea ? { idea } : {}),
          prompt,
          ...(image && file ? { picture: { url: `${boardFileUrl(board.boardId, file)}${board.hidden ? '?hidden=1' : ''}`, ...(str(it.alt) ? { alt: String(it.alt) } : {}), ...(it.fit === 'contain' ? { fit: 'contain' as const } : {}) } } : {}),
          ...(pair ? { pair: { a: sideOf(board.boardId, it.a, 'A', board.hidden), b: sideOf(board.boardId, it.b, 'B', board.hidden) } } : {}),
          ...(video && file ? { video: { url: `${boardFileUrl(board.boardId, file)}${board.hidden ? '?hidden=1' : ''}`, ...(str(it.poster) ? { poster: `${boardFileUrl(board.boardId, str(it.poster)!)}${board.hidden ? '?hidden=1' : ''}` } : {}) } } : {}),
          ...(html ? { html: { doc: typeof it.html === 'string' ? it.html : '', ratio: typeof it.ratio === 'number' && it.ratio > 0 ? it.ratio : 1.6, url: `/api/boards/${encodeURIComponent(board.boardId)}/cards/${encodeURIComponent(id)}/html${board.hidden ? '?hidden=1' : ''}` } } : {}),
          ...(palette ? { swatches: list(it.palette).filter((c) => str(c.hex)).map((c) => ({ hex: String(c.hex), ink: inkOn(String(c.hex)), weight: weightOf(str(c.role)), ...(str(c.name) ? { name: str(c.name)! } : {}), ...(str(c.role) ? { role: str(c.role)! } : {}) })) } : {}),
          ...(why ? { about: { heading: `About ${famName ?? 'this family'}`, text: why } } : {}),
          ...(detailsOf(it) ? { details: detailsOf(it)! } : {}),
        });
      }
    }
  }
  return out;
}
