/*
 * The board on the page: "Studio homepage", 14 cards an agent made for a pottery studio's new front page.
 * Invented demo data. Cards 1 to 8 carry the answers already given (the self-play swipes them), and every
 * card carries the prediction the agent sealed before the board was sent.
 */

export type Dir = "up" | "right" | "down" | "left";
export type Answer = Dir | "skip";

export type Face =
  | "gift"
  | "map"
  | "palette"
  | "times"
  | "hours"
  | "wall"
  | "wordmark"
  | "calendar"
  | "classFirst"
  | "bios"
  | "evening"
  | "sign"
  | "newsletter"
  | "buttons";

export type Section = "Sections" | "Look" | "Names";

export type BoardCard = {
  n: number;
  section: Section;
  title: string;
  prompt: string;
  face: Face;
  /** Text-only cards show the title large in the middle and have no picture. */
  text?: boolean;
  /** The answer already given (cards 1 to 8). */
  given?: Dir;
  /** The agent's sealed prediction. */
  predict: Dir;
};

export const BOARD_TITLE = "Studio homepage";
export const TOTAL = 14;
/** The first card the visitor answers when the board starts with the given answers in place. */
export const FIRST_OPEN = 9;

const IDEA = "Judge the idea, not the image";
const LOOK = "Judge the look";

export const CARDS: BoardCard[] = [
  { n: 1, section: "Sections", title: "Gift cards as their own section", prompt: IDEA, face: "gift", given: "right", predict: "right" },
  { n: 2, section: "Sections", title: "A map with parking notes", prompt: IDEA, face: "map", given: "up", predict: "right" },
  { n: 3, section: "Look", title: "Glaze colors as the page colors", prompt: LOOK, face: "palette", given: "left", predict: "left" },
  { n: 4, section: "Sections", title: "Class times above the fold", prompt: IDEA, face: "times", given: "down", predict: "right" },
  { n: 5, section: "Sections", title: "Opening hours only in the footer", prompt: "Judge the idea", face: "hours", text: true, given: "left", predict: "left" },
  { n: 6, section: "Sections", title: "A wall of student pieces", prompt: IDEA, face: "wall", given: "right", predict: "up" },
  { n: 7, section: "Names", title: "Wheel & Kiln", prompt: "Judge the name", face: "wordmark", given: "up", predict: "up" },
  { n: 8, section: "Sections", title: "Open studio nights on a calendar", prompt: IDEA, face: "calendar", given: "right", predict: "down" },
  { n: 9, section: "Look", title: "Class times first", prompt: LOOK, face: "classFirst", predict: "up" },
  { n: 10, section: "Sections", title: "Teacher bios next to each class", prompt: IDEA, face: "bios", predict: "right" },
  { n: 11, section: "Look", title: "A dark page for the evening classes", prompt: LOOK, face: "evening", predict: "down" },
  { n: 12, section: "Names", title: "Kiln Street Studio", prompt: "Judge the name", face: "sign", predict: "left" },
  { n: 13, section: "Sections", title: "A newsletter sign-up at the bottom", prompt: "Judge the idea", face: "newsletter", text: true, predict: "left" },
  { n: 14, section: "Look", title: "Round buttons in glaze colors", prompt: LOOK, face: "buttons", predict: "right" },
];

export const ANSWER: Record<Dir, { word: string; glyph: "love" | "yes" | "mixed" | "no"; color: string; key: string }> = {
  up: { word: "Love", glyph: "love", color: "var(--love)", key: "ArrowUp" },
  right: { word: "Like", glyph: "yes", color: "var(--yes)", key: "ArrowRight" },
  down: { word: "Mixed", glyph: "mixed", color: "var(--mixed)", key: "ArrowDown" },
  left: { word: "Dislike", glyph: "no", color: "var(--no)", key: "ArrowLeft" },
};

/** Love > Like > Mixed > Dislike: one step apart is "one answer away". */
const RANK: Record<Dir, number> = { up: 3, right: 2, down: 1, left: 0 };

export type Mark = "match" | "near" | "far" | "none";

export function markOf(predict: Dir, a: Answer | null | undefined): Mark {
  if (!a || a === "skip") return "none";
  const d = Math.abs(RANK[a] - RANK[predict]);
  return d === 0 ? "match" : d === 1 ? "near" : "far";
}

/** One card as the round's end sees it. */
export type Scored = { predict: Dir; section: string; answer: Answer | null };

export type Score = {
  answered: number;
  skipped: number;
  matched: number;
  near: number;
  far: number;
  sections: { name: string; matched: number; answered: number }[];
};

export function scoreOf(items: readonly Scored[]): Score {
  const s: Score = { answered: 0, skipped: 0, matched: 0, near: 0, far: 0, sections: [] };
  const per = new Map<string, { matched: number; answered: number }>();
  for (const it of items) {
    if (it.answer === "skip") s.skipped += 1;
    const m = markOf(it.predict, it.answer);
    if (m === "none") continue;
    s.answered += 1;
    const row = per.get(it.section) ?? { matched: 0, answered: 0 };
    row.answered += 1;
    if (m === "match") {
      s.matched += 1;
      row.matched += 1;
    } else if (m === "near") s.near += 1;
    else s.far += 1;
    per.set(it.section, row);
  }
  s.sections = [...per.entries()].map(([name, v]) => ({ name, ...v }));
  return s;
}

/** The answers already given on cards 1 to 8, as the board stands when the visitor starts. */
export function givenAnswers(): (Answer | null)[] {
  return CARDS.map((c) => (c.n < FIRST_OPEN ? (c.given ?? null) : null));
}
