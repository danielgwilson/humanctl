// Runs every keyboard and focus test in tests/keys/ against the built catalog (npm run catalog:build first),
// served on an ephemeral loopback port, in system Chrome at the laptop size. Exit 1 on any failure.
//
//   node tests/run-keys.ts            every test
//   node tests/run-keys.ts --item x,y those items
//   node tests/run-keys.ts --dist d   serve another build of the catalog

import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../scripts/lib/browser.ts';
import { itemsArg } from '../scripts/lib/run-opts.ts';
import { serve } from '../scripts/lib/serve.ts';
import { settle } from '../scripts/lib/settle.ts';
import { context, type KeyTest } from './keys/lib.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

async function main(): Promise<void> {
  const only = itemsArg(process.argv);
  const files = readdirSync(join(HERE, 'keys')).filter((f) => f.endsWith('.keys.ts')).sort();
  const tests: KeyTest[] = [];
  for (const f of files) {
    const mod = (await import(join(HERE, 'keys', f))) as { default: KeyTest };
    if (!only || only.has(mod.default.item)) tests.push(mod.default);
  }
  const dist = process.argv.includes('--dist') ? resolve(process.argv[process.argv.indexOf('--dist') + 1] ?? '') : join(PKG, '.catalog-dist');
  const site = await serve(dist);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1512, height: 797 }, deviceScaleFactor: 1, colorScheme: 'light' });
  let failed = 0;
  for (const test of tests) {
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await page.goto(`${site.url}?item=${test.item}&state=${test.state}`);
      await page.waitForSelector('[data-shot]');
      // A part that takes focus as it opens (the zoom viewer's Done) did so after the first Tab on a loaded machine.
      await settle(page);
      await test.run(context(page));
      if (errors.length) throw new Error(`page error: ${errors[0] ?? ''}`);
      console.log(`pass ${test.item} (${test.state})`);
    } catch (e) {
      failed += 1;
      console.log(`FAIL ${test.item} (${test.state}): ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      await page.close();
    }
  }
  await browser.close();
  await site.close();
  console.log(`keys: ${tests.length - failed} of ${tests.length} pass`);
  process.exit(failed ? 1 : 0);
}

void main();
