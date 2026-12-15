// Small file helpers for the checks: walking a tree, reading text, line numbers.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', '.catalog-dist', '.shots-new', 'dist', '.git']);

/** Every file under `dir` whose name passes `keep`, depth first, sorted. Missing dirs give an empty list. */
export function walk(dir: string, keep: (path: string) => boolean = () => true): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, keep));
    else if (keep(p)) out.push(p);
  }
  return out;
}

export const read = (p: string): string => readFileSync(p, 'utf8');

/** The 1-based line of character offset `at` in `text`. */
export function lineAt(text: string, at: number): number {
  let n = 1;
  for (let i = 0; i < at && i < text.length; i += 1) if (text.charCodeAt(i) === 10) n += 1;
  return n;
}

export const isTs = (p: string): boolean => /\.(ts|tsx)$/.test(p) && !p.endsWith('.d.ts');
export const isCss = (p: string): boolean => p.endsWith('.css');
