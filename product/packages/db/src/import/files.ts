// Every file of the source store, copied byte for byte into the blob store and
// listed in import_files: artifact bodies, voice clips, board builds, talk
// tracks, digests, and the log files themselves. serve.lock (today's running
// server's pid) is the one file left out.

import fs from 'node:fs';
import path from 'node:path';


/** Left out on purpose: today's running server's pid file. */
export const EXCLUDED_FILES = new Set(['serve.lock']);

export interface SkippedEntry { path: string; why: string }
export interface StoreWalk { files: string[]; skipped: SkippedEntry[] }

/**
 * Every regular file under dir, as store-relative paths with forward slashes,
 * sorted. Anything else (a symlink, a socket or other special file, a folder
 * that cannot be read) is listed in `skipped`, never dropped without a word;
 * the check after an import fails on it unless the run allows it.
 */
export function walkStore(dir: string): StoreWalk {
  const files: string[] = [];
  const skipped: SkippedEntry[] = [];
  const walk = (d: string, prefix: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { skipped.push({ path: prefix || '.', why: `folder that cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'})` }); return; }
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else if (e.isFile()) { if (!(prefix === '' && EXCLUDED_FILES.has(e.name))) files.push(rel); }
      else skipped.push({ path: rel, why: e.isSymbolicLink() ? 'symlink (not followed)' : 'special file (socket, pipe or device)' });
    }
  };
  walk(dir, '');
  files.sort();
  skipped.sort((a, b) => a.path.localeCompare(b.path));
  return { files, skipped };
}
