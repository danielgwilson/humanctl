// Check that each registry item has a matching catalog entry with a summary, usage, reference captures,
// states and prop descriptions. Verify that the documented props match the component.
// Entries are read with the TypeScript parser (scripts/lib/catalog-parse.ts); nothing is run. An interactive
// item (interactive: true in scripts/registry-items.ts) needs a focus state: one that forces focus-visible, or
// whose id says focus. A moving item needs a reduced-motion state (reducedMotion: true). An item moves when
// one of its files has a CSS transition, animation or @keyframes, a transition-* or animate-* class, or an
// import from motion/.
//
//   node scripts/ui-catalog.ts
//   node scripts/ui-catalog.ts --selftest

import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_ENTRIES, parseEntryFile, type ParsedEntry } from './lib/catalog-parse.ts';
import { read } from './lib/files.ts';
import { candidates, utilityOf } from './lib/classes.ts';
import { stripComments } from './lib/css-scan.ts';
import { loadItems } from './lib/items.ts';
import { finding, has, report, selftest, type Finding } from './lib/report.ts';
import { importsOf, parse, resolveRelative, ts, type ItemData } from './lib/ts-ast.ts';
import { isMain } from './lib/main.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

export const KINDS = [
  'missing-entry',
  'orphan-entry',
  'unlisted-entry',
  'missing-field',
  'bad-state',
  'unknown-prop',
  'undocumented-prop',
  'missing-focus-state',
  'missing-reduced-motion-state',
] as const;

const FRAMES = new Set(['column', 'screen', 'inline']);
const DEVICES = new Set(['phone', 'tablet', 'laptop']);
const PSEUDO = new Set(['active', 'hover', 'focus', 'focus-visible']);
const pascal = (name: string): string => name.split('-').map((w) => (w[0] ?? '').toUpperCase() + w.slice(1)).join('');

/** Every property name of every exported `...Props` type in an item's files, and the main one's alone. */
function propsOf(program: ts.Program, src: string, item: ItemData): { all: Set<string>; main: Set<string> | null } {
  const checker = program.getTypeChecker();
  const all = new Set<string>();
  let main: Set<string> | null = null;
  const want = `${pascal(item.name)}Props`;
  for (const f of item.files) {
    if (!/\.(ts|tsx)$/.test(f)) continue;
    const sf = program.getSourceFile(join(src, f));
    if (!sf) continue;
    const sym = checker.getSymbolAtLocation(sf);
    if (!sym) continue;
    for (const ex of checker.getExportsOfModule(sym)) {
      if (!ex.name.endsWith('Props')) continue;
      const target = ex.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ex) : ex;
      const type = checker.getDeclaredTypeOfSymbol(target);
      const props = checker.getPropertiesOfType(type);
      for (const p of props) all.add(p.name);
      // Undocumented means a prop the package itself declares; what Base UI or the DOM adds is not listed.
      const own = props.filter((p) => (p.declarations ?? []).some((d) => d.getSourceFile().fileName.startsWith(src)));
      if (ex.name === want && f === item.files[0]) main = new Set(own.map((p) => p.name));
    }
  }
  return { all, main };
}

function program(src: string, items: readonly ItemData[]): ts.Program {
  const roots = items.flatMap((i) => i.files.filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => join(src, f))).filter((f) => existsSync(f));
  return ts.createProgram(roots, {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  });
}

