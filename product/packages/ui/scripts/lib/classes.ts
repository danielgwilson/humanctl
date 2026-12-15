// Finds the Tailwind class candidates a TSX file writes: className attributes, and the arguments of cn(),
// clsx(), twMerge() and cva() (its base string and its variant values, not defaultVariants). A const or a
// Record the expression names in the same file is followed. A word that runs into a `${` hole is left out.

import { lineOf, ts } from './ts-ast.ts';

export interface Candidate {
  cls: string;
  line: number;
}

const CALLS = new Set(['cn', 'clsx', 'twMerge']);

function constInit(sf: ts.SourceFile, name: string): ts.Expression | null {
  let found: ts.Expression | null = null;
  const visit = (n: ts.Node): void => {
    if (found) return;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) found = n.initializer;
    else ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

export function candidates(sf: ts.SourceFile): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<ts.Node>();
  const add = (text: string, line: number, leftOpen: boolean, rightOpen: boolean): void => {
    const words = text.split(/\s+/);
    words.forEach((w, i) => {
      if (!w) return;
      if (i === 0 && leftOpen && !/^\s/.test(text)) return;
      if (i === words.length - 1 && rightOpen && !/\s$/.test(text)) return;
      out.push({ cls: w, line });
    });
  };
  const walk = (e: ts.Node | undefined, inCva = false): void => {
    if (!e || seen.has(e)) return;
    seen.add(e);
    const line = lineOf(sf, e);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) add(e.text, line, false, false);
    else if (ts.isTemplateExpression(e)) {
      add(e.head.text, line, false, true);
      e.templateSpans.forEach((s, i) => add(s.literal.text, line, true, i < e.templateSpans.length - 1));
    } else if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) walk(e.expression, inCva);
    else if (ts.isConditionalExpression(e)) {
      walk(e.whenTrue, inCva);
      walk(e.whenFalse, inCva);
    } else if (ts.isBinaryExpression(e)) {
      const op = e.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) walk(e.right, inCva);
      else if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.PlusToken) {
        walk(e.left, inCva);
        walk(e.right, inCva);
      }
    } else if (ts.isArrayLiteralExpression(e)) e.elements.forEach((x) => walk(x, inCva));
    else if (ts.isObjectLiteralExpression(e)) {
      for (const p of e.properties) {
        if (!ts.isPropertyAssignment(p)) continue;
        const key = p.name.getText(sf).replace(/['"]/g, '');
        if (inCva && (key === 'defaultVariants' || key === 'compoundVariants')) continue;
        walk(p.initializer, inCva);
      }
    } else if (ts.isIdentifier(e)) walk(constInit(sf, e.text) ?? undefined, inCva);
    else if (ts.isElementAccessExpression(e) && ts.isIdentifier(e.expression)) walk(constInit(sf, e.expression.text) ?? undefined, inCva);
    else if (ts.isCallExpression(e)) walkCall(e);
    else if (ts.isJsxExpression(e)) walk(e.expression, inCva);
  };
  const walkCall = (c: ts.CallExpression): void => {
    const name = ts.isIdentifier(c.expression) ? c.expression.text : '';
    if (CALLS.has(name)) c.arguments.forEach((a) => walk(a));
    else if (name === 'cva') {
      walk(c.arguments[0]);
      const cfg = c.arguments[1];
      if (cfg && ts.isObjectLiteralExpression(cfg)) walk(cfg, true);
    }
  };
  const visit = (n: ts.Node): void => {
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'className' && n.initializer) walk(n.initializer);
    else if (ts.isCallExpression(n)) walkCall(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Splits `a:b:[x:y]:util` into variants and the utility, leaving brackets and parentheses whole. */
export function utilityOf(cls: string): string {
  let depth = 0;
  let last = 0;
  for (let i = 0; i < cls.length; i += 1) {
    const ch = cls[i];
    if (ch === '[' || ch === '(') depth += 1;
    else if (ch === ']' || ch === ')') depth -= 1;
    else if (ch === ':' && depth === 0) last = i + 1;
  }
  return cls.slice(last).replace(/^!/, '').replace(/^-/, '');
}
