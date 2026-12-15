// Reads the catalog entries (catalog/entries/<item>.tsx) with the TypeScript parser, without running them, so
// the checks and the shot runner see every item, state, frame, forced pseudo-class and device list.
// An entry file holds `const entry: CatalogEntry = { ... }; export default entry;`.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export interface ParsedState {
  id: string;
  title: string;
  frame: string;
  devices?: string[];
  reducedMotion?: boolean;
  force?: { selector: string; pseudo: string[] };
  line: number;
}

export interface ParsedEntry {
  file: string;
  item: string;
  summary: string;
  usage: string;
  props: Array<{ name: string; type: string; description: string }>;
  reference: string[];
  states: ParsedState[];
  line: number;
  /** Fields the parser could not read as literals, for ui:catalog to report. */
  unread: string[];
}

export const NOT_ENTRIES = new Set(['kit.tsx', 'board-scene.tsx', 'index.ts']);

const lineOf = (sf: ts.SourceFile, n: ts.Node): number => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

function text(n: ts.Expression | undefined): string | undefined {
  if (!n) return undefined;
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = text(n.left);
    const b = text(n.right);
    return a !== undefined && b !== undefined ? a + b : undefined;
  }
  return undefined;
}

function prop(o: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const p of o.properties) {
    if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name) return p.initializer;
  }
  return undefined;
}

function strings(n: ts.Expression | undefined): string[] | undefined {
  if (!n || !ts.isArrayLiteralExpression(n)) return undefined;
  const out: string[] = [];
  for (const e of n.elements) {
    const t = text(e);
    if (t === undefined) return undefined;
    out.push(t);
  }
  return out;
}

function entryObject(sf: ts.SourceFile): ts.ObjectLiteralExpression | undefined {
  let exported: string | undefined;
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st) && ts.isIdentifier(st.expression)) exported = st.expression.text;
  }
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.name.text === exported && d.initializer && ts.isObjectLiteralExpression(d.initializer)) return d.initializer;
    }
  }
  return undefined;
}

export function parseEntryFile(file: string, source = readFileSync(file, 'utf8')): ParsedEntry | null {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const o = entryObject(sf);
  if (!o) return null;
  const unread: string[] = [];
  const need = (name: string): string => {
    const t = text(prop(o, name));
    if (t === undefined) unread.push(name);
    return t ?? '';
  };
  const props: ParsedEntry['props'] = [];
  const pa = prop(o, 'props');
  if (pa && ts.isArrayLiteralExpression(pa)) {
    for (const e of pa.elements) {
      if (!ts.isObjectLiteralExpression(e)) continue;
      props.push({ name: text(prop(e, 'name')) ?? '', type: text(prop(e, 'type')) ?? '', description: text(prop(e, 'description')) ?? '' });
    }
  } else unread.push('props');
  const states: ParsedState[] = [];
  const sa = prop(o, 'states');
  if (sa && ts.isArrayLiteralExpression(sa)) {
    for (const e of sa.elements) {
      if (!ts.isObjectLiteralExpression(e)) continue;
      const s: ParsedState = { id: text(prop(e, 'id')) ?? '', title: text(prop(e, 'title')) ?? '', frame: text(prop(e, 'frame')) ?? '', line: lineOf(sf, e) };
      if (!prop(e, 'render')) s.title = s.title || '';
      const dev = strings(prop(e, 'devices'));
      if (dev) s.devices = dev;
      if (prop(e, 'reducedMotion')?.kind === ts.SyntaxKind.TrueKeyword) s.reducedMotion = true;
      const f = prop(e, 'force');
      if (f && ts.isObjectLiteralExpression(f)) s.force = { selector: text(prop(f, 'selector')) ?? '', pseudo: strings(prop(f, 'pseudo')) ?? [] };
      if (!prop(e, 'render')) unread.push(`states[${states.length}].render`);
      states.push(s);
    }
  } else unread.push('states');
  const reference = strings(prop(o, 'reference'));
  if (!reference) unread.push('reference');
  return { file, item: need('item'), summary: need('summary'), usage: need('usage'), props, reference: reference ?? [], states, line: lineOf(sf, o), unread };
}

export function parseEntries(entriesDir: string): ParsedEntry[] {
  return readdirSync(entriesDir)
    .filter((f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !NOT_ENTRIES.has(f))
    .sort()
    .map((f) => parseEntryFile(join(entriesDir, f)))
    .filter((e): e is ParsedEntry => e !== null);
}
