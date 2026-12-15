// Reads src/tokens/tokens.css (a copy of the tokens contract) into maps the
// generator and the checks share. The file has four kinds of block: the light
// values on :root, the dark values under the prefers-color-scheme query and
// again under :root[data-theme="dark"], and one block per accent.

import { readFileSync } from 'node:fs';

export interface TokenSet {
  /** Every custom property set on :root, in file order, with its light value. */
  light: Map<string, string>;
  /** The properties the dark blocks override, with their dark value. */
  dark: Map<string, string>;
  /** The dark block under the media query, kept apart so the checks can compare it with the forced one. */
  darkMedia: Map<string, string>;
  /** Accent name to the properties its block sets. */
  accents: Map<string, Map<string, string>>;
  /** Every property name declared anywhere in the file. */
  all: Set<string>;
}

const DECL = /(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g;

function decls(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of body.matchAll(DECL)) {
    const name = m[1];
    const value = m[2];
    if (name !== undefined && value !== undefined) out.set(name, value.trim());
  }
  return out;
}

/** The body of the first `{ ... }` block that starts at or after `from`, with nested braces counted. */
function blockAt(css: string, from: number): { body: string; end: number } {
  const open = css.indexOf('{', from);
  if (open < 0) throw new Error(`no block after offset ${from}`);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    const c = css[i];
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return { body: css.slice(open + 1, i), end: i + 1 };
    }
  }
  throw new Error(`unclosed block at offset ${open}`);
}

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function parseTokens(css: string): TokenSet {
  const src = stripComments(css);
  const rootAt = src.search(/(^|\n):root\s*\{/);
  if (rootAt < 0) throw new Error('a token file has no :root block');
  const light = decls(blockAt(src, rootAt).body);
  // A file with no dark values (additions.css may have none) has empty dark maps.
  const mediaAt = src.indexOf('@media (prefers-color-scheme: dark)');
  const media = mediaAt < 0 ? '' : blockAt(src, mediaAt).body;
  const darkMedia = media ? decls(blockAt(media, media.indexOf(':root')).body) : new Map<string, string>();
  const forcedAt = src.indexOf(':root[data-theme="dark"]');
  const dark = forcedAt < 0 ? new Map<string, string>() : decls(blockAt(src, forcedAt).body);
  const accents = new Map<string, Map<string, string>>();
  for (const m of src.matchAll(/:root\[data-accent="([a-z]+)"\]/g)) {
    const name = m[1];
    if (name !== undefined && m.index !== undefined) accents.set(name, decls(blockAt(src, m.index).body));
  }
  const all = new Set<string>([...light.keys(), ...dark.keys(), ...darkMedia.keys()]);
  for (const a of accents.values()) for (const k of a.keys()) all.add(k);
  return { light, dark, darkMedia, accents, all };
}

/** Two token files as one set; a name in both is an error, so a value lives in one file. */
export function merge(a: TokenSet, b: TokenSet): TokenSet {
  for (const n of b.light.keys()) if (a.light.has(n)) throw new Error(`${n} is set in two token files`);
  const accents = new Map(a.accents);
  for (const [k, v] of b.accents) accents.set(k, new Map([...(accents.get(k) ?? new Map<string, string>()), ...v]));
  return {
    light: new Map([...a.light, ...b.light]),
    dark: new Map([...a.dark, ...b.dark]),
    darkMedia: new Map([...a.darkMedia, ...b.darkMedia]),
    accents,
    all: new Set([...a.all, ...b.all]),
  };
}

export function readTokens(path: string): TokenSet {
  return parseTokens(readFileSync(path, 'utf8'));
}

/** A duration token in milliseconds, or null when the value is not a plain ms or s length. */
export function ms(value: string): number | null {
  const m = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(value.trim());
  if (!m || m[1] === undefined) return null;
  return m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]);
}

/** A cubic-bezier token as its four numbers, or null. */
export function bezier(value: string): [number, number, number, number] | null {
  const m = /^cubic-bezier\(([^)]*)\)$/.exec(value.trim());
  if (!m || m[1] === undefined) return null;
  const n = m[1].split(',').map((s) => Number(s.trim()));
  if (n.length !== 4 || n.some((x) => !Number.isFinite(x))) return null;
  return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 0];
}

export function px(value: string): number | null {
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  return m && m[1] !== undefined ? Number(m[1]) : null;
}
