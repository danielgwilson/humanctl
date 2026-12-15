// ui-affected: the catalog items a change can alter, so a branch or a queued PR renders only those in ui:shots,
// ui:layout and the key tests. A full run still goes before every deploy.
//
//   node scripts/ui-affected.ts FILE...             paths from the repo root (git diff --name-only) or from here
//   node scripts/ui-affected.ts --base origin/main  what this checkout changed since its merge-base with the ref,
//                                                   committed, staged, unstaged or untracked
//   --why                                           also print, to stderr, which file pulled in each item
//   node scripts/ui-affected.ts --selftest
//
// Prints `all`, `none`, or the items comma-separated (for --item). An item is in when its catalog entry, a file the
// entry imports (followed through src/, fixtures, kit and pictures, with each module's same-named .css), its
// approved shots or its key test changed. Everything is in when a shared part changed: tokens, motion, styles.css,
// the catalog's shell or fonts, the shot, layout or key runners, or the package's dependencies.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_ENTRIES, parseEntryFile } from './lib/catalog-parse.ts';
import { isMain } from './lib/main.ts';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** This package's path from the repo root. */
const FROM_ROOT = 'product/packages/ui/';

/** Package-relative paths that every shot, layout or key result depends on. */
const SHARED: RegExp[] = [
  /^src\/tokens\//,
  /^src\/motion\//,
  /^src\/styles\.css$/,
  /^catalog\/(app\.tsx|main\.tsx|catalog\.css|index\.html|vite\.config\.ts|types\.ts|env\.d\.ts)$/,
  /^catalog\/fonts\//,
  /^scripts\/ui-shots\.ts$/,
  /^scripts\/lib\//,
  /^tests\/layout\.ts$/,
  /^tests\/run-keys\.ts$/,
  /^tests\/keys\/lib\.ts$/,
  /^package\.json$/,
];
/** Repo-root paths outside this package that every result depends on: Node's version, the app's dependencies and
 * shared configs, and the runners in product/scripts. */
const SHARED_OUTSIDE = /^(\.nvmrc|product\/\.nvmrc|product\/package(-lock)?\.json|product\/tsconfig\.base\.json|product\/vitest\.(config|workspace)\.[cm]?[jt]s|product\/scripts\/.*)$/;

