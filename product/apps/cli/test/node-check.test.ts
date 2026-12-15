// The CLI explains its version requirement on older Node releases. The wrapper
// pins a supported Node executable for shells that have a different default.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { nodeTooOld } from '../bin/node-check.mjs';
import { checkoutOf, worktreeRefusal } from '../src/commands/install-wrapper.ts';
import { EXIT, type Io } from '../src/io.ts';
import { run } from '../src/run.ts';

const ENTRY = path.join(import.meta.dirname, '..', 'bin', 'humanctl.mjs');
const MAIN = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const OLD = process.env.HUMANCTL_NODE22;

function io(env: Record<string, string> = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-wrap-'));
  const out: string[] = []; const err: string[] = [];
  const x: Io = { env: { HOME: home, PATH: '/usr/bin:/bin', HUMANCTL_CONFIG: path.join(home, 'cli.json'), ...env }, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve('') };
  return { io: x, home, out, err };
}

describe('the Node the CLI needs', () => {
  it('names Node 24 for an older one, and lets 24 and newer through', () => {
    expect(nodeTooOld('22.17.0')).toBe('humanctl needs Node 24 or newer (this is 22.17.0). See the README.');
    expect(nodeTooOld('18.20.8')).toMatch(/^humanctl needs Node 24 or newer/);
    expect(nodeTooOld('24.0.0')).toBeNull();
    expect(nodeTooOld('25.1.0')).toBeNull();
  });

  it('runs through the entry on this Node with no warning on stderr', () => {
    const r = spawnSync(process.execPath, [ENTRY, 'version'], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ name: 'humanctl', wire: 1 });
    expect(r.stderr).toBe('');
  });

  it.skipIf(!OLD)('says so and exits 2 on an older Node, where src/main.ts would not load', () => {
    const r = spawnSync(OLD!, [ENTRY, 'version'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr.trim()).toMatch(/^humanctl needs Node 24 or newer \(this is \d+\.\d+\.\d+\)\. See the README\.$/);
    expect(r.stdout).toBe('');
  });
});

describe('install-wrapper', () => {
  it('writes ~/.local/bin/humanctl pinned to this Node, which runs from a shell with no Node on PATH', async () => {
    const t = io();
    expect(await run(['install-wrapper', '--from-worktree'], t.io)).toBe(EXIT.ok);
    const file = path.join(t.home, '.local', 'bin', 'humanctl');
    const said = JSON.parse(t.out.at(-1)!) as Record<string, unknown>;
    expect(said).toMatchObject({ ok: true, file, node: process.execPath, checkout: checkoutOf(MAIN), cli: MAIN, onPath: false, fix: expect.stringContaining('is not on PATH') });
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('755');
    expect(fs.readFileSync(file, 'utf8')).toContain(`exec '${process.execPath}' --disable-warning=ExperimentalWarning '${MAIN}' "$@"`);
    const r = spawnSync(file, ['version'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: t.home } });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ name: 'humanctl' });
    // Its own wrapper is replaced without --force.
    expect(await run(['install-wrapper', '--from-worktree'], t.io)).toBe(EXIT.ok);
  });

  it("leaves a humanctl it did not write alone without --force, and keeps it with --force", async () => {
    const t = io();
    const dir = path.join(t.home, 'bin');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'humanctl');
    fs.writeFileSync(file, '#!/bin/sh\necho mine\n', { mode: 0o755 });
    expect(await run(['install-wrapper', '--dir', dir, '--from-worktree'], t.io)).toBe(EXIT.usage);
    expect(t.err.at(-1)).toMatch(/was not written by install-wrapper; rerun with --force/);
    expect(fs.readFileSync(file, 'utf8')).toBe('#!/bin/sh\necho mine\n');
    const u = io({ PATH: `${dir}:/usr/bin:/bin` });
    expect(await run(['install-wrapper', '--dir', dir, '--force', '--from-worktree'], { ...u.io, env: { ...u.io.env, HOME: t.home } })).toBe(EXIT.ok);
    const kept = String((JSON.parse(u.out.at(-1)!) as { kept: string }).kept);
    expect(kept).toMatch(new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.before-wrapper-\\d{8}T\\d{6}Z$`));
    expect(fs.readFileSync(kept, 'utf8')).toBe('#!/bin/sh\necho mine\n');
    expect(JSON.parse(u.out.at(-1)!)).toMatchObject({ ok: true, onPath: true });
  });

  it('says when another humanctl comes first on PATH', async () => {
    const t = io();
    const early = path.join(t.home, 'early');
    fs.mkdirSync(early, { recursive: true });
    fs.writeFileSync(path.join(early, 'humanctl'), '#!/bin/sh\n', { mode: 0o755 });
    const dir = path.join(t.home, '.local', 'bin');
    const u = { ...t.io, env: { ...t.io.env, PATH: `${early}:${dir}:/usr/bin` } };
    expect(await run(['install-wrapper', '--from-worktree'], u)).toBe(EXIT.ok);
    expect(JSON.parse(t.out.at(-1)!)).toMatchObject({ onPath: true, fix: `another humanctl comes first on PATH (${path.join(early, 'humanctl')}); remove it or put ${dir} first` });
  });

  it('refuses to pin a task worktree unless --from-worktree; the machine clone and stable pass', async () => {
    const main = (root: string): string => path.join(root, 'app', 'apps', 'cli', 'src', 'main.ts');
    expect(checkoutOf(main('/home/dev/sample-project'))).toBe('/home/dev/sample-project');
    expect(checkoutOf('/home/dev/tools/node_modules/humanctl/dist/bin/humanctl.mjs')).toBe('/home/dev/tools/node_modules/humanctl');
    expect(worktreeRefusal(main('/home/dev/sample-project'))).toBeNull();
    expect(worktreeRefusal(main('/home/dev/repo/worktrees/stable'))).toBeNull();
    expect(worktreeRefusal(main('/home/dev/repo/worktrees/app-login'))).toMatch(/is the task worktree \/home\/dev\/repo\/worktrees\/app-login, which is removed after its PR merges; .* or pass --from-worktree$/);
    // From this checkout: refused when it is a task worktree, as on a dev box; CI's checkout is not one.
    const t = io();
    const here = worktreeRefusal(MAIN);
    expect(await run(['install-wrapper', '--dir', path.join(t.home, 'w')], t.io)).toBe(here ? EXIT.usage : EXIT.ok);
    if (here) expect(fs.existsSync(path.join(t.home, 'w', 'humanctl'))).toBe(false);
  });

  it('keeps every earlier copy: a second --force does not overwrite the first', async () => {
    const t = io();
    const dir = path.join(t.home, 'bin');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'humanctl');
    fs.writeFileSync(file, '#!/bin/sh\necho first\n', { mode: 0o755 });
    expect(await run(['install-wrapper', '--dir', dir, '--force', '--from-worktree'], t.io)).toBe(EXIT.ok);
    // Consecutive installs can share the same whole-second timestamp.
    fs.writeFileSync(file, '#!/bin/sh\necho second\n', { mode: 0o755 });
    expect(await run(['install-wrapper', '--dir', dir, '--force', '--from-worktree'], t.io)).toBe(EXIT.ok);
    const copies = fs.readdirSync(dir).filter((f) => f.startsWith('humanctl.before-wrapper-')).sort();
    expect(copies.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))).toEqual(['#!/bin/sh\necho first\n', '#!/bin/sh\necho second\n']);
  });
});
