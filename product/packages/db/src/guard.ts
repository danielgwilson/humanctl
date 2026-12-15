// Today's store (~/.humanctl/hub) is never opened for writing by the new app.
// Every path the new app writes to (its data folder, its database, its blob
// store, a backup or restore target, the CLI's settings file) and every store
// the importer reads passes through refuseLiveStore first. The importer reads
// a copy; the copy may not be the live store, sit inside it, or hold it.
//
// A path counts as today's store in two ways, either one enough:
//   by name      any folder named .humanctl/hub, compared without regard to
//                case (macOS folders are case-insensitive), wherever it is
//   by identity  the folder that is, or holds, the store under $HOME (no other
//                account or profile is inspected), compared by
//                (device, inode) of each folder up the tree, so a symlink, a
//                second name for a folder or a changed $HOME does not get past
//
// The same rule keeps a throwaway server (serve --throwaway, the CLI's serve --dir) off the new server's own data
// folder, ~/.humanctl/public/server (formerly ~/.humanctl/server), whether or not it exists yet: refuseServerFolder.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STORE_PARENT = '.humanctl';
const STORE_NAME = 'hub';
/** The new server's data folder under .humanctl (config.ts defaultDataDir). */
const SERVER_FOLDER = 'server';

/** Today's store as $HOME places it. A test with a temp HOME gets a temp path. */
export function liveStoreDir(home: string = process.env.HOME || os.homedir()): string {
  return path.join(home, STORE_PARENT, STORE_NAME);
}

/** Use the configured home only. Name checks also protect paths outside it. */
export function knownStores(): string[] {
  const homes = new Set<string>();
  if (process.env.HOME) homes.add(process.env.HOME);
  homes.add(os.homedir());
  return [...homes].map((h) => liveStoreDir(h));
}

/** The real path of p, or of its nearest existing parent with the rest appended. */
export function realish(p: string): string {
  const abs = path.resolve(p);
  let head = abs;
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(head), ...tail.reverse());
    } catch {
      const up = path.dirname(head);
      if (up === head) return abs;
      tail.push(path.basename(head));
      head = up;
    }
  }
}

interface FolderId { dev: number; ino: number }
const idOf = (p: string): FolderId | null => { try { const s = fs.statSync(p); return { dev: s.dev, ino: s.ino }; } catch { return null; } };
const same = (a: FolderId | null, b: FolderId | null): boolean => !!a && !!b && a.dev === b.dev && a.ino === b.ino;

/** The folder itself (when it exists) and every existing folder above it, nearest first, with how many steps up each is. */
function chain(p: string): { id: FolderId; up: number }[] {
  const out: { id: FolderId; up: number }[] = [];
  let cur = path.resolve(p);
  let up = 0;
  for (;;) {
    const id = idOf(cur);
    if (id) out.push({ id, up });
    const next = path.dirname(cur);
    if (next === cur) return out;
    cur = next;
    up += 1;
  }
}

/** These names are reserved under any home, including an old home or a copy. */
function reservedPaths(name: string): string[][] {
  return name === SERVER_FOLDER
    ? [[STORE_PARENT, 'public', SERVER_FOLDER], [STORE_PARENT, SERVER_FOLDER]]
    : [[STORE_PARENT, name]];
}

function byName(p: string, name: string): 'is' | 'inside' | null {
  const segments = p.toLowerCase().split(path.sep);
  for (const parts of reservedPaths(name)) {
    for (let start = 0; start + parts.length <= segments.length; start++) {
      if (parts.every((part, i) => segments[start + i] === part)) {
        return start + parts.length === segments.length ? 'is' : 'inside';
      }
    }
  }
  return null;
}

// Inspect only the reserved path components. On a case-sensitive filesystem
// several spellings can coexist.
function hasPath(dir: string, parts: string[]): boolean {
  if (!parts.length) return true;
  let entries: string[];
  try { entries = fs.readdirSync(dir); } catch { return false; }
  return entries.some((part) => part.toLowerCase() === parts[0] && hasPath(path.join(dir, part), parts.slice(1)));
}

