// Keep screens on registry components and enforce the import order between layers.
//
// In apps/web and packages/board (scanned when present): no import of a visual package (Base UI, motion,
// lucide, cva, clsx, tailwind-merge, sonner, cmdk, vaul, Radix, shadcn), no deep import into @humanctl/ui,
// no intrinsic JSX, no className or style, no dangerouslySetInnerHTML, no CSS file or CSS import other than
// @humanctl/ui/styles.css, and no native button, dialog or table. Also no className or style passed another
// way (a spread object carrying them, createElement or jsx() with them), no .jsx file and no .js file with
// JSX, and no literal color or size handed to a registry part (a hex or rgb() string on any prop, a named
// color on a color prop, a CSS length string, or a number on a size prop such as size, width or gap).
// A string literal anywhere in their non-test code that holds a hex, rgb(), hsl() or px length is flagged too
// (string-literal-color): the value comes from @humanctl/ui/tokens/values. apps/web/index.html is not scanned; its
// theme-color values are literals checked by apps/server/test/manifest.test.ts.
// In packages/ui/src: imports follow the layer direction (tokens < motion, icons, lib < primitives < ios <
// blocks), only motion/ imports the motion package, only primitives/ and ios/ import Base UI, and nothing
// imports an app, packages/db, packages/board, or runtime code from packages/api.
//
// In packages/ui/src/blocks: no native button, input, select or textarea (a button is a Pressable; <a> is out of
// scope). Sites not yet converted sit on scripts/block-native-baseline.json, which only shrinks: a count above
// the baseline is a finding, and so is a count below it (lower the number).
//
// registry-dom-reach: in apps/web/src and packages/board/src, a querySelector, querySelectorAll, closest or matches
// string with `data-slot` or a class defined in packages/ui/src/**/*.css. Today's sites are counted per file in
// scripts/dom-reach-baseline.json. A file over its count fails, and so does a count above the actual number (the
// list only shrinks: lower the number in the same change that removes a site).
//
//   node scripts/ui-owner.ts                  check app/ (two levels up)
//   node scripts/ui-owner.ts --root <dir>     check another app root (dir/apps/web, dir/packages/board, dir/packages/ui)
//   node scripts/ui-owner.ts --selftest

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCss, isTs, read, walk } from './lib/files.ts';
import { classNames, colorLiteral, pxLiterals } from './lib/css-scan.ts';
import { loadItems } from './lib/items.ts';
import { arg, finding, has, report, selftest, type Finding } from './lib/report.ts';
import { importsOf, layerOf, lineOf, packageOf, parse, resolveRelative, toPosix, ts, type ItemData, type Layer } from './lib/ts-ast.ts';
import { isMain } from './lib/main.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

export const KINDS = [
  'forbidden-import',
  'deep-import',
  'intrinsic-jsx',
  'class-or-style',
  'inner-html',
  'app-css',
  'native-element',
  'layer-direction',
  'motion-import',
  'base-ui-import',
  'reverse-dependency',
  'spread-class-or-style',
  'create-element-style',
  'jsx-file',
  'literal-prop',
  'block-native-control',
  'registry-dom-reach',
  'string-literal-color',
] as const;

const isJs = (p: string): boolean => /\.(jsx|js|mjs)$/.test(p);
const CREATE = new Set(['createElement', 'jsx', 'jsxs', '_jsx', '_jsxs', 'jsxDEV']);
const SIZE_PROP = /^(size|width|height|minWidth|maxWidth|minHeight|maxHeight|radius|gap|padding\w*|margin\w*|fontSize|lineHeight|letterSpacing|top|left|right|bottom|inset|thickness|strokeWidth|borderWidth)$/;
const COLOR_PROP = /(color|colour|fill|stroke|background|tint|ink|shadow)$/i;
const LENGTH = /^-?\d*\.?\d+(px|rem|em|pt|vh|vw|dvh|%)$/;

