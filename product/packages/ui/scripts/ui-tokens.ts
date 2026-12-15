// Check that registry components use shared color, size and motion values.
//
// Outside src/tokens/: no color literal (hex, rgb(), hsl(), a named color; transparent, currentColor and
// inherit are fine), no px literal in CSS other than 0 and a 1 px hairline (terms inside calc(), clamp(),
// min() and max() are not counted), no length in rem, em, pt or a viewport or container unit (exactly 100 of
// a viewport or container unit, 100dvh or 100cqw, fills the box and is allowed; terms inside calc(), clamp(),
// min() and max() are not counted), no px breakpoint in an @media query (use @variant). In TSX: no px in any
// string (multi-value strings too), no number for a style property React suffixes with px, and no length in
// rem, em, pt or a viewport unit. Outside src/tokens/ and src/motion/: no literal duration or timing function
// in a CSS transition or animation, no duration in a TSX string ("0.3s", "200ms"), no motion option object
// with a literal duration, ease, stiffness, damping, mass or bounce (use motion/ presets), and no literal
// z-index. additions.css is frozen: every name it declares is on scripts/additions-allowed.json, the list length equals scripts/additions-ceiling.json, and every
// name on the list is declared. In class strings: no arbitrary value ([...]), no z-N, duration-N or delay-N, no width
// utility (border-N, ring-N, outline-N) off the spacing scale, no palette utility (bg-red-500), and every
// class must build with the package's own theme (a typo or an off-scale p-13 builds nothing). opacity-N is
// allowed: an opacity is not a color, size or motion token in the contract.
// In blocks/*.css and ios/*.css: no [data-slot="x"] selector for an item other than the file's own (x is the file
// name, or starts with it and a dash); a restyle of another item breaks when its markup changes. The ones that
// exist are counted per file and slot in scripts/cross-item-baseline.json, which can only shrink: a count above
// it is cross-item-selector, a count below it is cross-item-stale.
// Everywhere in src/: every var(--x) is declared (tokens.css, additions.css, the shadcn bridge, or set by a
// part's own CSS or style), a shadcn variable a part reads has a bridge entry, the two dark blocks of each
// token file agree, and theme.css and values.ts are what build-theme.ts writes.
//
// additions.css may not add a size, space or radius name whose px value a contract token of those three families
// already has: scripts/additions-duplicates-baseline.json lists today's names and can only shrink (a name not on
// it fails, and so does a listed name that is no longer a duplicate).
//
//   node scripts/ui-tokens.ts              check src/
//   node scripts/ui-tokens.ts --selftest

