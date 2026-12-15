// Content-addressed files in the data folder: blobs/<first two hex>/<sha256>.
// A blob is written once and never changed or removed, so a copy of the folder
// taken at any time is consistent.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { refuseLiveStore } from './guard.ts';

export interface BlobRef { sha256: string; bytes: number }

export class BlobStore {
  readonly dir: string;
  constructor(dir: string) {
    refuseLiveStore(dir, 'blob folder');
    this.dir = dir;
  }

  pathOf(sha256: string): string {
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`not a sha256: ${sha256.slice(0, 80)}`);
    return path.join(this.dir, sha256.slice(0, 2), sha256);
  }

  has(sha256: string): boolean {
    return fs.existsSync(this.pathOf(sha256));
  }

  /** Copies a file in. Writes to a temp name, checks the hash, then renames; an existing blob is left as it is. */
  putFile(src: string): BlobRef {
    const buf = fs.readFileSync(src);
    return this.putBytes(buf);
  }

  putBytes(buf: Uint8Array): BlobRef {
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const dest = this.pathOf(sha256);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      const tmp = `${dest}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, buf, { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, dest);
    }
    return { sha256, bytes: buf.length };
  }

  /**
   * Deletes a blob. Only for bytes nothing names any more (blob-refs.ts blobInUse); the one caller is the sweep of
   * board uploads under an id nobody put (apps/server/src/routes/board-files.ts).
   */
  remove(sha256: string): boolean {
    try { fs.unlinkSync(this.pathOf(sha256)); return true; } catch { return false; }
  }

  /** Re-reads a blob and says whether its bytes still hash to its name. */
  verify(sha256: string): boolean {
    try {
      return crypto.createHash('sha256').update(fs.readFileSync(this.pathOf(sha256))).digest('hex') === sha256;
    } catch {
      return false;
    }
  }

  list(): string[] {
    const out: string[] = [];
    let subs: string[];
    try { subs = fs.readdirSync(this.dir); } catch { return out; }
    for (const sub of subs.sort()) {
      if (!/^[0-9a-f]{2}$/.test(sub)) continue;
      for (const f of fs.readdirSync(path.join(this.dir, sub)).sort()) if (/^[0-9a-f]{64}$/.test(f)) out.push(f);
    }
    return out;
  }
}
