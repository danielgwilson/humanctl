// Request the Taste profile with ?hidden=1 while Hidden is on so it can name hidden boards.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '../src/lib/api';
import { showHidden } from '../src/lib/hidden';

afterEach(() => { vi.unstubAllGlobals(); });

describe('the Taste profile read', () => {
  it('asks with ?hidden=1 once hidden things show', async () => {
    const urls: string[] = [];
    // The little of a browser that showing hidden things touches (its feed copy and listeners): plain Node has none.
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      location: { hash: '' }, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => true,
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
    });
    vi.stubGlobal('fetch', async (u: string) => { urls.push(u); return new Response(JSON.stringify({ profile: {} }), { status: 200, headers: { 'content-type': 'application/json' } }); });
    await api.tasteProfile();
    showHidden('taste');
    await api.tasteProfile();
    expect(urls).toEqual(['/api/taste-profile', '/api/taste-profile?hidden=1']);
  });
});
