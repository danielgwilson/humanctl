// humanctl install-wrapper [--dir DIR] [--force]
//   Writes <DIR>/humanctl (default ~/.local/bin): a two-line script that runs this checkout's CLI with the Node running
//   this command, by its full path. `npm link` puts humanctl only in the bin folder of the Node
//   it ran under, so a shell on another Node (or none from nvm) finds no humanctl, and an agent that finds none skips
//   its post. The wrapper works from any shell. Run it under Node 24 (nvm use in app/); the CLI refuses an older one.
//   A file there it did not write is left alone without --force, and --force keeps it as
//   <file>.before-wrapper-<time>, so a second --force never overwrites the first copy.
//   Report the checkout used by the wrapper. In worktrees/ accept stable by
//   default and require --from-worktree elsewhere. A task worktree can disappear
//   after a merge, leaving every shell that uses this wrapper without a CLI.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLI_NAME } from '@humanctl/api';

import { parse } from '../args.ts';
import { EXIT, json, type Io } from '../io.ts';
import { findCli } from './sessions-service.ts';

const MARK = `# Written by ${CLI_NAME} install-wrapper`;
/** This checkout's CLI entry, which the wrapper runs. */
const MAIN = fileURLToPath(new URL(import.meta.filename.endsWith('.mjs') ? '../../bin/humanctl.mjs' : '../main.ts', import.meta.url));

const quote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/** Installation root for dist/bin/humanctl.mjs or the repository containing product/apps/cli/src/main.ts. */
export const checkoutOf = (main: string): string => main.endsWith('.mjs')
  ? path.resolve(main, '..', '..', '..')
  : path.resolve(main, '..', '..', '..', '..', '..');

/** The refusal for pinning a task worktree, or null: a checkout under worktrees/<name>/ other than stable. */
export function worktreeRefusal(main: string): string | null {
  const parts = checkoutOf(main).split(path.sep);
  const at = parts.lastIndexOf('worktrees');
  const name = at >= 0 ? parts[at + 1] : undefined;
  if (!name || name === 'stable') return null;
  return `${CLI_NAME}: this checkout is the task worktree ${checkoutOf(main)}, which is removed after its PR merges; run install-wrapper from the machine's own clone, or pass --from-worktree`;
}

/** The wrapper: the Node and the CLI by their full paths. */
export const wrapperText = (node: string, main: string): string =>
  `#!/bin/sh\n${MARK}: runs this checkout's CLI with the Node it was installed with.\nexec ${quote(node)} --disable-warning=ExperimentalWarning ${quote(main)} "$@"\n`;

export async function installWrapperCommand(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { dir: { type: 'string' }, force: { type: 'boolean' }, 'from-worktree': { type: 'boolean' } });
  const refused = worktreeRefusal(MAIN);
  if (refused && !f['from-worktree']) { io.err(refused); return EXIT.usage; }
  const home = io.env.HOME || os.homedir();
  const dir = path.resolve(io.cwd, f.dir ?? path.join(home, '.local', 'bin'));
  const file = path.join(dir, CLI_NAME);
  let had: string | null = null;
  try { had = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
  const backup = `${file}.before-wrapper-${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
  let kept = backup;
  if (had !== null && !had.includes(MARK) && !f.force) {
    io.err(`${CLI_NAME}: ${file} is there and was not written by install-wrapper; rerun with --force to replace it (it is kept as ${file}.before-wrapper-<time>)`);
    return EXIT.usage;
  }
  if (had !== null && !had.includes(MARK)) {
    for (let n = 1; ; n++) {
      try { fs.copyFileSync(file, kept, fs.constants.COPYFILE_EXCL); break; }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        kept = `${backup}-${n}`;
      }
    }
  }
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, wrapperText(process.execPath, MAIN), { mode: 0o755, flag: 'wx' });
  fs.renameSync(tmp, file);
  const first = findCli(io.env.PATH);
  const onPath = (io.env.PATH ?? '').split(path.delimiter).includes(dir);
  json(io, {
    ok: true, file, node: process.execPath, nodeVersion: process.versions.node, checkout: checkoutOf(MAIN), cli: MAIN,
    ...(had !== null && !had.includes(MARK) ? { kept } : {}),
    onPath,
    ...(!onPath ? { fix: `${dir} is not on PATH: add it (export PATH="${dir}:$PATH" in your shell's profile)` }
      : first && first !== file ? { fix: `another ${CLI_NAME} comes first on PATH (${first}); remove it or put ${dir} first` } : {}),
  });
  return EXIT.ok;
}