/** True when one of the item's files moves something (see the header). */
export function moves(src: string, item: ItemData): boolean {
  for (const f of item.files) {
    const file = join(src, f);
    if (!existsSync(file)) continue;
    if (f.endsWith('.css')) {
      const css = stripComments(read(file));
      if (/@keyframes\b/.test(css) || /(^|[\s{;])(transition|animation)(-[a-z-]+)?\s*:/.test(css)) return true;
      continue;
    }
    if (!/\.(ts|tsx)$/.test(f)) continue;
    const sf = parse(file);
    if (candidates(sf).some(({ cls }) => /^(transition|animate)(-|$)/.test(utilityOf(cls)))) return true;
    for (const im of importsOf(sf)) {
      if (!im.spec.startsWith('.')) continue;
      const target = resolveRelative(file, im.spec);
      if (target && /[\\/]motion[\\/](index|presets)\.ts$/.test(target)) return true;
    }
  }
  return false;
}

function checkEntry(e: ParsedEntry, out: Finding[]): void {
  const miss = (what: string): void => {
    out.push(finding('missing-field', e.file, e.line, `${e.item || '(no item)'}: ${what}`));
  };
  for (const u of e.unread) if (!u.startsWith('states[')) miss(`${u} is missing or not a literal`);
  if (!e.summary.trim() && !e.unread.includes('summary')) miss('summary is empty');
  if (!e.usage.trim() && !e.unread.includes('usage')) miss('usage is empty');
  if (!e.props.length && !e.unread.includes('props')) miss('props is empty');
  if (!e.states.length && !e.unread.includes('states')) miss('states is empty');
  for (const p of e.props) if (!p.name || !p.type || !p.description) miss(`prop "${p.name || '?'}" needs a name, a type and a description`);
  const ids = new Set<string>();
  e.states.forEach((s, i) => {
    const bad = (why: string): void => {
      out.push(finding('bad-state', e.file, s.line, `${e.item} state ${s.id || `#${i + 1}`}: ${why}`));
    };
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.id)) bad('id must be kebab-case');
    if (ids.has(s.id)) bad('id is used twice');
    ids.add(s.id);
    if (!s.title) bad('no title');
    if (!FRAMES.has(s.frame)) bad(`frame "${s.frame}" is not column, screen or inline`);
    if (e.unread.includes(`states[${i}].render`)) bad('no render');
    if (s.devices && (!s.devices.length || s.devices.some((d) => !DEVICES.has(d)))) bad(`devices ${JSON.stringify(s.devices)} must be phone, tablet and/or laptop`);
    if (s.force && (!s.force.selector || !s.force.pseudo.length || s.force.pseudo.some((p) => !PSEUDO.has(p)))) bad('force needs a selector and active, hover, focus or focus-visible');
  });
}

export async function check(pkg: string): Promise<Finding[]> {
  const out: Finding[] = [];
  const items = await loadItems(pkg);
  const dir = join(pkg, 'catalog', 'entries');
  const src = join(pkg, 'src');
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !NOT_ENTRIES.has(f)).sort();
  const entries: ParsedEntry[] = [];
  for (const f of files) {
    const e = parseEntryFile(join(dir, f));
    if (!e) out.push(finding('missing-field', join(dir, f), 1, 'no `const entry: CatalogEntry = {...}; export default entry;`'));
    else entries.push(e);
  }
  const index = existsSync(join(dir, 'index.ts')) ? read(join(dir, 'index.ts')) : '';
  const byItem = new Map<string, ParsedEntry>();
  for (const e of entries) {
    checkEntry(e, out);
    const base = e.file.slice(dir.length + 1).replace(/\.tsx?$/, '');
    if (!new RegExp(`from '\\./${base}'`).test(index)) out.push(finding('unlisted-entry', e.file, 1, `catalog/entries/index.ts does not import ./${base}`));
    if (!items.some((i) => i.name === e.item)) out.push(finding('orphan-entry', e.file, e.line, `"${e.item}" is not a registry item`));
    if (byItem.has(e.item)) out.push(finding('orphan-entry', e.file, e.line, `a second entry for ${e.item}`));
    byItem.set(e.item, e);
  }
  const prog = program(src, items);
  for (const item of items) {
    const e = byItem.get(item.name);
    if (!e) {
      out.push(finding('missing-entry', join(dir, `${item.name}.tsx`), 1, `item ${item.name} has no catalog entry`));
      continue;
    }
    if (item.interactive && !e.states.some((s) => s.id.includes('focus') || Boolean(s.force?.pseudo.includes('focus-visible')))) {
      out.push(finding('missing-focus-state', e.file, e.line, `${item.name} takes focus and no state shows it: add one that forces focus-visible`));
    }
    if (moves(src, item) && !e.states.some((s) => s.reducedMotion)) {
      out.push(finding('missing-reduced-motion-state', e.file, e.line, `${item.name} moves and no state renders it with reduced motion: add one with reducedMotion: true`));
    }
    if (item.type === 'registry:lib' || item.type === 'registry:theme') continue;
    const { all, main } = propsOf(prog, src, item);
    const documented = new Set(e.props.map((p) => p.name));
    for (const p of e.props) if (!all.has(p.name)) out.push(finding('unknown-prop', e.file, e.line, `${item.name} documents "${p.name}", which none of its Props types has`));
    if (main) for (const n of main) if (!documented.has(n)) out.push(finding('undocumented-prop', e.file, e.line, `${item.name} takes "${n}" and the entry does not document it`));
  }
  return out;
}

async function main(): Promise<void> {
  if (has('--selftest')) {
    const fx = join(HERE, 'fixtures', 'ui-catalog');
    process.exit(await selftest('ui:catalog', KINDS, () => check(join(fx, 'bad')), () => check(join(fx, 'clean'))));
  }
  process.exit(report('ui:catalog', await check(PKG), PKG));
}

if (isMain(import.meta.url)) void main();
