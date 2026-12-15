// Import a copy of the file store into a data folder and check it against that copy (check.ts).
// The importer rejects the live store. Running it again on the same copy leaves the projections unchanged.

import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { askCarry } from '../ask-carry.ts';
import type { BlobStore } from '../blobs.ts';
import { refuseLiveStore } from '../guard.ts';
import { project, type ProjectResult } from '../project.ts';
import { transaction } from '../sql.ts';
import { ensureUser, voterFor } from '../users.ts';
import { importBoards } from './boards.ts';
import { importFeed } from './feed.ts';
import { walkStore, type SkippedEntry } from './files.ts';
import { Ledger, type Tally } from './ledger.ts';
import { sha256, voterSlug } from './normalize.ts';
import { OwnerVoterError, ownerVoterOf, type VoterCount } from './owner.ts';
import { importTokens } from './tokens.ts';

export interface ImportOptions {
  store: string;
  /** The owner’s voter slug. Infer it from the store when omitted, independently of the display name. */
  owner: { email: string; name: string; voterId?: string | undefined };
}
export interface ImportReport {
  importId: string; ownerId: string; ownerVoter: string; ownerVoterFrom: 'given' | 'store' | 'name'; voters: VoterCount[];
  sourceDigest: string; tally: Tally; skipped: SkippedEntry[]; projected: ProjectResult; startedAt: string; finishedAt: string;
}

export function importStore(db: DatabaseSync, blobs: BlobStore, opts: ImportOptions): ImportReport {
  const store = path.resolve(opts.store);
  refuseLiveStore(store, 'store to import');
  const startedAt = new Date().toISOString();
  const who = ownerVoterOf(store, opts.owner.voterId);
  const ownerVoter = who.voterId ?? (voterSlug(opts.owner.name) || 'owner');

  // Files first, outside the transaction: blobs are content-addressed and written once, so a rerun is harmless.
  const walk = walkStore(store);
  const skipped = [...walk.skipped];
  const files: { rel: string; sha256: string; bytes: number }[] = [];
  for (const rel of walk.files) {
    try { files.push({ rel, ...blobs.putFile(path.join(store, ...rel.split('/'))) }); }
    catch (e) { skipped.push({ path: rel, why: `file that cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'})` }); }
  }
  const sourceDigest = sha256(files.map((f) => `${f.rel}\t${f.sha256}\n`).join(''));
  const importId = `imp_${sourceDigest.slice(0, 16)}`;

  return transaction(db, () => {
    const owner = ensureUser(db, { email: opts.owner.email, name: opts.owner.name, addedVia: 'import' });
    const linked = voterFor(db, owner.userId);
    if (linked && linked !== ownerVoter) {
      throw new OwnerVoterError(`this owner answers as ${linked} in this data folder, but the store's owner voter is ${ownerVoter}; pass --owner-voter ${linked} if that is the same person`);
    }
    const ledger = new Ledger(db, owner.userId, importId, startedAt);
    for (const f of files) {
      ledger.q.run(`INSERT OR IGNORE INTO import_files (owner_id, import_id, path, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        owner.userId, importId, f.rel, f.sha256, f.bytes, startedAt);
      ledger.tally.files += 1;
      ledger.tally.fileBytes += f.bytes;
    }
    importFeed({ ledger, store, ownerId: owner.userId, ownerVoter, ownerName: opts.owner.name, artifactFiles: new Set() });
    importBoards({ ledger, store, ownerId: owner.userId, ownerVoter });
    importTokens(ledger, store, owner.userId);
    const projected = project(db);
    // A post and ask sharing an ID become one item. Carry the user’s marks over as system events
    // with stable keys so a repeat import creates no duplicates (ask-carry.ts).
    const now = new Date().toISOString();
    for (const c of askCarry(db, owner.userId, now)) {
      ledger.emit({ type: c.type, key: `import:carry:${c.postKey}:${c.what}`, actor: 'system', source: 'import:carry', origin: null, at: c.at, payload: c.payload });
    }
    const more = project(db);
    projected.applied += more.applied;
    for (const [k, n] of Object.entries(more.byType)) projected.byType[k] = (projected.byType[k] ?? 0) + n;
    const finishedAt = new Date().toISOString();
    const t = ledger.tally;
    const raw = Object.fromEntries(Object.entries(t.byKind).filter(([, c]) => c.raw > 0).map(([k, c]) => [k, c.raw]));
    ledger.q.run(`INSERT INTO imports (owner_id, import_id, source, source_digest, added, skipped, counts, unplaced, started_at, finished_at) VALUES (?, ?, 'hub-store', ?, ?, ?, ?, ?, ?, ?)`,
      owner.userId, importId, sourceDigest, t.added, t.records - Object.values(t.byKind).reduce((n, c) => n + c.event, 0), JSON.stringify(t.counts),
      JSON.stringify({ raw, rawReasons: t.rawReasons, clipped: t.clipped, skippedEntries: skipped, ownerVoter, ownerVoterFrom: who.how === 'none' ? 'name' : who.how }), startedAt, finishedAt);
    return {
      importId, ownerId: owner.userId, ownerVoter, ownerVoterFrom: who.how === 'none' ? 'name' : who.how, voters: who.counts,
      sourceDigest, tally: t, skipped, projected, startedAt, finishedAt,
    };
  });
}
