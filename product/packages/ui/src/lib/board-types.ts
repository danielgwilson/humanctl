// The board UI defines the types for cards and swipe answers. packages/board builds them from JSON
// so packages/ui can use the data without importing packages/board.

export type BoardDir = 'left' | 'right' | 'up' | 'down';

/** love: the strongest of four answers (a heart); star: the same on a set that is not Love; yes, mixed, no; pick:
 *  one side of a choice (A or B), neither good nor bad, in the accent (board.template.html:2893-2910). */
export type BoardTone = 'love' | 'star' | 'yes' | 'mixed' | 'no' | 'pick';

export interface BoardAnswer {
  dir: BoardDir;
  label: string;
  tone: BoardTone;
  /** A pick's letter ("A"), drawn where the glyph goes; a pick with a longer word gets an arrow toward its side. */
  letter?: string;
}

export interface BoardPicture {
  url: string;
  alt?: string;
  /** Height over width, when known. A tall picture (1.3 and up) fills the card. */
  aspect?: number;
  /** "contain": the agent asked for the whole picture, never cropped to fill (engine dTall :3106 it.fit). */
  fit?: 'contain';
}

/** One side of an A or B card: a picture with its label, or words with the fact that decides them. */
export interface BoardPairSide {
  label?: string;
  sub?: string;
  picture?: BoardPicture;
}

export interface BoardCardData {
  id: string;
  /** The card's number on its board: "#11". */
  n: number;
  /** The section or family the card belongs to: "Sections", "Clouds". */
  section: string;
  kind: 'statement' | 'image' | 'pair' | 'video' | 'html' | 'palette';
  title: string;
  /** A statement card's claim, in large type; its title then sits small over it. */
  statement?: string;
  idea?: string;
  /** What to judge: "Judge the look". */
  prompt?: string;
  picture?: BoardPicture;
  /** The two sides of an A or B card. */
  pair?: { a: BoardPairSide; b: BoardPairSide };
  /** A clip: it plays muted and loops; the poster stands in until it loads. */
  video?: { url: string; poster?: string; aspect?: number };
  /** Render agent HTML at its own aspect ratio in an opaque sandboxed frame with scripts disabled. */
  /** `url`: the card's own document (GET /api/boards/<board>/cards/<card>/html), framed by src so its CSS applies; `doc` for a card with no server (the catalog). */
  html?: { doc: string; ratio: number; url?: string };
  /** A palette drawn as bands, each as wide as its role weighs (board.template.html:1366-1384 swatchComp). */
  swatches?: BoardSwatchBand[];
  /** What to read in the drawer: "About Clouds" and its words. */
  about?: { heading: string; text: string };
  /** Everything else the agent wrote for the drawer, in the engine's order (board.template.html:3913-3969 dOpenSheet). */
  details?: BoardCardDetails;
}

/** One band of a palette card: its color, the ink that reads on it, how wide it is, and its words. */
export interface BoardSwatchBand { hex: string; ink: string; weight: number; name?: string; role?: string }

/** One fact row in the drawer: By, Type, Tags, Capture, View it live, Source. A link opens in a new tab. */
export interface BoardFact { label: string; value: string; href?: string }

/** One color of a card's palette: its hex, its name (else the hex), and the hex with its role. */
export interface BoardSwatch { hex: string; name: string; note: string }

/** A quote on why people rate it; a counterpoint is marked. */
export interface BoardPraise { text: string; counter: boolean; by?: string; href?: string }

export interface BoardCardDetails {
  /** A statement card's own title, under the claim. */
  sub?: string;
  desc?: string;
  facts?: BoardFact[];
  /** "Palette pulled from it" for a picture, else "Palette". */
  palette?: { heading: string; colors: BoardSwatch[] };
  /** Who already uses it. */
  familiar?: string;
  /** Why people rate it: up to four. */
  praise?: BoardPraise[];
  /** Why it is on the board. */
  why?: string;
}

/** Today's answer sets: three answers (left, up, right) or four (left, down, up, right). */
type AnswerGlyph = 'answerLove' | 'answerStar' | 'answerYes' | 'answerMixed' | 'answerNo' | 'arrowUp' | 'arrowDown' | 'arrowLeft' | 'arrowRight';

/** Each tone's glyph; a pick's is its side's arrow (answerGlyph). */
export const ANSWER_GLYPH: Record<Exclude<BoardTone, 'pick'>, AnswerGlyph> = {
  love: 'answerLove',
  star: 'answerStar',
  yes: 'answerYes',
  mixed: 'answerMixed',
  no: 'answerNo',
};
const ARROW: Record<BoardDir, AnswerGlyph> = { up: 'arrowUp', down: 'arrowDown', left: 'arrowLeft', right: 'arrowRight' };

/** The glyph an answer shows when it has no letter (board.template.html:2906-2910 dGlyph). */
export const answerGlyph = (a: Pick<BoardAnswer, 'dir' | 'tone'>): AnswerGlyph => (a.tone === 'pick' ? ARROW[a.dir] : ANSWER_GLYPH[a.tone]);

/** The answer color of a tone, as a token reference. */
export const ANSWER_COLOR: Record<BoardTone, string> = {
  love: 'var(--color-answer-love)',
  star: 'var(--color-answer-love)',
  yes: 'var(--color-answer-yes)',
  mixed: 'var(--color-answer-mixed)',
  no: 'var(--color-answer-no)',
  pick: 'var(--color-tint-text)',
};
