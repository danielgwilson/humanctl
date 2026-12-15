// Run all workspaces side by side when the machine has spare cores.

// `npm test` runs the same suites one workspace after another; this runs every workspace's suite at once, builds
// the catalog once and runs the key tests, ui:layout and ui:shots side by side, and prints each suite's whole
// output, in workspace order, as it finishes.
//
//   node scripts/test-parallel.ts                       every suite, every catalog item (as npm test)
//   node scripts/test-parallel.ts --base origin/main    only what this checkout changed since its merge-base with
//                                                       the ref: the changed workspaces and the ones that depend
//                                                       on them, and the catalog items ui:affected names
//   --files a,b,c       the same for a given list of changed files (paths from the repo root), where there is no
//                       git history to diff)
//   --only cli,server   these workspaces    --items a,b|all|none   these catalog items
//   --dry               print the plan and stop
//   --print-args        print the --only and --items this plan comes to
//   --gates             typecheck and lint every chosen workspace, and ui:check, all at once instead of the tests
//                       (npm run gates)
//
// Environment: UI_TABS (pages per browser context in ui:shots and ui:layout, default 8 here), UI_SHARDS (ui:shots
// processes on a full run, default 1), E2E_WORKERS (web test files at once, default 1 as test/vitest.config.ts) and
// TEST_RETRY (runs of a failed web e2e test before it counts, default 1; 0 turns it off). A web test or shot that
// passed only on its retry prints as a `flaky ...` line. Exit 1 when any suite failed.

import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs({ options: { base: { type: 'string' }, files: { type: 'string' }, only: { type: 'string' }, items: { type: 'string' }, dry: { type: 'boolean' }, 'print-args': { type: 'boolean' }, gates: { type: 'boolean' } } }).values;

