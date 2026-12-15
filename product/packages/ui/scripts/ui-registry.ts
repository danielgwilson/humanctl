// Keep registry.json, package.json exports and src/ in sync with scripts/registry-items.ts.
//
//   node scripts/ui-registry.ts           check
//   node scripts/ui-registry.ts --write   write registry.json from the item list and the files
//   node scripts/ui-registry.ts --selftest
//
// AGENTS.md (the agent-facing index, lib/agents-index.ts) is generated the same way; check mode fails on
// kind index-drift when it differs from what --write would write.
//
// registry.json is generated: one item per part with its files (sha256 and size in meta), its npm
// dependencies (from its imports, pinned to package.json) and its registryDependencies (the items it
// imports by relative path). Check mode fails when registry.json differs from what --write would write, when
// it fails the shadcn registry schema, when a file under src/ is in no item or two, when a listed file is
// missing, when package.json exports has a wildcard, an export no item file backs, or an item with no export,
// when a relative import resolves to no item, and when a package import is not a dependency.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCss, isTs, read, walk } from './lib/files.ts';
import { loadItems } from './lib/items.ts';
import { finding, has, report, selftest, type Finding } from './lib/report.ts';
import { importsOf, packageOf, parse, resolveRelative, toPosix, type ItemData } from './lib/ts-ast.ts';
import { agentsIndex } from './lib/agents-index.ts';
import { isMain } from './lib/main.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');

export const KINDS = [
  'registry-drift',
  'index-drift',
  'schema',
  'unlisted-file',
  'doubled-file',
  'missing-file',
  'wildcard-export',
  'orphan-export',
  'missing-export',
  'unresolved-dependency',
  'undeclared-package',
] as const;

