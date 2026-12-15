// Appearance settings stay on this device. Apply them as attributes on the root element.
// The head script in index.html reads the same keys before first paint to avoid flashing
// the default theme or accent. Keep the storage keys stable so existing preferences survive upgrades.

import { colorTokens } from '@humanctl/ui/tokens/values';
import { track } from './analytics';
import { setSwipeKind, swipeKind, type SwipeKind } from '@humanctl/ui/blocks/post-swipe';

export const KEYS = {
  theme: 'hub:theme',
  accent: 'hub:accent',
  accentCustom: 'hub:accent-custom',
  tileBadge: 'hub:tile-badge',
  pullMark: 'hub:pull-mark',
  swipe: 'hub:swipe',
  runAuto: 'hub:run-auto',
  endSealed: 'hub:end-sealed',
} as const;

export type Theme = 'light' | 'dark' | 'auto';
export const ACCENTS = ['red', 'orange', 'yellow', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'graphite'] as const;
export type Accent = (typeof ACCENTS)[number] | 'custom';
export const ACCENT_LABEL: Record<Accent, string> = {
  red: 'Red', orange: 'Orange', yellow: 'Yellow', teal: 'Teal', cyan: 'Cyan', blue: 'Blue', indigo: 'Indigo', purple: 'Purple', pink: 'Pink',
  brown: 'Brown', graphite: 'Graphite', custom: 'Custom',
};
export const THEME_LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark', auto: 'Automatic' };
export const ACCENT_DEFAULT: Accent = 'indigo';

const get = (k: string): string | null => {
  try { return window.localStorage.getItem(k); } catch { return null; }
};
const put = (k: string, v: string): void => {
  try { if (v) window.localStorage.setItem(k, v); else window.localStorage.removeItem(k); } catch { /* storage off: the choice lasts this load */ }
};
const root = (): HTMLElement => document.documentElement;

// Keep these color calculations in sync with the script in index.html. test/appearance.test.ts checks both.
const lin = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export function rgbOf(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m?.[1]) return null;
  return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
}
const lum = (c: [number, number, number]): number => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
/** The label on a fill of this color: white while white holds 3:1 against it, else the near-black #1C1C1E. */
export function labelOn(hex: string): string {
  const c = rgbOf(hex);
  return c && 1.05 / (lum(c) + 0.05) < 3 ? colorTokens.barDark : colorTokens.barLight;
}
function lch(c: [number, number, number]): [number, number] {
  const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [Math.sqrt(A * A + B * B), Math.atan2(B, A)];
}
/** Use indigo for hidden marks when the accent has some chroma and is within 30 degrees of system pink. */
export function nearPink(hex: string): boolean {
  const c = rgbOf(hex);
  if (!c) return false;
  const p = lch(c), pk = lch([255, 45, 85])[1];
  const d = (Math.abs(Math.atan2(Math.sin(p[1] - pk), Math.cos(p[1] - pk))) * 180) / Math.PI;
  return p[0] > 0.08 && d < 30;
}
const hexOf = (c: [number, number, number]): string => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

// ---- the theme ----
export const themeGet = (): Theme => { const t = get(KEYS.theme); return t === 'light' || t === 'dark' ? t : 'auto'; };
export function themeSet(t: Theme): void {
  if (t === 'auto') delete root().dataset.theme; else root().dataset.theme = t;
  put(KEYS.theme, t === 'auto' ? '' : t);
  track('appearance_set', { theme: t });
  // The status bar and Safari's chrome follow theme-color.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    if (!m.dataset.sys) m.dataset.sys = m.content;
    m.content = t === 'auto' ? m.dataset.sys : t === 'dark' ? colorTokens.barDark : colorTokens.barLight;
  });
}