/** True when an object literal sets className or style. */
function carriesStyle(o: ts.ObjectLiteralExpression, sf: ts.SourceFile): string | null {
  for (const p of o.properties) {
    if (!(ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p))) continue;
    const k = p.name.getText(sf).replace(/['"]/g, '');
    if (k === 'className' || k === 'style') return k;
  }
  return null;
}

function constObject(sf: ts.SourceFile, name: string): ts.ObjectLiteralExpression | null {
  let found: ts.ObjectLiteralExpression | null = null;
  const visit = (n: ts.Node): void => {
    if (found) return;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) {
      let e: ts.Expression = n.initializer;
      while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
      if (ts.isObjectLiteralExpression(e)) found = e;
    } else ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/** Local names bound to an import from @humanctl/ui. */
function uiNames(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !st.moduleSpecifier.text.startsWith('@humanctl/ui')) continue;
    const c = st.importClause;
    if (!c) continue;
    if (c.name) out.add(c.name.text);
    if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) out.add(e.name.text);
  }
  return out;
}

/** A literal color or size on a registry part's prop, or null. */
function literalProp(name: string, init: ts.JsxAttributeValue | undefined): string | null {
  if (!init) return null;
  let e: ts.Expression | undefined;
  if (ts.isStringLiteral(init)) e = init;
  else if (ts.isJsxExpression(init)) e = init.expression;
  if (!e) return null;
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
    const t = e.text.trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(t) || /^(rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/i.test(t)) return `"${t}"`;
    if (COLOR_PROP.test(name) && colorLiteral(t) === t.toLowerCase()) return `"${t}"`;
    if (LENGTH.test(t) && !/^0(px|rem|em|pt|vh|vw|dvh|%)?$/.test(t)) return `"${t}"`;
    return null;
  }
  if (SIZE_PROP.test(name) && (ts.isNumericLiteral(e) || (ts.isPrefixUnaryExpression(e) && ts.isNumericLiteral(e.operand)))) return e.getText();
  return null;
}

const TEST_FILE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec|selftest)\.[cm]?[jt]sx?$/;
const HEX_ONLY = /^#[0-9a-fA-F]{3,8}$/;

