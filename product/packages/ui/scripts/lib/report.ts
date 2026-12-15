// Findings, their printing, and the --selftest harness every ui check shares.
// A finding prints as one line: `<kind> <file>:<line> <detail>`. A check exits 1 when it has any.

import { relative } from 'node:path';

export interface Finding {
  kind: string;
  file: string;
  line: number;
  detail: string;
}

export function finding(kind: string, file: string, line: number, detail: string): Finding {
  return { kind, file, line, detail };
}

/** Drops findings that repeat one already in the list. */
export function unique(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const k = `${f.kind}|${f.file}|${f.line}|${f.detail}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Prints findings with paths relative to `base`, then a summary line. Returns the exit code. */
export function report(label: string, findings: Finding[], base: string): number {
  const sorted = unique(findings).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.kind.localeCompare(b.kind));
  for (const f of sorted) console.log(`${f.kind} ${relative(base, f.file) || f.file}:${f.line} ${f.detail}`);
  if (!sorted.length) {
    console.log(`${label}: 0 findings`);
    return 0;
  }
  const counts = new Map<string, number>();
  for (const f of sorted) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  console.log(`${label}: ${sorted.length} finding${sorted.length === 1 ? '' : 's'} (${[...counts].map(([k, n]) => `${k} ${n}`).join(', ')})`);
  return 1;
}

/**
 * Runs a check on a bad fixture and a clean one. Every kind in `kinds` must fire on the bad fixture,
 * and the clean fixture must have no findings. Returns the exit code.
 */
export async function selftest(label: string, kinds: readonly string[], bad: () => Promise<Finding[]> | Finding[], clean: () => Promise<Finding[]> | Finding[]): Promise<number> {
  const b = await bad();
  const fired = new Set(b.map((f) => f.kind));
  const missing = kinds.filter((k) => !fired.has(k));
  const unknown = [...fired].filter((k) => !kinds.includes(k));
  const c = await clean();
  let ok = true;
  if (missing.length) {
    ok = false;
    console.log(`${label} selftest: these kinds did not fire on the bad fixture: ${missing.join(', ')}`);
  }
  if (unknown.length) {
    ok = false;
    console.log(`${label} selftest: kinds fired that the check does not declare: ${unknown.join(', ')}`);
  }
  if (c.length) {
    ok = false;
    console.log(`${label} selftest: the clean fixture has ${c.length} findings:`);
    for (const f of c) console.log(`  ${f.kind} ${f.file}:${f.line} ${f.detail}`);
  }
  console.log(`${label} selftest: ${ok ? 'pass' : 'FAIL'} (${kinds.length} kinds, ${b.length} findings on the bad fixture, ${c.length} on the clean one)`);
  return ok ? 0 : 1;
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export const has = (flag: string): boolean => process.argv.includes(flag);
