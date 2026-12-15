// What counts as today's store: a folder named .humanctl/hub anywhere, in any
// case, and the store under $HOME or under the account's real home, compared
// by folder identity.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { knownStores, LiveStoreError, openDataFolder, refuseLiveStore, refuseServerFolder, relationToLiveStore, ServerFolderError } from '../src/index.ts';
import { tempDir } from './fixture.ts';

const HOME0 = process.env.HOME;
afterEach(() => { process.env.HOME = HOME0; });

describe('the store guard', () => {
  it.each(['.humanctl/public/server', '.HumanCtl/Public/SERVER', '.humanctl/server'])('protects %s under a different home, even through an alias', (location) => {
    const former = tempDir('former');
    const home = tempDir('current');
    process.env.HOME = home;
    const server = path.join(former, location);
    const alias = path.join(home, 'alias');
    const check = (file: string, relation: 'is' | 'inside' | 'contains'): void => {
      let error: unknown;
      try { refuseServerFolder(file, 'throwaway'); } catch (e) { error = e; }
      expect(error).toBeInstanceOf(ServerFolderError);
      expect(error).toMatchObject({ relation });
    };
    check(server, 'is');
    check(path.join(server, 'pending'), 'inside');
    expect(fs.existsSync(server)).toBe(false);
    fs.mkdirSync(server, { recursive: true });
    fs.symlinkSync(server, alias);
    check(alias, 'is');
    check(path.join(alias, 'pending'), 'inside');
    check(former, 'contains');
    for (let up = path.dirname(server); up !== former; up = path.dirname(up)) check(up, 'contains');
    const parentLink = path.join(home, 'parent');
    fs.symlinkSync(path.dirname(server), parentLink);
    check(parentLink, 'contains');
    expect(() => refuseServerFolder(path.join(former, 'public', 'server'), 'throwaway')).not.toThrow();
    expect(() => refuseServerFolder(path.join(former, '.humanctl', 'public', 'server-copy'), 'throwaway')).not.toThrow();
    expect(fs.readdirSync(server)).toEqual([]);
  });

  it('refuses a .humanctl/hub folder that $HOME does not point at', () => {
    const a = tempDir('A');
    process.env.HOME = tempDir('B');
    const store = path.join(a, '.humanctl', 'hub');
    fs.mkdirSync(store, { recursive: true });
    expect(relationToLiveStore(store)).toBe('is');
    expect(relationToLiveStore(path.join(store, 'next'))).toBe('inside');
    expect(relationToLiveStore(path.join(a, '.HUMANCTL', 'Hub'))).toBe('is');
    expect(relationToLiveStore(path.join(a, '.humanctl'))).toBe('contains');
    expect(relationToLiveStore(a)).toBe('contains');
    expect(relationToLiveStore(path.join(a, 'other'))).toBeNull();
    expect(() => openDataFolder(store)).toThrow(LiveStoreError);
    expect(fs.readdirSync(store)).toEqual([]);
  });

  it('checks protected names without probing outside an isolated HOME', () => {
    process.env.HOME = tempDir('elsewhere');
    const real = path.join(os.userInfo().homedir, '.humanctl', 'hub');
    expect(knownStores()).not.toContain(real);
    expect(knownStores()).toContain(path.join(process.env.HOME, '.humanctl', 'hub'));
    expect(relationToLiveStore(path.join(real, 'x'))).toBe('inside');
  });

  it('compares folders by device and inode, so a second name for a store is caught', () => {
    const root = tempDir('ino');
    const store = path.join(root, 'plain-name');
    fs.mkdirSync(path.join(store, 'decks'), { recursive: true });
    const alias = path.join(tempDir('alias'), 'looks-unrelated');
    fs.symlinkSync(store, alias);
    expect(relationToLiveStore(alias, [store])).toBe('is');
    expect(relationToLiveStore(path.join(alias, 'decks'), [store])).toBe('inside');
    expect(relationToLiveStore(path.join(alias, 'decks', 'new'), [store])).toBe('inside');
    expect(relationToLiveStore(root, [store])).toBe('contains');
    expect(relationToLiveStore(path.join(root, 'sibling'), [store])).toBeNull();
    expect(() => refuseLiveStore(alias, 'data folder', [store])).toThrow(/it is today's store/);
  });
});