function holdsStoreByName(dir: string, name: string): boolean {
  const segments = dir.toLowerCase().split(path.sep);
  for (const parts of reservedPaths(name)) {
    for (let n = 0; n < parts.length; n++) {
      const parent = parts.slice(0, n);
      if (parent.every((part, i) => segments[segments.length - n + i] === part) && hasPath(dir, parts.slice(n))) return true;
    }
  }
  return false;
}

export type LiveStoreRelation = 'is' | 'inside' | 'contains' | null;

/** How p relates to today's store: is it, sits inside it, or holds it. `stores` defaults to knownStores(). */
export function relationToLiveStore(p: string, stores: string[] = knownStores()): LiveStoreRelation {
  return relationTo(p, stores, STORE_NAME);
}

/** How p relates to a .humanctl/<name> folder, by name and by (device, inode) against each of `stores`. */
function relationTo(p: string, stores: string[], name: string): LiveStoreRelation {
  const abs = path.resolve(p);
  const real = realish(abs);
  const named = byName(abs, name) ?? byName(real, name);
  if (named) return named;
  const own = idOf(abs);
  const mine = chain(abs);
  for (const store of stores) {
    const storeId = idOf(store);
    if (!storeId) {
      // No store there now: compare the paths, so a store that appears later is still kept apart.
      const s = realish(store);
      if (real === s) return 'is';
      if (real.startsWith(s + path.sep)) return 'inside';
      if (s.startsWith(real + path.sep)) return 'contains';
      continue;
    }
    const hit = mine.find((c) => same(c.id, storeId));
    if (hit) return hit.up === 0 && own ? 'is' : 'inside';
    if (own && chain(store).some((c) => c.up > 0 && same(c.id, own))) return 'contains';
  }
  if (own && (holdsStoreByName(abs, name) || (real !== abs && holdsStoreByName(real, name)))) return 'contains';
  return null;
}

export class LiveStoreError extends Error {
  readonly relation: Exclude<LiveStoreRelation, null>;
  constructor(what: string, p: string, relation: Exclude<LiveStoreRelation, null>) {
    const how = relation === 'is' ? 'it is' : relation === 'inside' ? 'it is inside' : 'it contains';
    super(`refusing ${what} ${p}: ${how} today's store (a folder named .humanctl/hub), which the new app never writes. Copy the store to a folder with another name first, or pick another folder.`);
    this.name = 'LiveStoreError';
    this.relation = relation;
  }
}

/** Throws LiveStoreError when p is, is inside, or contains today's store. */
export function refuseLiveStore(p: string, what: string, stores?: string[]): void {
  const r = relationToLiveStore(p, stores);
  if (r) throw new LiveStoreError(what, p, r);
}

/** The new server's data folder as $HOME places it, and every place it can be for this account (as knownStores). */
export function serverFolderDir(home: string = process.env.HOME || os.homedir()): string {
  return path.join(home, STORE_PARENT, 'public', SERVER_FOLDER);
}
export function knownServerFolders(): string[] {
  return knownStores().flatMap((s) => [path.join(path.dirname(s), SERVER_FOLDER), path.join(path.dirname(s), 'public', SERVER_FOLDER)]);
}

export class ServerFolderError extends Error {
  readonly relation: Exclude<LiveStoreRelation, null>;
  constructor(what: string, p: string, relation: Exclude<LiveStoreRelation, null>) {
    const how = relation === 'is' ? 'it is' : relation === 'inside' ? 'it is inside' : 'it contains';
    super(`refusing ${what} ${p}: ${how} the server's own data folder (.humanctl/public/server or .humanctl/server), which a throwaway never makes or serves. Pick a new or empty folder of its own.`);
    this.name = 'ServerFolderError';
    this.relation = relation;
  }
}

/**
 * Throws ServerFolderError when p is, is inside, or contains a reserved server data folder, by name
 * at any path and any case, and by (device, inode) up the tree, whether or not that folder exists yet. For a
 * throwaway server, which must never make or serve the live store.
 */
export function refuseServerFolder(p: string, what: string, folders: string[] = knownServerFolders()): void {
  const r = relationTo(p, folders, SERVER_FOLDER);
  if (r) throw new ServerFolderError(what, p, r);
}
