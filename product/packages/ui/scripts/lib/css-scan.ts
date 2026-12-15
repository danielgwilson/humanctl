// A small CSS reader for the checks: declarations with their lines, @media preludes, class names, and the
// literal values inside a declaration that sit outside calc(), clamp(), min() and max().

import { lineAt } from './files.ts';

export interface Decl {
  prop: string;
  value: string;
  line: number;
}

export const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

/** Every `prop: value` in the text, comments blanked so offsets and lines hold. */
export function declarations(css: string): Decl[] {
  const src = stripComments(css);
  const out: Decl[] = [];
  const re = /(^|[\s{;])(--[\w-]+|-?[a-zA-Z][\w-]*)\s*:\s*([^;{}]*?)\s*(?=;|\})/g;
  for (const m of src.matchAll(re)) {
    const prop = m[2] ?? '';
    const value = m[3] ?? '';
    const at = (m.index ?? 0) + (m[1]?.length ?? 0);
    out.push({ prop: prop.toLowerCase().startsWith('--') ? prop : prop.toLowerCase(), value, line: lineAt(src, at) });
  }
  return out;
}

export interface Prelude {
  text: string;
  line: number;
}

export function mediaPreludes(css: string): Prelude[] {
  const src = stripComments(css);
  return [...src.matchAll(/@media([^{]*)\{/g)].map((m) => ({ text: m[1] ?? '', line: lineAt(src, m.index ?? 0) }));
}

/** Class names used in selectors (a leading dot followed by a letter). */
export function classNames(css: string): Set<string> {
  const src = stripComments(css).replace(/"[^"]*"|'[^']*'/g, '""');
  return new Set([...src.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1] ?? '').filter(Boolean));
}

/** Custom properties a stylesheet declares, outside @theme blocks (Tailwind does not emit those). */
export function declaredProps(css: string, skipTheme = true): Set<string> {
  let src = stripComments(css);
  if (skipTheme) src = src.replace(/@theme[^{]*\{[^}]*\}/g, '');
  return new Set([...src.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] ?? ''));
}

/** `var(--name)` references; a name that runs into a `${` template hole is left out. */
export function varRefs(text: string): Array<{ name: string; at: number }> {
  const out: Array<{ name: string; at: number }> = [];
  for (const m of text.matchAll(/var\(\s*(--[\w-]*)/g)) {
    const name = m[1] ?? '';
    const end = (m.index ?? 0) + m[0].length;
    if (text.slice(end, end + 2) === '${' || name.endsWith('-') || name === '--') continue;
    out.push({ name, at: m.index ?? 0 });
  }
  return out;
}

const FREE = new Set(['calc', 'clamp', 'min', 'max']);

/**
 * The pieces of a value that sit outside calc(), clamp(), min() and max(), with var() names and quoted
 * strings blanked. Literal checks run on this text.
 */
export function bareValue(value: string): string {
  const v = value.replace(/"[^"]*"|'[^']*'/g, '""').replace(/--[\w-]+/g, ' ');
  let out = '';
  const stack: string[] = [];
  let word = '';
  for (const ch of v) {
    if (ch === '(') {
      stack.push(word.toLowerCase());
      word = '';
      out += stack.some((f) => FREE.has(f)) ? ' ' : ch;
      continue;
    }
    if (ch === ')') {
      const free = stack.some((f) => FREE.has(f));
      stack.pop();
      out += free ? ' ' : ch;
      word = '';
      continue;
    }
    word = /[\w-]/.test(ch) ? word + ch : '';
    out += stack.some((f) => FREE.has(f)) ? ' ' : ch;
  }
  return out;
}

export const NAMED_COLORS = new Set(
  ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
    'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray grey ' +
    'green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral ' +
    'lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple ' +
    'mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite ' +
    'navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink ' +
    'plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue ' +
    'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '),
);

export const HEX = /(^|[^\w&])#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
export const COLOR_FN = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;

/** The first color literal in a value, or null. transparent, currentColor and inherit are not literals. */
export function colorLiteral(value: string): string | null {
  const v = value.replace(/"[^"]*"|'[^']*'/g, '""').replace(/--[\w-]+/g, ' ');
  const hex = HEX.exec(v);
  if (hex) return `#${hex[2] ?? ''}`;
  const fn = COLOR_FN.exec(v);
  if (fn) return `${fn[1] ?? ''}()`;
  for (const w of v.toLowerCase().split(/[^a-z-]+/)) if (NAMED_COLORS.has(w)) return w;
  return null;
}

/** px lengths outside calc(), clamp(), min() and max(); 0px and 1px (a hairline) are allowed. */
export function pxLiterals(value: string): string[] {
  const bare = bareValue(value);
  return [...bare.matchAll(/(^|[^\w.-])(-?\d*\.?\d+)px\b/g)].map((m) => `${m[2] ?? ''}px`).filter((p) => !['0px', '1px', '-1px', '-0px'].includes(p));
}

const MOTION_PROPS = /^(transition|transition-duration|transition-delay|transition-timing-function|animation|animation-duration|animation-delay|animation-timing-function)$/;

/** Durations and timing functions written as literals in a transition or animation value. */
export function motionLiterals(prop: string, value: string): string[] {
  if (!MOTION_PROPS.test(prop)) return [];
  const v = value.replace(/var\([^)]*\)/g, ' ').replace(/--[\w-]+/g, ' ');
  const out: string[] = [];
  for (const m of v.matchAll(/(^|[^\w.-])(\d*\.?\d+)(ms|s)\b/g)) if (Number(m[2]) !== 0) out.push(`${m[2] ?? ''}${m[3] ?? ''}`);
  for (const m of v.matchAll(/\b(cubic-bezier|steps|linear)\(/g)) out.push(`${m[1] ?? ''}()`);
  for (const m of v.matchAll(/(^|[\s,])(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?=$|[\s,])/g)) out.push(m[2] ?? '');
  return out;
}

const UNIT = /(^|[^\w.-])(-?\d*\.?\d+)(rem|em|pt|vh|vw|dvh|svh|lvh|dvw|svw|lvw|vmin|vmax|cqw|cqh|cqi|cqb|cqmin|cqmax)\b/g;
const FILL_UNITS = new Set(['vh', 'vw', 'dvh', 'svh', 'lvh', 'dvw', 'svw', 'lvw', 'cqw', 'cqh', 'cqi', 'cqb']);

/**
 * Lengths in rem, em, pt and the viewport and container units, outside calc(), clamp(), min() and max().
 * Exactly 100 of a viewport or container unit (100dvh, 100vw, 100cqw) fills the box and is allowed.
 */
export function unitLiterals(value: string): string[] {
  const bare = bareValue(value);
  const out: string[] = [];
  for (const m of bare.matchAll(UNIT)) {
    const n = m[2] ?? '';
    const unit = m[3] ?? '';
    if (Number(n) === 0) continue;
    if (Number(n) === 100 && FILL_UNITS.has(unit)) continue;
    out.push(`${n}${unit}`);
  }
  return out;
}
