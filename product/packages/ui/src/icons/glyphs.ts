// Shared icons for the feed and boards. Each glyph uses a 24-unit grid with rounded strokes.

export type Shape =
  | { kind: 'path'; d: string; fill?: 'currentColor'; stroke?: 'none'; strokeWidth?: number }
  | { kind: 'circle'; cx: number; cy: number; r: number; fill?: 'currentColor' }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; rx: number; fill?: 'currentColor'; stroke?: 'none' };

export interface GlyphDef {
  /** Stroke width on the 24 unit grid; 0 draws filled shapes with no stroke. */
  w: number;
  shapes: Shape[];
}

const p = (d: string, extra: Partial<Extract<Shape, { kind: 'path' }>> = {}): Shape => ({ kind: 'path', d, ...extra });
const c = (cx: number, cy: number, r: number, fill?: 'currentColor'): Shape => (fill ? { kind: 'circle', cx, cy, r, fill } : { kind: 'circle', cx, cy, r });

// A gear: eight teeth and a hub (lib/hub-settings-page.ts:81-90).
function gearPath(): string {
  const f = (n: number): string => n.toFixed(2).replace(/\.?0+$/, '');
  const at = (r: number, deg: number): string => `${f(12 + r * Math.cos((deg * Math.PI) / 180))} ${f(12 + r * Math.sin((deg * Math.PI) / 180))}`;
  let d = '';
  for (let i = 0; i < 8; i += 1) {
    const a = i * 45 - 90;
    d += `${i ? 'L' : 'M'}${at(6.9, a - 15)}L${at(9.3, a - 9)}L${at(9.3, a + 9)}L${at(6.9, a + 15)}A6.9 6.9 0 0 1 ${at(6.9, a + 30)}`;
  }
  return `${d}Z`;
}