interface Ws { dir: string; name: string; deps: string[] }
const workspaces: Ws[] = ['apps', 'packages'].flatMap((g) => readdirSync(join(APP, g)).sort().map((d) => {
  const pkg = JSON.parse(readFileSync(join(APP, g, d, 'package.json'), 'utf8')) as { name: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  return { dir: `${g}/${d}`, name: pkg.name, deps: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((k) => k.startsWith('@humanctl/')) };
}));
const short = (w: Ws): string => w.dir.split('/')[1]!;

// Which workspaces and catalog items to run.
let chosen = new Set(workspaces.map(short));
let items = args.items ?? 'all';
let files: string[] | undefined;
if (args.files !== undefined) files = args.files.split(',').filter(Boolean);
else if (args.base) {
  const git = (...a: string[]): string => execFileSync('git', a, { cwd: APP, encoding: 'utf8' });
  const root = git('rev-parse', '--show-toplevel').trim();
  const mb = git('merge-base', args.base, 'HEAD').trim();
  files = [...new Set([
    ...execFileSync('git', ['diff', '--name-only', mb], { cwd: root, encoding: 'utf8' }).split('\n'),
    ...execFileSync('git', ['ls-files', '-o', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n'),
  ].filter(Boolean))];
}
if (files) {
  // Files outside every workspace that change how every test runs: Node's version, the shared configs, the runners
  // here. They select everything, or an affected-only run would test nothing for them.
  const SHARED = /^(\.nvmrc|product\/\.nvmrc|product\/package(-lock)?\.json|product\/tsconfig\.base\.json|product\/eslint\.config\.mjs|product\/vitest\.(config|workspace)\.[cm]?[jt]s|product\/scripts\/.*)$/;
  const everything = files.some((f) => SHARED.test(f));
  const touched = new Set(workspaces.filter((w) => everything || files.some((f) => f.startsWith(`product/${w.dir}/`))).map((w) => w.name));
  // A workspace that depends on a touched one is touched too.
  for (let grew = true; grew;) {
    grew = false;
    for (const w of workspaces) if (!touched.has(w.name) && w.deps.some((d) => touched.has(d))) { touched.add(w.name); grew = true; }
  }
  chosen = new Set(workspaces.filter((w) => touched.has(w.name)).map(short));
  if (!args.items) items = everything ? 'all' : execFileSync('node', ['scripts/ui-affected.ts', ...files], { cwd: join(APP, 'packages/ui'), encoding: 'utf8' }).trim();
}
if (args.only) chosen = new Set(args.only.split(',').filter((s) => workspaces.some((w) => short(w) === s)));
if (items === 'none') chosen.delete('ui');
if (args['print-args']) {
  console.log(`--only ${[...chosen].join(',') || 'none'} --items ${chosen.has('ui') ? items : 'none'}`);
  process.exit(0);
}

const TABS = process.env.UI_TABS ?? '8';
const E2E = process.env.E2E_WORKERS ?? '1';
// Web retries report the tests that required a retry. Set TEST_RETRY=0 to disable them.
const RETRY = process.env.TEST_RETRY ?? '1';
const vitestRetry = RETRY === '0' ? [] : [`--retry=${RETRY}`, '--reporter=verbose'];
/** Color codes, which vitest writes even with NO_COLOR set. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const SHARDS = Math.max(1, Number(process.env.UI_SHARDS ?? '1') || 1);
const itemArgs = items === 'all' ? [] : ['--item', items];

interface Job { label: string; steps: Array<{ cwd: string; cmd: string; args: string[] }> }
const jobs: Job[] = [];
for (const w of workspaces) {
  const s = short(w);
  if (!chosen.has(s)) continue;
  const cwd = join(APP, w.dir);
  if (args.gates) {
    jobs.push({ label: `typecheck ${s}`, steps: [{ cwd, cmd: 'npm', args: ['run', '-s', 'typecheck'] }] });
    jobs.push({ label: `lint ${s}`, steps: [{ cwd, cmd: 'npm', args: ['run', '-s', 'lint'] }] });
    if (s === 'ui') jobs.push({ label: 'ui:check', steps: [{ cwd, cmd: 'npm', args: ['run', '-s', 'ui:check'] }] });
  } else if (s === 'web') {
    const vitest = ['vitest', 'run', '--config', 'test/vitest.config.ts', ...(Number(E2E) > 1 ? ['--fileParallelism', `--maxWorkers=${E2E}`] : []), ...vitestRetry];
    jobs.push({ label: 'web', steps: [{ cwd, cmd: 'npx', args: ['vite', 'build'] }, { cwd, cmd: 'npx', args: vitest }] });
  } else if (s === 'ui') {
    // The catalog is built once, before the three browser checks start (each reads .catalog-dist).
    jobs.push({ label: 'ui:catalog', steps: [{ cwd, cmd: 'npm', args: ['run', '-s', 'catalog:build'] }] });
    jobs.push({ label: 'ui:keys', steps: [{ cwd, cmd: 'node', args: ['tests/run-keys.ts', ...itemArgs] }] });
    jobs.push({ label: 'ui:layout', steps: [{ cwd, cmd: 'node', args: ['tests/layout.ts', ...itemArgs] }] });
    // Split the complete catalog by shard.
    const shards = items === 'all' ? SHARDS : 1;
    for (let k = 1; k <= shards; k += 1) {
      jobs.push({ label: shards > 1 ? `ui:shots ${k}/${shards}` : 'ui:shots', steps: [{ cwd, cmd: 'node', args: ['scripts/ui-shots.ts', '--render-only', ...itemArgs, ...(shards > 1 ? ['--shard', `${k}/${shards}`] : [])] }] });
    }
  } else {
    // No retry here: these suites hold the race tests (write order, outbox, link store, serve lock), where a second
    // attempt can pass on what the first left behind and hide a half-broken race.
    jobs.push({ label: s, steps: [{ cwd, cmd: 'npm', args: ['test', '-s'] }] });
  }
}

// ui:owner and ui:tokens scan the web and board sources, so a change there needs them even when ui is not chosen
// (ui:check, added with ui above, already runs both). With a file list only a change inside web or board counts, not
// web being chosen as a dependant of cli.
const scanned = ['web', 'board'].some((s) => chosen.has(s) && (!files || files.some((f) => f.startsWith(`product/${workspaces.find((w) => short(w) === s)!.dir}/`))));
if (args.gates && !chosen.has('ui') && scanned) {
  const cwd = join(APP, 'packages/ui');
  for (const g of ['ui:owner', 'ui:tokens']) jobs.push({ label: g, steps: [{ cwd, cmd: 'npm', args: ['run', '-s', g] }] });
}

console.log(`test-parallel: ${jobs.map((j) => j.label).join(', ') || 'nothing'}; catalog items: ${chosen.has('ui') ? items : 'none'}; UI_TABS=${TABS}, UI_SHARDS=${SHARDS}, E2E_WORKERS=${E2E}`);
if (args.dry || !jobs.length) process.exit(0);

interface Result { label: string; ok: boolean; out: string; secs: number }
function runJob(j: Job): Promise<Result> {
  const t0 = Date.now();
  let out = '';
  const env = { ...process.env, UI_TABS: TABS, FORCE_COLOR: '0', NO_COLOR: '1' };
  const step = (i: number): Promise<boolean> => {
    const s = j.steps[i];
    if (!s) return Promise.resolve(true);
    return new Promise((done) => {
      const p = spawn(s.cmd, s.args, { cwd: s.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      p.stdout.on('data', (b: Buffer) => { out += b.toString(); });
      p.stderr.on('data', (b: Buffer) => { out += b.toString(); });
      p.on('error', (e) => { out += `${String(e)}\n`; done(false); });
      p.on('close', (code) => { if (code !== 0) out += `${s.cmd} ${s.args.join(' ')} exited ${String(code)}\n`; done(code === 0); });
    }).then((ok) => (ok ? step(i + 1) : false));
  };
  return step(0).then((ok) => ({ label: j.label, ok, out, secs: Math.round((Date.now() - t0) / 1000) }));
}

const t0 = Date.now();
const catalog = jobs.find((j) => j.label === 'ui:catalog');
const browserChecks = new Set(jobs.map((j) => j.label).filter((l) => /^ui:(keys|layout|shots)/.test(l)));
const built = catalog ? runJob(catalog) : Promise.resolve(null);
const results = await Promise.all(jobs.map(async (j): Promise<Result> => {
  if (j === catalog) return built.then((r) => r!);
  if (browserChecks.has(j.label)) {
    const c = await built;
    if (c && !c.ok) return { label: j.label, ok: false, out: 'not run: the catalog build failed\n', secs: 0 };
  }
  const r = await runJob(j);
  process.stdout.write(`\n===== ${r.label}: ${r.ok ? 'pass' : 'FAIL'} in ${r.secs} s =====\n${r.out}`);
  // vitest's verbose reporter marks a test that passed on a retry "(retry xN)".
  for (const m of r.out.replace(ANSI, '').matchAll(/^\s*✓ (.*?)(?: \d+ms)? \(retry x(\d+)\)\s*$/gm)) process.stdout.write(`flaky ${r.label}: ${m[1]} passed on retry ${m[2]}\n`);
  return r;
}));
const failed = results.filter((r) => !r.ok);
const c = results.find((r) => r.label === 'ui:catalog');
if (c && !c.ok) process.stdout.write(`\n===== ui:catalog: FAIL in ${c.secs} s =====\n${c.out}`);
console.log(`\ntest-parallel: ${results.map((r) => `${r.label} ${r.ok ? 'pass' : 'FAIL'} ${r.secs} s`).join(', ')}`);
console.log(`test-parallel: ${failed.length ? `${failed.length} failed (${failed.map((r) => r.label).join(', ')})` : 'all passed'} in ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(failed.length ? 1 : 0);