const IMPORT = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url|@import\s+(?:url\()?['"]([^'"]+)['"]/g;
const EXTS = ['', '.ts', '.tsx', '.css', '/index.ts', '/index.tsx'];

/** A package-relative import target, or null for a bare package outside this one. */
function resolveImport(from: string, spec: string): string | null {
  const clean = spec.replace(/[?#].*$/, '');
  let base: string;
  if (clean.startsWith('.')) base = normalize(join(dirname(from), clean));
  else if (clean.startsWith('@humanctl/ui/')) base = join('src', clean.slice('@humanctl/ui/'.length));
  else return null;
  for (const ext of EXTS) {
    const p = base + ext;
    if (existsSync(join(PKG, p)) && !p.endsWith('/')) {
      try { readdirSync(join(PKG, p)); continue; } catch { return p; }
    }
  }
  return null;
}

/** Every package-relative file an entry reaches: its imports, followed, plus each module's same-named .css. */
export function closure(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    const css = f.replace(/\.(tsx?)$/, '.css');
    if (css !== f && existsSync(join(PKG, css))) todo.push(css);
    if (!/\.(tsx?|css)$/.test(f)) continue;
    const src = readFileSync(join(PKG, f), 'utf8');
    for (const m of src.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5];
      if (!spec) continue;
      const to = resolveImport(f, spec);
      if (to && !seen.has(to)) todo.push(to);
    }
  }
  return seen;
}

export interface Affected {
  all: boolean;
  items: string[];
  why: Map<string, string>;
}

/** The items the given changed files can alter. Paths are repo-root or package-relative. */
export function affected(changed: string[]): Affected {
  const why = new Map<string, string>();
  const rel: string[] = [];
  for (const raw of changed) {
    const p = raw.replace(/^\.\//, '');
    if (SHARED_OUTSIDE.test(p)) return { all: true, items: [], why: new Map([['*', p]]) };
    if (p.startsWith(FROM_ROOT)) rel.push(p.slice(FROM_ROOT.length));
    else if (/^(src|catalog|scripts|tests|shots)\//.test(p)) rel.push(p);   // given from this package
  }
  for (const p of rel) if (SHARED.some((r) => r.test(p))) return { all: true, items: [], why: new Map([['*', p]]) };
  const changedSet = new Set(rel);
  const add = (item: string, file: string): void => { if (!why.has(item)) why.set(item, file); };
  for (const p of rel) {
    const shot = /^shots\/([^/]+)\//.exec(p);
    if (shot?.[1]) add(shot[1], p);
    if (/^tests\/keys\/.+\.keys\.ts$/.test(p) && existsSync(join(PKG, p))) {
      const item = /\bitem:\s*['"]([^'"]+)['"]/.exec(readFileSync(join(PKG, p), 'utf8'))?.[1];
      if (item) add(item, p);
    }
  }
  const dir = join(PKG, 'catalog/entries');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.tsx') && !NOT_ENTRIES.has(x)).sort()) {
    const entry = `catalog/entries/${f}`;
    const parsed = parseEntryFile(join(dir, f));
    if (!parsed) continue;
    for (const dep of closure(entry)) if (changedSet.has(dep)) { add(parsed.item, dep); break; }
  }
  return { all: false, items: [...why.keys()].sort(), why };
}

/** Files this checkout changed since its merge-base with ref: committed, staged, unstaged and untracked. */
export function changedSince(ref: string, cwd = PKG): string[] {
  const git = (...a: string[]): string => execFileSync('git', a, { cwd, encoding: 'utf8' });
  const root = git('rev-parse', '--show-toplevel').trim();
  const base = git('merge-base', ref, 'HEAD').trim();
  const diff = execFileSync('git', ['diff', '--name-only', base], { cwd: root, encoding: 'utf8' });
  const untracked = execFileSync('git', ['ls-files', '-o', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
  return [...new Set(`${diff}\n${untracked}`.split('\n').filter(Boolean))];
}

function selftest(): void {
  const failures: string[] = [];
  const expect = (label: string, got: Affected, want: { all?: boolean; has?: string[]; not?: string[]; none?: boolean }): void => {
    if (want.all !== undefined && got.all !== want.all) failures.push(`${label}: all ${String(got.all)}`);
    for (const i of want.has ?? []) if (!got.items.includes(i)) failures.push(`${label}: missing ${i} (got ${got.items.join(',') || 'none'})`);
    for (const i of want.not ?? []) if (got.items.includes(i)) failures.push(`${label}: has ${i}`);
    if (want.none && got.items.length) failures.push(`${label}: expected none, got ${got.items.join(',')}`);
  };
  expect('tokens', affected(['product/packages/ui/src/tokens/tokens.css']), { all: true });
  expect('motion', affected(['product/packages/ui/src/motion/presets.ts']), { all: true });
  expect('lockfile', affected(['product/package-lock.json']), { all: true });
  expect('node version', affected(['.nvmrc']), { all: true });
  expect('app runner', affected(['product/scripts/test-parallel.ts']), { all: true });
  expect('shot runner', affected(['product/packages/ui/scripts/ui-shots.ts']), { all: true });
  expect('an entry', affected(['product/packages/ui/catalog/entries/board-card.tsx']), { all: false, has: ['board-card'], not: ['post-card'] });
  expect('a block css', affected(['product/packages/ui/src/blocks/board-card.css']), { all: false, has: ['board-card'], not: ['post-card'] });
  expect('a shot', affected(['product/packages/ui/shots/post-card/default.phone.light.png']), { has: ['post-card'] });
  expect('a key test', affected(['product/packages/ui/tests/keys/board-card.keys.ts']), { has: ['board-card'] });
  expect('a fixture', affected(['product/packages/ui/catalog/fixtures/board.ts']), { has: ['board-card'] });
  expect('another package', affected(['product/apps/server/src/main.ts', 'docs/x.md']), { all: false, none: true });
  // A primitive that blocks are built on reaches the blocks' entries through their imports.
  const button = affected(['product/packages/ui/src/primitives/button.tsx']);
  expect('a primitive', button, { has: ['button'] });
  if (button.items.length < 2) failures.push(`a primitive: only ${button.items.join(',')}; its users' entries were not reached`);
  for (const f of failures) console.log(`selftest ${f}`);
  console.log(`ui:affected --selftest: ${failures.length ? `${failures.length} failures` : 'pass'}`);
  process.exit(failures.length ? 1 : 0);
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--selftest')) return selftest();
  const bi = argv.indexOf('--base');
  const files = bi >= 0 ? changedSince(argv[bi + 1] ?? 'origin/main') : argv.filter((a) => !a.startsWith('--'));
  const r = affected(files);
  if (argv.includes('--why')) {
    for (const [item, file] of r.why) process.stderr.write(`${item}: ${file}\n`);
  }
  console.log(r.all ? 'all' : r.items.length ? r.items.join(',') : 'none');
}

if (isMain(import.meta.url)) main();