/** A color or px length held by a string literal, or null. Only whole-value colors count for hex, so '#' in prose passes. */
function stringLiteralColor(text: string): string | null {
  const t = text.trim();
  if (HEX_ONLY.test(t)) return t;
  if (/(^|[^\w-])(rgba?|hsla?)\(/i.test(t)) return colorLiteral(t);
  const px = pxLiterals(t);
  return px[0] ?? null;
}

const FORBIDDEN = ['@base-ui/react', 'motion', 'framer-motion', 'lucide-react', 'class-variance-authority', 'clsx', 'tailwind-merge', 'sonner', 'cmdk', 'vaul', 'radix-ui', 'shadcn'];
const NATIVE = new Set(['button', 'dialog', 'table']);
const CONTROLS = new Set(['button', 'input', 'select', 'textarea']);
const LEAF = /^@humanctl\/ui\/(tokens|motion|icons|lib|primitives|ios|blocks)\/[a-z0-9-]+$/;

/** Layers that each part of the UI package may import. */
const ALLOWED: Record<Layer, readonly Layer[]> = {
  tokens: ['tokens'],
  motion: ['tokens', 'motion'],
  icons: ['tokens', 'icons'],
  lib: ['tokens', 'lib'],
  primitives: ['tokens', 'motion', 'icons', 'lib', 'primitives'],
  ios: ['tokens', 'motion', 'icons', 'lib', 'primitives', 'ios'],
  blocks: ['tokens', 'motion', 'icons', 'lib', 'primitives', 'ios', 'blocks'],
};

const forbidden = (spec: string): boolean => {
  if (spec.startsWith('@radix-ui/')) return true;
  return FORBIDDEN.some((p) => spec === p || spec.startsWith(`${p}/`));
};

function reverse(spec: string, from: string, typeOnly: boolean): string | null {
  const target = spec.startsWith('.') ? toPosix(resolve(dirname(from), spec)) : spec;
  if (/(^|\/)apps\//.test(target) || /^@humanctl\/(web|server|cli)(\/|$)/.test(spec)) return 'an app';
  if (/(^|\/)packages\/db(\/|$)/.test(target) || /^@humanctl\/db(\/|$)/.test(spec)) return 'packages/db';
  if (/(^|\/)packages\/board(\/|$)/.test(target) || /^@humanctl\/board(\/|$)/.test(spec)) return 'packages/board';
  if (!typeOnly && (/(^|\/)packages\/api(\/|$)/.test(target) || /^@humanctl\/api(\/|$)/.test(spec))) return 'runtime code from packages/api';
  return null;
}

/** A screen-side tree: apps/web or packages/board. */
function checkApp(dir: string): Finding[] {
  const out: Finding[] = [];
  for (const file of walk(dir, (p) => isTs(p) || isCss(p) || isJs(p))) {
    if (isCss(file)) {
      out.push(finding('app-css', file, 1, 'a CSS file outside @humanctl/ui; styles come from registry items'));
      continue;
    }
    const sf = parse(file);
    const parts = uiNames(sf);
    if (isJs(file)) {
      let jsx = file.endsWith('.jsx');
      const find = (n: ts.Node): void => {
        if (jsx) return;
        if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) jsx = true;
        else ts.forEachChild(n, find);
      };
      find(sf);
      if (jsx) out.push(finding('jsx-file', file, 1, 'JSX in a .jsx or .js file; screens are TypeScript (.tsx) so the checks and the types see them'));
    }
    for (const im of importsOf(sf)) {
      if (forbidden(im.spec)) out.push(finding('forbidden-import', file, im.line, `"${im.spec}" is drawn by registry items; import the item instead`));
      if (im.spec.endsWith('.css') && im.spec !== '@humanctl/ui/styles.css') out.push(finding('app-css', file, im.line, `"${im.spec}": the only stylesheet an app imports is @humanctl/ui/styles.css`));
      else if (im.spec.startsWith('@humanctl/ui') && im.spec !== '@humanctl/ui/styles.css' && !LEAF.test(im.spec)) out.push(finding('deep-import', file, im.line, `"${im.spec}" is not a leaf export @humanctl/ui/<layer>/<name>`));
      else if (im.spec.startsWith('.') && /(^|\/)packages\/ui(\/|$)/.test(toPosix(resolve(dirname(file), im.spec)))) out.push(finding('deep-import', file, im.line, `"${im.spec}" reaches into packages/ui by path`));
    }
    const visit = (node: ts.Node): void => {
      if (!TEST_FILE.test(toPosix(file)) && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !ts.isImportDeclaration(node.parent) && !ts.isExportDeclaration(node.parent)) {
        const lit = stringLiteralColor(node.text);
        if (lit) out.push(finding('string-literal-color', file, lineOf(sf, node), `"${node.text}" in code; take ${lit.startsWith('#') || lit.includes('(') ? 'the color' : 'the length'} from @humanctl/ui/tokens/values`));
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName;
        const line = lineOf(sf, node);
        if (ts.isIdentifier(tag) && /^[a-z]/.test(tag.text)) {
          out.push(finding('intrinsic-jsx', file, line, `<${tag.text}> in a screen; compose registry items`));
          if (NATIVE.has(tag.text)) out.push(finding('native-element', file, line, `a native <${tag.text}>`));
        } else if (ts.isPropertyAccessExpression(tag) && NATIVE.has(tag.name.text)) {
          out.push(finding('native-element', file, line, `a native ${tag.getText(sf)}`));
        }
        for (const a of node.attributes.properties) {
          if (ts.isJsxSpreadAttribute(a)) {
            let e: ts.Expression = a.expression;
            while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression;
            const obj = ts.isObjectLiteralExpression(e) ? e : ts.isIdentifier(e) ? constObject(sf, e.text) : null;
            const key = obj ? carriesStyle(obj, sf) : null;
            if (key) out.push(finding('spread-class-or-style', file, lineOf(sf, a), `a spread on <${tag.getText(sf)}> carries ${key}; a screen passes data, not styles`));
            continue;
          }
          if (!ts.isJsxAttribute(a)) continue;
          const name = a.name.getText(sf);
          if (ts.isIdentifier(tag) && parts.has(tag.text)) {
            const lit = literalProp(name, a.initializer);
            if (lit) out.push(finding('literal-prop', file, lineOf(sf, a), `${name}=${lit} on <${tag.text}>; registry parts take tokens' roles, not literal colors or sizes`));
          }
          if (name === 'className' || name === 'style') out.push(finding('class-or-style', file, lineOf(sf, a), `${name} on <${tag.getText(sf)}>; a screen passes data, not styles`));
          if (name === 'dangerouslySetInnerHTML') out.push(finding('inner-html', file, lineOf(sf, a), 'dangerouslySetInnerHTML; agent HTML renders only in the sandbox frame'));
          if (name === 'role' && a.initializer && ts.isStringLiteral(a.initializer) && a.initializer.text === 'dialog') out.push(finding('native-element', file, lineOf(sf, a), 'role="dialog"; overlays are sheets or pushed screens'));
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
        const propsArg = node.arguments[1];
        if (CREATE.has(name) && propsArg) {
          let e: ts.Expression = propsArg;
          while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression;
          const obj = ts.isObjectLiteralExpression(e) ? e : ts.isIdentifier(e) ? constObject(sf, e.text) : null;
          const key = obj ? carriesStyle(obj, sf) : null;
          if (key) out.push(finding('create-element-style', file, lineOf(sf, node), `${name}() with ${key}; a screen passes data, not styles`));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

/** The registry's own source: layer direction and who may import what. */
function checkPackage(src: string, items: readonly ItemData[]): Finding[] {
  const out: Finding[] = [];
  for (const file of walk(src, isTs)) {
    const from = layerOf(src, file, items);
    if (!from) continue;
    const sf = parse(file);
    for (const im of importsOf(sf)) {
      const pkg = packageOf(im.spec);
      if (pkg === 'motion' && from !== 'motion') out.push(finding('motion-import', file, im.line, `"${im.spec}" outside motion/; import the presets and re-exports from motion/ instead`));
      if (pkg === '@base-ui/react' && from !== 'primitives' && from !== 'ios') out.push(finding('base-ui-import', file, im.line, `"${im.spec}" in ${from}/; Base UI is imported in primitives/ and ios/ only`));
      const why = reverse(im.spec, file, im.typeOnly);
      if (why) out.push(finding('reverse-dependency', file, im.line, `"${im.spec}" imports ${why}`));
      if (!im.spec.startsWith('.')) continue;
      const target = resolveRelative(file, im.spec);
      if (!target || !target.startsWith(src)) continue;
      const to = layerOf(src, target, items);
      if (to && !ALLOWED[from].includes(to)) out.push(finding('layer-direction', file, im.line, `${from}/ imports ${to}/ ("${im.spec}"); ${from} may import ${ALLOWED[from].join(', ')}`));
    }
  }
  return out;
}

/** Native controls in blocks/, against scripts/block-native-baseline.json ({ "<file under blocks/>": { "<tag>": count } }). */
function checkBlockControls(pkg: string): Finding[] {
  const blocks = join(pkg, 'src', 'blocks');
  const basePath = join(pkg, 'scripts', 'block-native-baseline.json');
  const base: Record<string, Record<string, number>> = existsSync(basePath) ? (JSON.parse(readFileSync(basePath, 'utf8')) as Record<string, Record<string, number>>) : {};
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const file of walk(blocks, isTs)) {
    const rel = toPosix(relative(blocks, file));
    const sf = parse(file);
    const sites = new Map<string, number[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName;
        if (ts.isIdentifier(tag) && CONTROLS.has(tag.text)) sites.set(tag.text, [...(sites.get(tag.text) ?? []), lineOf(sf, node)]);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    for (const tag of CONTROLS) {
      const lines = sites.get(tag) ?? [];
      const allowed = base[rel]?.[tag] ?? 0;
      if (allowed) seen.add(`${rel}:${tag}`);
      const hint = tag === 'button' ? 'use Pressable from primitives/pressable' : 'add it to scripts/block-native-baseline.json only with a reason in the PR';
      for (const line of lines.slice(allowed)) out.push(finding('block-native-control', file, line, `a native <${tag}> in a block; ${hint}`));
      if (lines.length < allowed) out.push(finding('block-native-control', file, 1, `scripts/block-native-baseline.json lists ${allowed} <${tag}> here, the file has ${lines.length}; lower the number (the baseline only shrinks)`));
    }
  }
  for (const [rel, tags] of Object.entries(base)) for (const tag of Object.keys(tags)) if (!seen.has(`${rel}:${tag}`) && (tags[tag] ?? 0) > 0) out.push(finding('block-native-control', join(blocks, rel), 1, `scripts/block-native-baseline.json lists <${tag}> in ${rel}, which has none; remove the entry`));
  return out;
}

const REACH = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches']);
const BASELINE = 'dom-reach-baseline.json';

/** Class names the registry's stylesheets define. */
function registryClasses(src: string): Set<string> {
  const out = new Set<string>();
  for (const f of walk(src, isCss)) for (const c of classNames(read(f))) out.add(c);
  return out;
}

/** The string a selector argument spells, following a const string of the same file; null when it is not static. */
function selectorText(e: ts.Expression, sf: ts.SourceFile): string | null {
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map((s) => `\u0000${s.literal.text}`).join('');
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e)) return selectorText(e.expression, sf);
  if (ts.isIdentifier(e)) {
    for (const st of sf.statements) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === e.text && d.initializer) return selectorText(d.initializer, sf);
    }
  }
  return null;
}

/** Every reach into registry markup in one screen-side file. */
function reachSites(file: string, classes: ReadonlySet<string>): Finding[] {
  const sf = parse(file);
  const out: Finding[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && REACH.has(n.expression.name.text) && n.arguments[0]) {
      const sel = selectorText(n.arguments[0], sf);
      if (sel !== null) {
        const hit = sel.includes('data-slot') ? 'data-slot' : [...sel.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1] ?? '').find((c) => classes.has(c));
        if (hit) out.push(finding('registry-dom-reach', file, lineOf(sf, n), `${n.expression.name.text}() selects registry markup by ${hit === 'data-slot' ? 'data-slot' : `class .${hit}`}; have the block export a ref or handle, or take a prop`));
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Sites per file against the baseline: a file over its count fails, and a count above the actual number fails. */
function checkReach(appRoot: string, pkg: string): Finding[] {
  const baseFile = join(pkg, 'scripts', BASELINE);
  const base: Record<string, number> = existsSync(baseFile) ? (JSON.parse(readFileSync(baseFile, 'utf8')) as Record<string, number>) : {};
  const classes = registryClasses(join(pkg, 'src'));
  const out: Finding[] = [];
  const actual = new Map<string, number>();
  for (const dir of [join(appRoot, 'apps', 'web', 'src'), join(appRoot, 'packages', 'board', 'src')]) {
    for (const file of walk(dir, (p) => isTs(p))) {
      const sites = reachSites(file, classes);
      if (!sites.length) continue;
      const key = toPosix(file.slice(appRoot.length + 1));
      actual.set(key, sites.length);
      const allowed = base[key] ?? 0;
      if (sites.length > allowed) for (const s of sites.slice(allowed)) out.push({ ...s, detail: `${s.detail} (${sites.length} in this file, baseline ${allowed})` });
    }
  }
  for (const [key, n] of Object.entries(base)) {
    const have = actual.get(key) ?? 0;
    if (n > have) out.push(finding('registry-dom-reach', join(appRoot, key), 1, `baseline says ${n}, found ${have}; lower it in scripts/${BASELINE} (the list only shrinks)`));
  }
  return out;
}

export async function check(appRoot: string): Promise<Finding[]> {
  const pkg = join(appRoot, 'packages', 'ui');
  const items = await loadItems(pkg);
  return [...checkApp(join(appRoot, 'apps', 'web')), ...checkApp(join(appRoot, 'packages', 'board')), ...checkPackage(join(pkg, 'src'), items), ...checkBlockControls(pkg), ...checkReach(appRoot, pkg)];
}

async function main(): Promise<void> {
  if (has('--selftest')) {
    const fx = join(HERE, 'fixtures', 'ui-owner');
    process.exit(await selftest('ui:owner', KINDS, () => check(join(fx, 'bad')), () => check(join(fx, 'clean'))));
  }
  const root = resolve(arg('--root') ?? resolve(PKG, '..', '..'));
  process.exit(report('ui:owner', await check(root), root));
}

if (isMain(import.meta.url)) void main();
