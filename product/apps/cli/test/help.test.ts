// The top-level help names every flag a command's own usage comment lists, so the help cannot drift from the commands.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { HELP } from '../src/run.ts';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/commands');

/** The `--flag` names on the `// humanctl ...` usage lines (and their indented continuations) at the top of a file. */
function usageFlags(file: string): string[] {
  const flags = new Set<string>();
  let inUsage = false;
  for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split('\n')) {
    if (!line.startsWith('//')) break;
    if (/^\/\/\s+(humanctl\b)/.test(line)) inUsage = true;
    else if (!/^\/\/\s{2,}\S/.test(line)) inUsage = false;
    if (!inUsage) continue;
    for (const m of line.matchAll(/--[a-z][a-z-]*/g)) flags.add(m[0]);
  }
  return [...flags];
}

describe('humanctl help', () => {
  it('lists the feed follow filters and notices flags on the feed line', () => {
    const feedLine = HELP.split('\n').find((l) => l.includes('feed follow')) ?? '';
    for (const f of ['--skip KINDS', '--kinds KINDS', '--notices', '--quiet 3m', '--every 10m']) {
      expect(feedLine).toContain(f);
    }
  });

  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    it(`mentions every flag in the usage comment of ${file}`, () => {
      for (const flag of usageFlags(file)) expect(HELP, `${flag} from ${file}`).toContain(flag);
    });
  }
});