export const glyphs = {
  // The page (G, TG).
  chev: { w: 2.4, shapes: [p('M9 5.4l6.6 6.6L9 18.6')] },
  chevLeft: { w: 2.5, shapes: [p('M15 5l-7 7 7 7')] },
  page: { w: 1.7, shapes: [p('M6.8 3.4h6.8l4.6 4.8v10.2a2.2 2.2 0 0 1-2.2 2.2H6.8a2.2 2.2 0 0 1-2.2-2.2V5.6a2.2 2.2 0 0 1 2.2-2.2Z'), p('M13.4 3.6v4.8h4.6')] },
  done: { w: 1.8, shapes: [c(12, 12, 8.6), p('M8.2 12.3l2.6 2.6 5-5.6')] },
  bubble: { w: 1.7, shapes: [p('M12 4.4c-4.8 0-8.6 3.2-8.6 7.2 0 2.3 1.3 4.4 3.4 5.7-.1 1.1-.7 2.1-1.5 3 1.8-.1 3.4-.7 4.7-1.7.6.1 1.3.2 2 .2 4.8 0 8.6-3.2 8.6-7.2S16.8 4.4 12 4.4Z')] },
  smile: { w: 1.8, shapes: [p('M19.6 11.2a8.4 8.4 0 1 1-6.8-6.8'), p('M8.6 14.2c.8 1.3 2 2 3.4 2s2.6-.7 3.4-2M9.2 9.8h.01M14.8 9.8h.01M18.6 3.2v5M16.1 5.7h5')] },
  up: { w: 2.4, shapes: [p('M12 18.6V5.6M6.4 11.2L12 5.6l5.6 5.6')] },
  laptop: { w: 2, shapes: [{ kind: 'rect', x: 5, y: 5.6, width: 14, height: 9.6, rx: 1.8 }, p('M2.8 18.4h18.4')] },
  cloud: { w: 2, shapes: [p('M7.4 18.4a4.2 4.2 0 0 1-.5-8.4 5.4 5.4 0 0 1 10.4 1.2 3.7 3.7 0 0 1-.5 7.2Z')] },
  check: { w: 2.3, shapes: [p('M5.2 12.6l4.3 4.3 9.3-9.8')] },
  /** Group and sort (SF Symbols line.3.horizontal.decrease): three lines, each shorter, centered. */
  sort: { w: 2.2, shapes: [p('M4.4 7h15.2M7.2 12h9.6M10 17h4')] },
  // The Taste view switch shows the destination layout. Four squares open the grid and three dotted lines open the list.
  grid: { w: 2, shapes: [4, 13].flatMap((y) => [4, 13].map((x): Shape => ({ kind: 'rect', x, y, width: 7, height: 7, rx: 1.5 }))) },
  list: { w: 2, shapes: [p('M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01')] },
  /** The settled line's check, drawn in when an answer lands (lib/hub-settle-page.ts:38). */
  settled: { w: 2.6, shapes: [p('M5.2 12.6l4.3 4.3 9.3-9.8')] },
  search: { w: 2.1, shapes: [c(10.6, 10.6, 6.4), p('M15.4 15.4l4.8 4.8')] },
  bookmark: { w: 1.8, shapes: [p('M7.2 4h9.6a1.6 1.6 0 0 1 1.6 1.6V20L12 15.8 5.6 20V5.6A1.6 1.6 0 0 1 7.2 4Z')] },
  bookmarkOn: { w: 1.8, shapes: [p('M7.2 4h9.6a1.6 1.6 0 0 1 1.6 1.6V20L12 15.8 5.6 20V5.6A1.6 1.6 0 0 1 7.2 4Z', { fill: 'currentColor' })] },
  pin: { w: 1.8, shapes: [p('M9.2 3.8h5.6l-.8 5.9 3.4 3.5v1.4H6.6v-1.4L10 9.7l-.8-5.9ZM12 14.6v5.8')] },
  pinOn: { w: 1.8, shapes: [p('M9.2 3.8h5.6l-.8 5.9 3.4 3.5v1.4H6.6v-1.4L10 9.7l-.8-5.9Z', { fill: 'currentColor' }), p('M12 14.6v5.8')] },
  more: { w: 3, shapes: [p('M5.4 12h.01M12 12h.01M18.6 12h.01')] },
  moreRing: { w: 1.7, shapes: [c(12, 12, 9), p('M7.9 12h.01M12 12h.01M16.1 12h.01', { strokeWidth: 2.4 })] },
  gear: { w: 1.7, shapes: [p(gearPath()), c(12, 12, 2.9)] },
  // The palette's Appearance rows (AP_ICONS, lib/hub-appearance-page.ts:181-185).
  themeLight: { w: 1.8, shapes: [c(12, 12, 4), p('M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5')] },
  themeDark: { w: 1.8, shapes: [p('M19.4 14.6A7.8 7.8 0 1 1 9.4 4.6a6.4 6.4 0 0 0 10 10Z')] },
  themeAuto: { w: 1.8, shapes: [c(12, 12, 8.4), p('M12 3.6v16.8A8.4 8.4 0 0 0 12 3.6Z', { fill: 'currentColor', stroke: 'none' })] },
  eye: { w: 1.8, shapes: [p('M2.2 12s3.5-6.6 9.8-6.6S21.8 12 21.8 12s-3.5 6.6-9.8 6.6S2.2 12 2.2 12z'), c(12, 12, 3.1)] },
  eyeOff: { w: 1.8, shapes: [p('M9.6 5.7A9.6 9.6 0 0 1 12 5.4c6.3 0 9.8 6.6 9.8 6.6a17 17 0 0 1-2.6 3.4M6.3 7.3A16.6 16.6 0 0 0 2.2 12s3.5 6.6 9.8 6.6c1.9 0 3.5-.6 4.9-1.4'), p('M9.9 9.9a3.1 3.1 0 0 0 4.3 4.3'), p('M4 3.6l16 16.8')] },
  lock: { w: 0, shapes: [p('M7.2 10V8a4.8 4.8 0 0 1 9.6 0v2h.4a2.6 2.6 0 0 1 2.6 2.6v6.2a2.6 2.6 0 0 1-2.6 2.6H6.8a2.6 2.6 0 0 1-2.6-2.6v-6.2A2.6 2.6 0 0 1 6.8 10zm2 0h5.6V8a2.8 2.8 0 0 0-5.6 0z', { fill: 'currentColor', stroke: 'none' })] },
  mic: { w: 1.9, shapes: [{ kind: 'rect', x: 9, y: 3.4, width: 6, height: 11, rx: 3 }, p('M5.6 11.4a6.4 6.4 0 0 0 12.8 0M12 17.8v2.8')] },
  // A voice reply's bin, play and pause (VG in lib/hub-voice-page.ts:61-64).
  bin: { w: 1.8, shapes: [p('M5 7h14M9.6 7V4.8h4.8V7M7 7l.8 11.2a1.6 1.6 0 0 0 1.6 1.4h5.2a1.6 1.6 0 0 0 1.6-1.4L17 7M10.2 10.6v5.6M13.8 10.6v5.6')] },
  play: { w: 0, shapes: [p('M8 5.3v13.4a.9.9 0 0 0 1.4.8l10.5-6.7a.9.9 0 0 0 0-1.6L9.4 4.5a.9.9 0 0 0-1.4.8Z', { fill: 'currentColor', stroke: 'none' })] },
  pause: { w: 0, shapes: [p('M7.6 5h2.2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7.6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm6.6 0h2.2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2.2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z', { fill: 'currentColor', stroke: 'none' })] },
  // The board engine's pin note: remove this pin (board.template.html:2868 GLY.trash).
  trash: { w: 1.9, shapes: [p('M5 7.4h14M9.6 7.4V5.2h4.8v2.2M7 7.4l.8 11.4h8.4L17 7.4M10.2 11v4.6M13.8 11v4.6')] },
  // The board engine's swipe view (GLY).
  answerYes: { w: 3, shapes: [p('M4.8 12.9l4.8 4.7L19.2 6.9')] },
  answerNo: { w: 3, shapes: [p('M6.2 6.2l11.6 11.6M17.8 6.2L6.2 17.8')] },
  answerMixed: { w: 3, shapes: [p('M5.2 12h13.6')] },
  answerStar: { w: 1.4, shapes: [p('M12 3.4l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 17l-5.3 2.9 1.1-6-4.4-4.2 6-.8z', { fill: 'currentColor' })] },
  answerLove: { w: 1.6, shapes: [p('M12 20.4s-7.6-4.7-7.6-10.2A4.3 4.3 0 0 1 8.7 5.9c1.4 0 2.6.7 3.3 1.8.7-1.1 1.9-1.8 3.3-1.8a4.3 4.3 0 0 1 4.3 4.3c0 5.5-7.6 10.2-7.6 10.2z', { fill: 'currentColor' })] },
  arrowUp: { w: 3, shapes: [p('M12 19.5V5M5.8 11.2L12 5l6.2 6.2')] },
  arrowDown: { w: 3, shapes: [p('M12 4.5V19M5.8 12.8L12 19l6.2-6.2')] },
  arrowLeft: { w: 3, shapes: [p('M19.5 12H5M11.2 5.8L5 12l6.2 6.2')] },
  arrowRight: { w: 3, shapes: [p('M4.5 12H19M12.8 5.8L19 12l-6.2 6.2')] },
  rewind: { w: 2.3, shapes: [p('M8.8 4.8L4.2 9.4 8.8 14M4.6 9.4h10a4.9 4.9 0 0 1 0 9.8H9.4')] },
  skip: { w: 2.3, shapes: [p('M15.2 4.8l4.6 4.6-4.6 4.6M19.4 9.4h-10a4.9 4.9 0 0 0 0 9.8h5.2')] },
  info: { w: 1.8, shapes: [c(12, 12, 8.6), p('M12 11.2v5M12 7.8v.1')] },
  close: { w: 2.6, shapes: [p('M7 7l10 10M17 7L7 17')] },
  /** Share (today's G.out): a box with an arrow up out of it, lib/hub-page.ts:366. */
  share: { w: 1.8, shapes: [p('M12 4.6v10.6M7.6 8.6L12 4.2l4.4 4.4M6 13.4v4.4A2.2 2.2 0 0 0 8.2 20h7.6a2.2 2.2 0 0 0 2.2-2.2v-4.4')] },
  /** A board's row in a post (today's G.board): a card with two cards stacked behind it, lib/hub-taste-page.ts:37. */
  board: { w: 1.7, shapes: [{ kind: 'rect', x: 4.4, y: 8.6, width: 15.2, height: 11.6, rx: 2.6 }, p('M6.8 5.6h10.4M9.4 2.8h5.2')] },
  /** The post menu's glyphs, today's TG (lib/hub-tools-page.ts:131-150). */
  clock: { w: 1.8, shapes: [c(12, 12, 8.4), p('M12 7.2V12l3.3 2.1')] },
  clockOff: { w: 1.8, shapes: [p('M6.3 6.1a8.4 8.4 0 0 0 11.7 11.7M9 4.2a8.4 8.4 0 0 1 10.9 10.9M12 7.2v3M4.2 4.2l15.6 15.6')] },
  copy: { w: 1.8, shapes: [{ kind: 'rect', x: 8.6, y: 8.6, width: 11.2, height: 11.6, rx: 2.4 }, p('M15.6 5.8v-.4A1.8 1.8 0 0 0 13.8 3.6H6A1.8 1.8 0 0 0 4.2 5.4v8.6A1.8 1.8 0 0 0 6 15.8h.4')] },
  hash: { w: 1.8, shapes: [p('M9.4 4.6L7.6 19.4M16.4 4.6l-1.8 14.8M4.8 9.4h15M4.2 14.6h15')] },
  unread: { w: 0, shapes: [c(12, 12, 4.6, 'currentColor')] },
  expand: { w: 2.2, shapes: [p('M14.2 4.6h5.2v5.2M19.2 4.8l-5.6 5.6M9.8 19.4H4.6v-5.2M4.8 19.2l5.6-5.6')] },
  // Use a lidded box for Archive as in iOS Mail, and a dotted reply bubble for Unread as in iMessage.
  archive: { w: 1.8, shapes: [{ kind: 'rect', x: 3.6, y: 4.4, width: 16.8, height: 4.6, rx: 1.2 }, p('M5.2 9v8.8a1.8 1.8 0 0 0 1.8 1.8h10a1.8 1.8 0 0 0 1.8-1.8V9M10 12.8h4')] },
  // Filter (the Taste header): a funnel, so it reads apart from the three lines of Display.
  filter: { w: 1.9, shapes: [p('M4.6 5.4h14.8l-5.7 6.9v5.4l-3.4 1.9v-7.3Z')] },
  bubbleDot: { w: 1.7, shapes: [p('M12 4.4c-4.8 0-8.6 3.2-8.6 7.2 0 2.3 1.3 4.4 3.4 5.7-.1 1.1-.7 2.1-1.5 3 1.8-.1 3.4-.7 4.7-1.7.6.1 1.3.2 2 .2 4.8 0 8.6-3.2 8.6-7.2S16.8 4.4 12 4.4Z'), c(19, 5.4, 3.2, 'currentColor')] },
} satisfies Record<string, GlyphDef>;

export type GlyphName = keyof typeof glyphs;
