// Each interactive item in scripts/registry-items.ts needs keyboard and focus tests in tests/keys/<item>.keys.ts.
// Additional tests can use <item>.<suffix>.keys.ts. Every test must target an interactive item and call expect,
// expectControl or press in run(). Build the catalog before running node tests/run-keys.ts in a browser.
//
//   node scripts/ui-keys.ts
//   node scripts/ui-keys.ts --selftest

import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { read } from './lib/files.ts';
import { loadItems } from './lib/items.ts';
import { finding, has, report, selftest, type Finding } from './lib/report.ts';
import { lineOf, parse, ts } from './lib/ts-ast.ts';
import { isMain } from './lib/main.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

export const KINDS = ['missing-key-test', 'orphan-key-test', 'wrong-item', 'empty-run'] as const;

const CHECKS = new Set(['expect', 'expectControl', 'press']);

/** The run() of a test file's object literal, or null. */
function runBody(sf: ts.SourceFile): ts.Block | null {
  let found: ts.Block | null = null;
  const visit = (n: ts.Node): void => {
    if (found) return;
    if (ts.isMethodDeclaration(n) && n.name.getText(sf) === 'run' && n.body) found = n.body;
    else if (ts.isPropertyAssignment(n) && n.name.getText(sf) === 'run' && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) {
      const b = n.initializer.body;
      found = ts.isBlock(b) ? b : ts.factory.createBlock([ts.factory.createExpressionStatement(b)]);
    } else ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

function callsACheck(body: ts.Node, sf: ts.SourceFile): boolean {
  let hit = false;
  const visit = (n: ts.Node): void => {
    if (hit) return;
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && CHECKS.has(n.expression.name.getText(sf))) hit = true;
    else ts.forEachChild(n, visit);
  };
  visit(body);
  return hit;
}

export async function check(pkg: string): Promise<Finding[]> {
  const out: Finding[] = [];
  const items = await loadItems(pkg);
  const dir = join(pkg, 'tests', 'keys');
  const tests = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.keys.ts')) : [];
  const itemOf = (f: string): string => f.slice(0, -'.keys.ts'.length).split('.')[0] ?? '';
  for (const i of items) {
    if (i.interactive && !tests.some((f) => itemOf(f) === i.name)) out.push(finding('missing-key-test', join(dir, `${i.name}.keys.ts`), 1, `${i.name} takes focus or input and has no keyboard test`));
  }
  for (const f of tests) {
    const name = itemOf(f);
    const file = join(dir, f);
    const text = read(file);
    const item = items.find((i) => i.name === name);
    if (!item || !item.interactive) out.push(finding('orphan-key-test', file, 1, `${name} is ${item ? 'not marked interactive' : 'not a registry item'}`));
    const m = /item:\s*'([^']+)'/.exec(text);
    if (!m || m[1] !== name) out.push(finding('wrong-item', file, 1, `the test names item ${m?.[1] ?? '(none)'}; the file is for ${name}`));
    const sf = parse(file, text);
    const body = runBody(sf);
    if (!body || body.statements.length === 0) out.push(finding('empty-run', file, body ? lineOf(sf, body) : 1, 'run() is missing or empty; a key test must press keys and check what happened'));
    else if (!callsACheck(body, sf)) out.push(finding('empty-run', file, lineOf(sf, body), 'run() calls none of expect, expectControl or press; it checks nothing'));
  }
  return out;
}

async function main(): Promise<void> {
  if (has('--selftest')) {
    const fx = join(HERE, 'fixtures', 'ui-keys');
    process.exit(await selftest('ui:keys', KINDS, () => check(join(fx, 'bad')), () => check(join(fx, 'clean'))));
  }
  process.exit(report('ui:keys', await check(PKG), PKG));
}

if (isMain(import.meta.url)) void main();
