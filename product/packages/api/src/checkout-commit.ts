// The short commit a checkout is on, read from .git with no process spawned. Shared by the server's build
// (apps/server/src/build.ts) and the CLI's version and doctor. Node only: import it by its subpath, never from the
// web page.

import fs from 'node:fs';
import path from 'node:path';

/** The first 7 characters of the commit at HEAD under `root`, or null when `root` is not a git checkout. */
export function checkoutCommit(root: string): string | null {
  try {
    let git = path.join(root, '.git');
    // A worktree's .git is a file that points at its own directory under the main checkout.
    if (fs.statSync(git).isFile()) git = path.resolve(root, fs.readFileSync(git, 'utf8').replace(/^gitdir:\s*/, '').trim());
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
    const ref = /^ref:\s*(.+)$/.exec(head)?.[1];
    if (!ref) return /^[0-9a-f]{7,40}$/.test(head) ? head.slice(0, 7) : null;
    const common = fs.existsSync(path.join(git, 'commondir')) ? path.resolve(git, fs.readFileSync(path.join(git, 'commondir'), 'utf8').trim()) : git;
    const loose = [path.join(git, ref), path.join(common, ref)].find((f) => fs.existsSync(f));
    if (loose) return fs.readFileSync(loose, 'utf8').trim().slice(0, 7);
    const m = new RegExp('^([0-9a-f]{40}) ' + ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'm').exec(fs.readFileSync(path.join(common, 'packed-refs'), 'utf8'));
    return m ? m[1]!.slice(0, 7) : null;
  } catch {
    return null;
  }
}