interface PackageJson {
  name?: string;
  exports?: Record<string, string>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface RegistryFile { path: string; type: string }
interface RegistryItem {
  name: string;
  type: string;
  title: string;
  description: string;
  dependencies?: string[];
  registryDependencies?: string[];
  files: RegistryFile[];
  meta: {
    layer: string;
    interactive?: boolean;
    upstream?: { name: string; version: string };
    files: Record<string, { sha256: string; bytes: number }>;
  };
}

const HOMEPAGE = 'https://github.com/danielgwilson/humanctl/tree/main/product/packages/ui';

function cssImports(text: string): string[] {
  return [...text.matchAll(/@import\s+["']([^"']+)["']/g)].map((m) => m[1] ?? '');
}

/** registry.json as --write would write it, and the findings met on the way. */
export function generate(pkg: string, items: readonly ItemData[], pj: PackageJson): { text: string; findings: Finding[] } {
  const src = join(pkg, 'src');
  const findings: Finding[] = [];
  const owner = new Map<string, string>();
  for (const i of items) for (const f of i.files) if (!owner.has(f)) owner.set(f, i.name);
  const deps = { ...pj.dependencies, ...pj.peerDependencies };
  const anyDeps = { ...pj.devDependencies, ...deps };
  const out: RegistryItem[] = [];
  for (const item of items) {
    const npm = new Set<string>();
    const reg = new Set<string>();
    const meta: RegistryItem['meta'] = { layer: item.layer, files: {} };
    if (item.interactive) meta.interactive = true;
    if (item.upstream) meta.upstream = item.upstream;
    for (const f of item.files) {
      const path = join(src, f);
      if (!existsSync(path)) continue;
      const buf = readFileSync(path);
      meta.files[f] = { sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
      if (isTs(path)) {
        const sf = parse(path, buf.toString('utf8'));
        if (path.endsWith('.tsx') && deps.react) npm.add(`react@${deps.react}`);
        for (const im of importsOf(sf)) {
          const p = packageOf(im.spec);
          if (p) {
            if (p.startsWith('node:')) continue;
            if (!im.typeOnly && !deps[p]) findings.push(finding('undeclared-package', path, im.line, `"${im.spec}" needs ${p} in dependencies or peerDependencies`));
            if (!im.typeOnly && deps[p]) npm.add(`${p}@${deps[p]}`);
            continue;
          }
          const target = resolveRelative(path, im.spec);
          const rel = target ? toPosix(relative(src, target)) : null;
          const by = rel ? owner.get(rel) : undefined;
          if (!by) findings.push(finding('unresolved-dependency', path, im.line, `"${im.spec}" resolves to ${rel ?? 'no file'}, which no item owns`));
          else if (by !== item.name) reg.add(by);
        }
      } else if (isCss(path)) {
        for (const spec of cssImports(buf.toString('utf8'))) {
          const p = packageOf(spec);
          if (!p || spec.startsWith('.')) continue;
          if (!anyDeps[p]) findings.push(finding('undeclared-package', path, 1, `@import "${spec}" needs ${p} in package.json`));
          else npm.add(`${p}@${anyDeps[p]}`);
        }
      }
    }
    const entry: RegistryItem = {
      name: item.name,
      type: item.type,
      title: item.title,
      description: item.description,
      ...(npm.size ? { dependencies: [...npm].sort() } : {}),
      ...(reg.size ? { registryDependencies: [...reg].sort() } : {}),
      files: item.files.map((f) => ({ path: `packages/ui/src/${f}`, type: item.type })),
      meta,
    };
    out.push(entry);
  }
  const doc = { $schema: 'https://ui.shadcn.com/schema/registry.json', name: 'humanctl', homepage: HOMEPAGE, items: out };
  return { text: `${JSON.stringify(doc, null, 2)}\n`, findings };
}

interface SchemaModule {
  registrySchema: { safeParse: (v: unknown) => { success: true } | { success: false; error: { issues: Array<{ path: Array<string | number>; message: string }> } } };
}

export async function check(pkg: string): Promise<Finding[]> {
  const items = await loadItems(pkg);
  const pjPath = join(pkg, 'package.json');
  const pj = JSON.parse(read(pjPath)) as PackageJson;
  const src = join(pkg, 'src');
  const regPath = join(pkg, 'registry.json');
  const { text, findings: out } = generate(pkg, items, pj);

  // Files: each in exactly one item, each listed one present.
  const count = new Map<string, string[]>();
  for (const i of items) for (const f of i.files) count.set(f, [...(count.get(f) ?? []), i.name]);
  for (const [f, by] of count) {
    if (by.length > 1) out.push(finding('doubled-file', join(src, f), 1, `in ${by.join(' and ')}; a file belongs to one item`));
    if (!existsSync(join(src, f))) out.push(finding('missing-file', join(src, f), 1, `listed in ${by.join(', ')} but not on disk`));
  }
  for (const f of walk(src)) {
    const rel = toPosix(relative(src, f));
    if (!count.has(rel)) out.push(finding('unlisted-file', f, 1, 'in no item; add it to scripts/registry-items.ts'));
  }

  // Exports: leaf paths only, each backed by an item file, each item reachable.
  const exp = pj.exports ?? {};
  const exported = new Set<string>();
  for (const [key, value] of Object.entries(exp)) {
    if (key.includes('*') || value.includes('*')) {
      out.push(finding('wildcard-export', pjPath, 1, `"${key}": "${value}"; exports are leaf paths`));
      continue;
    }
    const rel = value.replace(/^\.\/src\//, '');
    if (!value.startsWith('./src/') || !count.has(rel) || !existsSync(join(pkg, value))) out.push(finding('orphan-export', pjPath, 1, `"${key}" points at ${value}, which no item file backs`));
    else exported.add(rel);
  }
  for (const i of items) {
    const main = i.files[0];
    const needsMain = i.type !== 'registry:theme' && main !== undefined && /\.(ts|tsx)$/.test(main);
    if (needsMain ? !exported.has(main) : !i.files.some((f) => exported.has(f))) {
      out.push(finding('missing-export', pjPath, 1, `item ${i.name} has no export${needsMain ? ` for ${main}` : ''}`));
    }
  }

  // AGENTS.md: generated from the item list.
  const indexPath = join(pkg, 'AGENTS.md');
  const indexText = agentsIndex(items);
  const indexDisk = existsSync(indexPath) ? read(indexPath) : '';
  if (indexDisk !== indexText) out.push(finding('index-drift', indexPath, 1, indexDisk ? 'differs from the item list; run node scripts/ui-registry.ts --write' : 'missing; run node scripts/ui-registry.ts --write'));

  // registry.json: generated, and valid against the pinned shadcn schema.
  const onDisk = existsSync(regPath) ? read(regPath) : '';
  if (onDisk !== text) out.push(finding('registry-drift', regPath, 1, onDisk ? 'differs from the item list and the files; run node scripts/ui-registry.ts --write' : 'missing; run node scripts/ui-registry.ts --write'));
  let doc: unknown = JSON.parse(text);
  try {
    if (onDisk) doc = JSON.parse(onDisk);
  } catch {
    out.push(finding('schema', regPath, 1, 'is not JSON'));
  }
  const { registrySchema } = (await import('shadcn/schema')) as SchemaModule;
  const r = registrySchema.safeParse(doc);
  if (!r.success) for (const iss of r.error.issues) out.push(finding('schema', regPath, 1, `${iss.path.join('.')}: ${iss.message}`));
  for (const it of (doc as { items?: Array<{ registryDependencies?: string[]; name?: string }> }).items ?? []) {
    for (const d of it.registryDependencies ?? []) if (!items.some((i) => i.name === d)) out.push(finding('unresolved-dependency', regPath, 1, `${it.name ?? '?'} depends on ${d}, which is not an item`));
  }
  return out;
}

async function main(): Promise<void> {
  if (has('--selftest')) {
    const fx = join(HERE, 'fixtures', 'ui-registry');
    process.exit(await selftest('ui:registry', KINDS, () => check(join(fx, 'bad')), () => check(join(fx, 'clean'))));
  }
  const pkg = PKG;
  if (has('--write')) {
    const items = await loadItems(pkg);
    const { text, findings } = generate(pkg, items, JSON.parse(read(join(pkg, 'package.json'))) as PackageJson);
    writeFileSync(join(pkg, 'registry.json'), text);
    writeFileSync(join(pkg, 'AGENTS.md'), agentsIndex(items));
    console.log(`wrote registry.json and AGENTS.md (${items.length} items)`);
    process.exit(report('ui:registry --write', findings, pkg));
  }
  process.exit(report('ui:registry', await check(pkg), pkg));
}

if (isMain(import.meta.url)) void main();
