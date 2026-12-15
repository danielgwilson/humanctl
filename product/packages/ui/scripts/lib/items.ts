// Loads the registry's item list: scripts/registry-items.ts for the real package, or an items.json beside a
// selftest fixture.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ItemData } from './ts-ast.ts';

export async function loadItems(pkgRoot: string): Promise<ItemData[]> {
  const json = join(pkgRoot, 'items.json');
  if (existsSync(json)) return JSON.parse(readFileSync(json, 'utf8')) as ItemData[];
  const mod = (await import(join(pkgRoot, 'scripts', 'registry-items.ts'))) as { ITEMS: ItemData[] };
  return mod.ITEMS;
}
