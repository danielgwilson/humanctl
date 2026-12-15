// TypeScript parsing helpers the checks share: a file's imports, and the registry layer a file sits in.

import { existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { read } from './files.ts';

export { ts };

export function parse(path: string, text: string = read(path)): ts.SourceFile {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : /\.(jsx|js|mjs)$/.test(path) ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

export const lineOf = (sf: ts.SourceFile, node: ts.Node): number => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

export interface Import {
  spec: string;
  /** Only types come in: `import type`, or every named binding is `type`. */
  typeOnly: boolean;
  line: number;
}

export function importsOf(sf: ts.SourceFile): Import[] {
  const out: Import[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      const named = c?.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements : undefined;
      const typeOnly = Boolean(c && (c.isTypeOnly || (!c.name && named && named.length > 0 && named.every((e) => e.isTypeOnly))));
      out.push({ spec: node.moduleSpecifier.text, typeOnly, line: lineOf(sf, node) });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const named = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : undefined;
      const typeOnly = node.isTypeOnly || Boolean(named && named.length > 0 && named.every((e) => e.isTypeOnly));
      out.push({ spec: node.moduleSpecifier.text, typeOnly, line: lineOf(sf, node) });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const a = node.arguments[0];
      if (a && ts.isStringLiteral(a)) out.push({ spec: a.text, typeOnly: false, line: lineOf(sf, node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** The package a bare specifier names: "@base-ui/react/button" is "@base-ui/react", "motion/react" is "motion". */
export function packageOf(spec: string): string | null {
  if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) return null;
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? null);
}

const EXTS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

/** The file a relative specifier points at, or null when none exists. */
export function resolveRelative(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const e of EXTS) {
    const p = base + e;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

export type Layer = 'tokens' | 'motion' | 'icons' | 'lib' | 'primitives' | 'ios' | 'blocks';
export const LAYERS: readonly Layer[] = ['tokens', 'motion', 'icons', 'lib', 'primitives', 'ios', 'blocks'];

export interface ItemData {
  name: string;
  type: string;
  layer: Layer;
  title: string;
  description: string;
  files: string[];
  interactive?: boolean;
  upstream?: { name: string; version: string };
}

/** The layer a file under `src` belongs to: its item's, else its top folder's. */
export function layerOf(src: string, file: string, items: readonly ItemData[]): Layer | null {
  const rel = relative(src, file).split(sep).join('/');
  const item = items.find((i) => i.files.includes(rel));
  if (item) return item.layer;
  const top = rel.split('/')[0];
  return (LAYERS as readonly string[]).includes(top ?? '') ? (top as Layer) : null;
}

export const toPosix = (p: string): string => p.split(sep).join('/');
export { join };