import { compile } from '@tailwindcss/node';
import { existsSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { themeCss, valuesTs } from './build-theme.ts';
import { candidates, utilityOf } from './lib/classes.ts';
import { classNames, colorLiteral, declarations, declaredProps, mediaPreludes, motionLiterals, pxLiterals, stripComments, unitLiterals, varRefs } from './lib/css-scan.ts';
import { isCss, isTs, lineAt, read, walk } from './lib/files.ts';
import { finding, has, report, selftest, type Finding } from './lib/report.ts';
import { lineOf, parse, ts } from './lib/ts-ast.ts';
import { merge, parseTokens, type TokenSet } from './lib/tokens.ts';
import { isMain } from './lib/main.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

export const KINDS = [
  'color-literal',
  'px-literal',
  'motion-literal',
  'z-literal',
  'arbitrary-value',
  'numeric-utility',
  'palette-utility',
  'unknown-class',
  'undeclared-var',
  'bridge-missing',
  'dark-mismatch',
  'stale-theme',
  'unit-literal',
  'style-number',
  'time-literal',
  'motion-option',
  'additions-unlisted',
  'additions-stale',
  'additions-duplicate',
  'cross-item-selector',
  'cross-item-stale',
  'additions-ceiling',
] as const;

const SHADCN = new Set([
  'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'primary', 'primary-foreground',
  'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'destructive', 'border', 'input',
  'ring', 'radius', 'chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'sidebar', 'sidebar-foreground', 'sidebar-primary',
  'sidebar-primary-foreground', 'sidebar-accent', 'sidebar-accent-foreground', 'sidebar-border', 'sidebar-ring',
]);
const PALETTE = /^(bg|text|border(-[trblxyse])?|ring|ring-offset|fill|stroke|from|via|to|outline|shadow|inset-shadow|decoration|accent|caret|divide|placeholder)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(\/\d+)?$|^(bg|text|border|fill|stroke|ring|outline)-(black|white)(\/\d+)?$/;
const WIDTH = /^(border(-[trblxyse])?|ring|ring-offset|outline|outline-offset|divide-[xy]|stroke)-(\d+(\.\d+)?)$/;
/** Set at runtime: Tailwind's own, Base UI's drawer, Base UI's menu positioner (--transform-origin), and a picked accent color (tokens.css, data-accent="custom"). */
const RUNTIME_PREFIXES = ['--tw-', '--drawer-', '--nested-drawers', '--transform-origin', '--accent-custom'];

interface Ctx {
  src: string;
  tokens: TokenSet;
  declared: Set<string>;
  bridge: { root: Set<string>; theme: Set<string> };
  cssClasses: Set<string>;
  spacing: Set<number>;
  out: Finding[];
}

const inDir = (src: string, file: string, dir: string): boolean => relative(src, file).split(sep)[0] === dir;

function tokenSets(src: string): { tokens: TokenSet; base: TokenSet; additions: TokenSet | null } {
  const base = parseTokens(read(join(src, 'tokens', 'tokens.css')));
  const addPath = join(src, 'tokens', 'additions.css');
  const additions = existsSync(addPath) ? parseTokens(read(addPath)) : null;
  return { tokens: additions ? merge(base, additions) : base, base, additions };
}

function checkDark(file: string, t: TokenSet, out: Finding[]): void {
  const text = read(file);
  const names = new Set([...t.dark.keys(), ...t.darkMedia.keys()]);
  for (const n of names) {
    const a = t.darkMedia.get(n);
    const b = t.dark.get(n);
    const line = lineAt(text, Math.max(0, text.indexOf(`${n}:`)));
    if (a === undefined || b === undefined) out.push(finding('dark-mismatch', file, line, `${n} is in one dark block only (${a === undefined ? 'forced' : 'system'}); the two must match`));
    else if (a !== b) out.push(finding('dark-mismatch', file, line, `${n} is ${a} under prefers-color-scheme and ${b} under data-theme="dark"`));
    if (!t.light.has(n)) out.push(finding('dark-mismatch', file, line, `${n} has a dark value and no light one`));
  }
}

function checkVars(ctx: Ctx, file: string, text: string): void {
  for (const r of varRefs(text)) {
    const n = r.name;
    if (ctx.declared.has(n) || RUNTIME_PREFIXES.some((p) => n.startsWith(p))) continue;
    const bare = n.slice(2);
    if (SHADCN.has(bare)) ctx.out.push(finding('bridge-missing', file, lineAt(text, r.at), `${n} is a shadcn variable with no entry in tokens/shadcn-bridge.css`));
    else ctx.out.push(finding('undeclared-var', file, lineAt(text, r.at), `var(${n}) is declared nowhere: not a token, not set by a part`));
  }
}

function checkCss(ctx: Ctx, file: string): void {
  const text = read(file);
  checkVars(ctx, file, stripComments(text));
  if (inDir(ctx.src, file, 'tokens')) return;
  const motionOk = inDir(ctx.src, file, 'motion');
  for (const m of mediaPreludes(text)) {
    for (const px of pxLiterals(m.text)) ctx.out.push(finding('px-literal', file, m.line, `@media with ${px}; use @variant tablet, wide or panel`));
  }
  for (const d of declarations(text)) {
    const c = colorLiteral(d.prop === 'content' ? '' : d.value);
    if (c) ctx.out.push(finding('color-literal', file, d.line, `${d.prop}: ${c}; use a color token`));
    for (const px of pxLiterals(d.value)) ctx.out.push(finding('px-literal', file, d.line, `${d.prop}: ${px}; use a size or space token`));
    for (const u of unitLiterals(d.value)) ctx.out.push(finding('unit-literal', file, d.line, `${d.prop}: ${u}; use a size or space token`));
    if (!motionOk) {
      for (const m of motionLiterals(d.prop, d.value)) ctx.out.push(finding('motion-literal', file, d.line, `${d.prop}: ${m}; use a motion token or a motion/ utility`));
      if (d.prop === 'z-index' && /^-?\d+$/.test(d.value.trim()) && d.value.trim() !== '0') ctx.out.push(finding('z-literal', file, d.line, `z-index: ${d.value.trim()}; use a z token`));
    }
  }
}

const COLOR_ATTRS = new Set(['fill', 'stroke', 'color', 'stopColor', 'floodColor']);
/** Style properties React writes without a unit (react-dom's isUnitlessNumber); any other number gets px. */
const UNITLESS = new Set([
  'animationIterationCount', 'aspectRatio', 'borderImageOutset', 'borderImageSlice', 'borderImageWidth', 'boxFlex', 'boxFlexGroup',
  'boxOrdinalGroup', 'columnCount', 'columns', 'flex', 'flexGrow', 'flexPositive', 'flexShrink', 'flexNegative', 'flexOrder', 'gridArea',
  'gridRow', 'gridRowEnd', 'gridRowSpan', 'gridRowStart', 'gridColumn', 'gridColumnEnd', 'gridColumnSpan', 'gridColumnStart', 'fontWeight',
  'lineClamp', 'lineHeight', 'opacity', 'order', 'orphans', 'scale', 'tabSize', 'widows', 'zIndex', 'zoom', 'fillOpacity', 'floodOpacity',
  'stopOpacity', 'strokeDasharray', 'strokeDashoffset', 'strokeMiterlimit', 'strokeOpacity', 'strokeWidth',
]);
/** Keys that make an object literal a motion option (a transition for the motion package). */
const MOTION_KEYS = new Set(['duration', 'ease', 'stiffness', 'damping', 'mass', 'bounce', 'visualDuration', 'delay', 'restDelta', 'restSpeed']);
const PX_IN_STRING = /(^|[^\w.-])(-?\d*\.?\d+)px\b/g;
const UNIT_IN_STRING = /(^|[^\w.-])(-?\d*\.?\d+)(rem|em|pt|vh|vw|dvh|svh|lvh|dvw|svw|lvw|vmin|vmax|cqw|cqh)\b/g;
const TIME_IN_STRING = /(^|[\s(,])(\d*\.?\d+)(ms|s)(?=$|[\s,);])/g;

/** True when an object literal is a React style object: style={{...}}, `as CSSProperties`, or typed CSSProperties. */
function isStyleObject(n: ts.ObjectLiteralExpression, sf: ts.SourceFile): boolean {
  let p: ts.Node = n.parent;
  while (ts.isParenthesizedExpression(p)) p = p.parent;
  if ((ts.isAsExpression(p) || ts.isSatisfiesExpression(p)) && /CSSProperties/.test(p.type.getText(sf))) return true;
  if (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent) && p.parent.name.getText(sf) === 'style') return true;
  if (ts.isVariableDeclaration(p) && p.type && /CSSProperties/.test(p.type.getText(sf))) return true;
  return false;
}