// ---- the accent ----
export const pickedGet = (): string => { const c = rgbOf(get(KEYS.accentCustom) ?? ''); return c ? hexOf(c) : ''; };
export const accentGet = (): Accent => {
  const a = get(KEYS.accent);
  if (a === 'custom') return pickedGet() ? 'custom' : ACCENT_DEFAULT;
  return (ACCENTS as readonly string[]).includes(a ?? '') ? (a as Accent) : ACCENT_DEFAULT;
};
/** A picked color, drawn as picked: the hex for text and fill, its label, and indigo hidden marks beside pink. */
function customApply(hex: string): void {
  const s = root().style;
  s.setProperty('--accent-custom', hex);
  s.setProperty('--accent-custom-on', labelOn(hex));
  if (nearPink(hex)) s.setProperty('--accent-custom-hidden', 'var(--color-accent-indigo-text)');
  else s.removeProperty('--accent-custom-hidden');
}
export function accentSet(a: Accent): void {
  const picked = pickedGet();
  if (a === 'custom' && !picked) a = ACCENT_DEFAULT;
  if (a === 'custom') customApply(picked);
  if (a === ACCENT_DEFAULT) delete root().dataset.accent; else root().dataset.accent = a;
  put(KEYS.accent, a === ACCENT_DEFAULT ? '' : a);
  track('accent_set', { accent: a });
}
/** Stores a color from the well and makes it the accent. False when it is not a color. */
export function pickedSet(hex: string): boolean {
  const c = rgbOf(hex);
  if (!c) return false;
  put(KEYS.accentCustom, hexOf(c));
  accentSet('custom');
  return true;
}

// ---- the smaller looks: a value, or nothing for the default ----
export interface Look { key: string; attr: string; on: string }
export const TILE_BADGE: Look = { key: KEYS.tileBadge, attr: 'data-tile-badge', on: 'on' };
export const PULL_MARK: Look = { key: KEYS.pullMark, attr: 'data-pull-mark', on: 'accent' };
export const lookGet = (l: Look): boolean => get(l.key) === l.on;
export function lookSet(l: Look, on: boolean): void {
  if (on) root().setAttribute(l.attr, l.on); else root().removeAttribute(l.attr);
  put(l.key, on ? l.on : '');
  track('look_set', { look: l.key.replace('hub:', ''), value: on ? l.on : 'default' });
}

// ---- swipe, and the two board choices this page stores and the board screens read ----
// One writer of hub:swipe: the swipe on a post's own store (@humanctl/ui/blocks/post-swipe), which reads the choice
// at each touch, so a pick here reaches an open feed at once.
export type { SwipeKind };
export const swipeGet = (): SwipeKind => swipeKind();
export function swipeSet(k: SwipeKind): void {
  setSwipeKind(k);
  track('swipe_kind_set', { kind: k });
}
export const runAutoGet = (): boolean => get(KEYS.runAuto) === '1';
export function runAutoSet(on: boolean): void {
  put(KEYS.runAuto, on ? '1' : '');
  track('run_auto_set', { auto: on });
}
// Without a cover, a Taste tile can show the first pictures or favor cards rated Love or Like.
// The grid listens for changes to this device setting.
export type BoardTilesShow = 'loves' | 'first';
const BOARD_TILES_KEY = 'humanctl:board-tiles';
const tileSubs = new Set<() => void>();
export const boardTilesGet = (): BoardTilesShow => (get(BOARD_TILES_KEY) === 'first' ? 'first' : 'loves');
export function boardTilesSet(v: BoardTilesShow): void {
  put(BOARD_TILES_KEY, v === 'first' ? 'first' : '');
  for (const f of tileSubs) f();
  track('board_tiles_set', { show: v });
}
export const onBoardTiles = (f: () => void): (() => void) => { tileSubs.add(f); return () => { tileSubs.delete(f); }; };
export const endSealedGet = (): boolean => get(KEYS.endSealed) === '1';
export function endSealedSet(on: boolean): void {
  put(KEYS.endSealed, on ? '1' : '');
  track('end_predictions_set', { sealed: on });
}
