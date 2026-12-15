// Detect interrupted page loads and decide when to enable the light page.

import { describe, expect, it } from 'vitest';

import { lifeLight, lifeLine, lifeRead } from '../src/lib/life';

describe('life', () => {
  it('reads the record of the load before as stopped, quick or neither', () => {
    expect(lifeRead(null, 1000)).toEqual({ died: false, quick: false, deaths: 0 });
    expect(lifeRead({ t0: 1000, at: 4000, vis: 'visible', end: '', deaths: 1 }, 9000)).toEqual({ died: true, quick: true, deaths: 2 });
    // A page that ended the normal way, or a tab the phone dropped in the background, is not a stop.
    expect(lifeRead({ t0: 1000, at: 4000, vis: 'visible', end: 'pagehide' }, 9000)).toEqual({ died: false, quick: false, deaths: 0 });
    expect(lifeRead({ t0: 1000, at: 4000, vis: 'hidden', end: '' }, 9000)).toEqual({ died: false, quick: false, deaths: 0 });
    // A stop after a long life breaks the run; an old record says nothing.
    expect(lifeRead({ t0: 1000, at: 90_000, vis: 'visible', end: '', deaths: 1 }, 95_000)).toEqual({ died: true, quick: false, deaths: 0 });
    expect(lifeRead({ t0: 1000, at: 4000, vis: 'visible', end: '' }, 4000 + 31 * 60_000).died).toBe(false);
  });

  it('turns the light page on after two quick stops, and keeps a stored choice for its build only', () => {
    expect(lifeLight(null, 1, 'b1')).toBe(false);
    expect(lifeLight(null, 2, 'b1')).toBe(true);
    expect(lifeLight({ build: 'b1' }, 0, 'b1')).toBe(true);
    expect(lifeLight({ build: 'b0' }, 0, 'b1')).toBe(false);
  });

  it('writes the crumbs as one short line', () => {
    expect(lifeLine([[0, 'boot', 'reload'], [212, 'state', '190'], [260, 'painted', '']])).toBe('0 boot reload, 212 state 190, 260 painted');
  });
});