function literalValue(e: ts.Expression): boolean {
  if (ts.isNumericLiteral(e) || ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return true;
  if (ts.isPrefixUnaryExpression(e) && ts.isNumericLiteral(e.operand)) return true;
  if (ts.isArrayLiteralExpression(e)) return e.elements.length > 0 && e.elements.every((x) => literalValue(x));
  if (ts.isAsExpression(e)) return literalValue(e.expression);
  return false;
}
const COLOR_STYLE = /^(color|background|backgroundColor|borderColor|fill|stroke|outlineColor|caretColor|textDecorationColor)$/;

function checkTsLiterals(ctx: Ctx, file: string, sf: ts.SourceFile): void {
  const motionOk = inDir(ctx.src, file, 'motion');
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    const line = (): number => lineOf(sf, n);
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
      const t = n.text;
      if (/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t.trim()) || /\b(rgba?|hsla?)\(/.test(t)) {
        ctx.out.push(finding('color-literal', file, line(), `"${t.slice(0, 40)}"; use a color token`));
      }
      if (!motionOk && /\b(cubic-bezier|steps)\(/.test(t)) ctx.out.push(finding('motion-literal', file, line(), `"${t.slice(0, 40)}"; durations and curves live in motion/`));
      if (!motionOk) for (const m of t.matchAll(TIME_IN_STRING)) if (Number(m[2]) !== 0) ctx.out.push(finding('time-literal', file, line(), `"${m[2] ?? ''}${m[3] ?? ''}" in "${t.slice(0, 40)}"; durations live in motion/`));
      for (const m of t.matchAll(PX_IN_STRING)) {
        const px = `${m[2] ?? ''}px`;
        if (!['0px', '1px', '-1px', '-0px'].includes(px)) ctx.out.push(finding('px-literal', file, line(), `"${px}" in "${t.slice(0, 40)}"; use a size or space token`));
      }
      for (const m of t.matchAll(UNIT_IN_STRING)) {
        const n = Number(m[2]);
        if (n !== 0 && !(n === 100 && !['rem', 'em', 'pt'].includes(m[3] ?? ''))) ctx.out.push(finding('unit-literal', file, line(), `"${m[2] ?? ''}${m[3] ?? ''}" in "${t.slice(0, 40)}"; use a size or space token`));
      }
    }
    if (ts.isJsxAttribute(n) && COLOR_ATTRS.has(n.name.getText(sf)) && n.initializer && ts.isStringLiteral(n.initializer)) {
      const c = colorLiteral(n.initializer.text);
      if (c) ctx.out.push(finding('color-literal', file, line(), `${n.name.getText(sf)}="${n.initializer.text}"; use currentColor or a token`));
    }
    if (ts.isPropertyAssignment(n)) {
      const key = n.name.getText(sf).replace(/['"]/g, '');
      if (COLOR_STYLE.test(key) && ts.isStringLiteral(n.initializer) && !/[#(]/.test(n.initializer.text)) {
        const c = colorLiteral(n.initializer.text);
        if (c) ctx.out.push(finding('color-literal', file, line(), `${key}: "${n.initializer.text}"; use a color token`));
      }
      if (!motionOk && key === 'zIndex' && ts.isNumericLiteral(n.initializer)) ctx.out.push(finding('z-literal', file, line(), `zIndex: ${n.initializer.text}; use a z token`));
      const num = ts.isNumericLiteral(n.initializer) ? n.initializer.text : ts.isPrefixUnaryExpression(n.initializer) && ts.isNumericLiteral(n.initializer.operand) ? `-${n.initializer.operand.text}` : null;
      if (num !== null && Number(num) !== 0 && !key.startsWith('--') && !UNITLESS.has(key) && ts.isObjectLiteralExpression(n.parent) && isStyleObject(n.parent, sf)) {
        ctx.out.push(finding('style-number', file, line(), `${key}: ${num} renders as ${num}px; use a size or space token through a custom property`));
      }
    }
    if (!motionOk && ts.isObjectLiteralExpression(n)) {
      const keys = n.properties.filter(ts.isPropertyAssignment).map((p) => ({ p, key: p.name.getText(sf).replace(/['"]/g, '') }));
      const typed = keys.some(({ key, p }) => key === 'type' && ts.isStringLiteral(p.initializer) && ['spring', 'tween', 'inertia', 'keyframes'].includes(p.initializer.text));
      const motionKeys = keys.filter(({ key }) => MOTION_KEYS.has(key));
      if (typed || motionKeys.some(({ key }) => key !== 'delay')) {
        for (const { p, key } of motionKeys) {
          if (literalValue(p.initializer)) ctx.out.push(finding('motion-option', file, lineOf(sf, p), `${key}: ${p.initializer.getText(sf).slice(0, 30)}; motion options come from motion/ presets`));
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

async function checkClasses(ctx: Ctx, files: string[]): Promise<void> {
  const compiler = await compile(read(join(ctx.src, 'styles.css')), { base: ctx.src, onDependency: () => {} });
  let size = compiler.build([]).length;
  const valid = new Map<string, boolean>();
  const ok = (cls: string): boolean => {
    const known = valid.get(cls);
    if (known !== undefined) return known;
    const css = compiler.build([cls]);
    const grew = css.length > size;
    size = css.length;
    valid.set(cls, grew);
    return grew;
  };
  for (const file of files) {
    if (inDir(ctx.src, file, 'tokens')) continue;
    const sf = parse(file);
    for (const { cls, line } of candidates(sf)) {
      const util = utilityOf(cls);
      if (cls.includes('[')) {
        ctx.out.push(finding('arbitrary-value', file, line, `${cls}; arbitrary values bypass the tokens`));
        continue;
      }
      for (const m of cls.matchAll(/\((--[\w-]+)\)/g)) {
        const n = m[1] ?? '';
        if (!ctx.declared.has(n) && !RUNTIME_PREFIXES.some((p) => n.startsWith(p))) ctx.out.push(finding('undeclared-var', file, line, `${cls} reads ${n}, which is declared nowhere`));
      }
      if (/^z-\d+$/.test(util)) {
        ctx.out.push(finding('z-literal', file, line, `${cls}; use z-(--z-<name>)`));
        continue;
      }
      if (/^(duration|delay)-\d+$/.test(util) || /^ease-(linear|in|out|in-out)$/.test(util)) {
        ctx.out.push(finding('numeric-utility', file, line, `${cls}; use a motion/ utility`));
        continue;
      }
      const w = WIDTH.exec(util);
      if (w && !ctx.spacing.has(Number(w[3])) && Number(w[3]) > 1) {
        ctx.out.push(finding('numeric-utility', file, line, `${cls}: ${w[3]} px is off the spacing scale`));
        continue;
      }
      if (PALETTE.test(util)) {
        ctx.out.push(finding('palette-utility', file, line, `${cls}; Tailwind's palette is not ours, use a color token`));
        continue;
      }
      const shad = /^(bg|text|border|ring|outline|fill|stroke|from|via|to|divide|placeholder|caret|accent|decoration|shadow)-([a-z0-9-]+?)(\/\d+)?$/.exec(util);
      if (shad && SHADCN.has(shad[2] ?? '') && !(ctx.bridge.root.has(`--${shad[2] ?? ''}`) && ctx.bridge.theme.has(`--color-${shad[2] ?? ''}`))) {
        ctx.out.push(finding('bridge-missing', file, line, `${cls} reads the shadcn variable --${shad[2] ?? ''}, which has no bridge entry`));
        continue;
      }
      if (ctx.cssClasses.has(cls)) continue;
      if (!ok(cls)) ctx.out.push(finding('unknown-class', file, line, `${cls} builds nothing with the package theme`));
    }
  }
}

function styleKeys(file: string): Set<string> {
  const sf = parse(file);
  const out = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAssignment(n) && (ts.isStringLiteral(n.name) || ts.isNoSubstitutionTemplateLiteral(n.name)) && n.name.text.startsWith('--')) out.add(n.name.text);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'setProperty') {
      const a = n.arguments[0];
      if (a && ts.isStringLiteral(a) && a.text.startsWith('--')) out.add(a.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** additions.css is frozen to the names on scripts/additions-allowed.json (beside src/, in the package). */
function checkAdditionsList(src: string, additions: TokenSet | null, out: Finding[]): void {
  const addPath = join(src, 'tokens', 'additions.css');
  const listPath = join(dirname(src), 'scripts', 'additions-allowed.json');
  let allowed: string[] = [];
  if (existsSync(listPath)) {
    const parsed: unknown = JSON.parse(read(listPath));
    if (Array.isArray(parsed)) allowed = parsed.filter((x): x is string => typeof x === 'string');
  }
  const declaredHere = additions ? additions.all : new Set<string>();
  const text = existsSync(addPath) ? read(addPath) : '';
  const allow = new Set(allowed);
  for (const n of declaredHere) {
    if (!allow.has(n)) out.push(finding('additions-unlisted', addPath, lineAt(text, Math.max(0, text.indexOf(`${n}:`))), `${n} is not on scripts/additions-allowed.json; a new value goes through the tokens contract, or onto the list in its own reviewed change`));
  }
  const listText = existsSync(listPath) ? read(listPath) : '';
  for (const n of allowed) {
    if (!declaredHere.has(n)) out.push(finding('additions-stale', listPath, lineAt(listText, Math.max(0, listText.indexOf(`"${n}"`))), `${n} is on the list and no longer declared in additions.css; drop it from the list`));
  }
  const ceilingPath = join(dirname(src), 'scripts', 'additions-ceiling.json');
  if (!existsSync(ceilingPath)) {
    out.push(finding('additions-ceiling', ceilingPath, 1, 'scripts/additions-ceiling.json is missing; it holds {"names": N}, the length of the allowed list'));
    return;
  }
  const parsedCeiling: unknown = JSON.parse(read(ceilingPath));
  const ceiling = typeof parsedCeiling === 'object' && parsedCeiling !== null && 'names' in parsedCeiling ? (parsedCeiling as { names: unknown }).names : null;
  if (typeof ceiling !== 'number' || !Number.isInteger(ceiling)) {
    out.push(finding('additions-ceiling', ceilingPath, 1, 'scripts/additions-ceiling.json must be {"names": <integer>}'));
  } else if (allowed.length > ceiling) {
    out.push(finding('additions-ceiling', listPath, 1, `the allowed list has ${allowed.length} names, above the ceiling of ${ceiling}; remove a name, or raise scripts/additions-ceiling.json in a reviewed edit`));
  } else if (allowed.length < ceiling) {
    out.push(finding('additions-ceiling', ceilingPath, 1, `the allowed list has ${allowed.length} names, below the ceiling of ${ceiling}; lower the ceiling to ${allowed.length} in the same change`));
  }
}

const PX_FAMILY = /^--(size|space|radius)-/;
const PX_VALUE = /^-?\d*\.?\d+px$/;

/** Names in additions.css whose px value a contract size, space or radius token already has. */
function additionsDuplicates(base: TokenSet, additions: TokenSet): Map<string, string> {
  const contract = new Map<string, string>();
  for (const [n, v] of base.light) if (PX_FAMILY.test(n) && PX_VALUE.test(v) && !contract.has(v)) contract.set(v, n);
  const out = new Map<string, string>();
  for (const [n, v] of additions.light) {
    const twin = contract.get(v);
    if (PX_FAMILY.test(n) && twin !== undefined) out.set(n, twin);
  }
  return out;
}

/** An additions name that repeats a contract px value must be on scripts/additions-duplicates-baseline.json, and the list only shrinks. */
function checkAdditionsDuplicates(src: string, base: TokenSet, additions: TokenSet | null, out: Finding[]): void {
  const addPath = join(src, 'tokens', 'additions.css');
  const listPath = join(dirname(src), 'scripts', 'additions-duplicates-baseline.json');
  let listed: string[] = [];
  if (existsSync(listPath)) {
    const parsed: unknown = JSON.parse(read(listPath));
    if (Array.isArray(parsed)) listed = parsed.filter((x): x is string => typeof x === 'string');
  }
  const dups = additions ? additionsDuplicates(base, additions) : new Map<string, string>();
  const text = existsSync(addPath) ? read(addPath) : '';
  const known = new Set(listed);
  for (const [n, twin] of dups) {
    if (!known.has(n)) out.push(finding('additions-duplicate', addPath, lineAt(text, Math.max(0, text.indexOf(`${n}:`))), `${n} repeats ${twin} (${additions?.light.get(n) ?? ''}); use ${twin}, or name the role in tokens.css`));
  }
  const listText = existsSync(listPath) ? read(listPath) : '';
  for (const n of listed) {
    if (!dups.has(n)) out.push(finding('additions-duplicate', listPath, lineAt(listText, Math.max(0, listText.indexOf(`"${n}"`))), `${n} is on the baseline and no longer repeats a contract value; drop it from the list`));
  }
}

/** scripts/cross-item-baseline.json: { "blocks/x.css": { "slot": count } }. */
function crossItemBaseline(listPath: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!existsSync(listPath)) return out;
  const parsed: unknown = JSON.parse(read(listPath));
  if (typeof parsed !== 'object' || parsed === null) return out;
  for (const [file, slots] of Object.entries(parsed)) {
    if (typeof slots !== 'object' || slots === null) continue;
    for (const [slot, n] of Object.entries(slots)) if (typeof n === 'number') out.set(`${file}|${slot}`, n);
  }
  return out;
}

function checkCrossItem(src: string, cssFiles: string[], out: Finding[]): void {
  const listPath = join(dirname(src), 'scripts', 'cross-item-baseline.json');
  const base = crossItemBaseline(listPath);
  const seen = new Map<string, { n: number; lines: number[] }>();
  for (const file of cssFiles) {
    const dir = relative(src, file).split(sep)[0];
    if (dir !== 'blocks' && dir !== 'ios') continue;
    const own = basename(file, '.css');
    const text = stripComments(read(file));
    for (const m of text.matchAll(/\[data-slot\s*=\s*["']?([\w-]+)["']?\s*\]/g)) {
      const slot = m[1] ?? '';
      if (slot === own || slot.startsWith(`${own}-`)) continue;
      const key = `${dir}/${basename(file)}|${slot}`;
      const e = seen.get(key) ?? { n: 0, lines: [] };
      e.n += 1;
      e.lines.push(lineAt(text, m.index ?? 0));
      seen.set(key, e);
    }
  }
  for (const [key, e] of seen) {
    const [rel = '', slot = ''] = key.split('|');
    const allowed = base.get(key) ?? 0;
    if (e.n > allowed) {
      for (const line of e.lines.slice(allowed)) out.push(finding('cross-item-selector', join(src, rel), line, `[data-slot="${slot}"] is another item's; give that item a variant or a prop (baseline allows ${allowed})`));
    }
  }
  const listText = existsSync(listPath) ? read(listPath) : '';
  for (const [key, n] of base) {
    const have = seen.get(key)?.n ?? 0;
    if (have < n) {
      const [rel = '', slot = ''] = key.split('|');
      out.push(finding('cross-item-stale', listPath, lineAt(listText, Math.max(0, listText.indexOf(`"${slot}"`))), `${rel} has ${have} of [data-slot="${slot}"], the baseline says ${n}; lower it`));
    }
  }
}

export async function check(src: string): Promise<Finding[]> {
  const out: Finding[] = [];
  const { tokens, base, additions } = tokenSets(src);
  checkAdditionsList(src, additions, out);
  checkAdditionsDuplicates(src, base, additions, out);
  const tsFiles = walk(src, isTs);
  const cssFiles = walk(src, isCss);
  const bridgeFile = join(src, 'tokens', 'shadcn-bridge.css');
  const bridgeText = existsSync(bridgeFile) ? read(bridgeFile) : '';
  const bridge = {
    root: declaredProps(bridgeText),
    theme: new Set([...stripComments(bridgeText).matchAll(/(--color-[\w-]+)\s*:/g)].map((m) => m[1] ?? '')),
  };
  const declared = new Set<string>(tokens.all);
  for (const f of cssFiles) if (!f.endsWith(`${sep}theme.css`)) for (const n of declaredProps(read(f))) declared.add(n);
  for (const f of tsFiles) for (const n of styleKeys(f)) declared.add(n);
  const cssClasses = new Set<string>();
  for (const f of cssFiles) if (!inDir(src, f, 'tokens') || f.endsWith('utilities.css')) for (const c of classNames(read(f))) cssClasses.add(c);
  // Utilities that Tailwind builds from @utility rules are classes too; keep them out of the plain-class set.
  for (const f of cssFiles) for (const m of read(f).matchAll(/@utility\s+([\w-]+)/g)) cssClasses.delete(m[1] ?? '');
  const spacing = new Set<number>([0, 1]);
  for (const [n, v] of tokens.light) if (n.startsWith('--space-scale-')) spacing.add(Number(v.replace('px', '')));
  const ctx: Ctx = { src, tokens, declared, bridge, cssClasses, spacing, out };

  checkDark(join(src, 'tokens', 'tokens.css'), base, out);
  if (additions) checkDark(join(src, 'tokens', 'additions.css'), additions, out);
  for (const [file, body] of [[join(src, 'tokens', 'theme.css'), themeCss(tokens)], [join(src, 'tokens', 'values.ts'), valuesTs(tokens)]] as const) {
    if (!existsSync(file) || read(file) !== body) out.push(finding('stale-theme', file, 1, 'differs from what scripts/build-theme.ts writes; run node scripts/build-theme.ts'));
  }
  for (const f of cssFiles) checkCss(ctx, f);
  checkCrossItem(src, cssFiles, out);
  for (const f of tsFiles) {
    if (inDir(src, f, 'tokens')) continue;
    const text = read(f);
    checkVars(ctx, f, text);
    checkTsLiterals(ctx, f, parse(f, text));
  }
  await checkClasses(ctx, tsFiles);
  return out;
}

async function main(): Promise<void> {
  if (has('--selftest')) {
    const fx = join(HERE, 'fixtures', 'ui-tokens');
    process.exit(await selftest('ui:tokens', KINDS, () => check(join(fx, 'bad', 'src')), () => check(join(fx, 'clean', 'src'))));
  }
  process.exit(report('ui:tokens', await check(join(PKG, 'src')), PKG));
}

if (isMain(import.meta.url)) void main();
