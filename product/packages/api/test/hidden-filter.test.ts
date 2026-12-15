// The server and browser must agree on the hidden-post filter.


import { describe, expect, it } from 'vitest';

import { hiddenFilterHas, hiddenFilterMake } from '../src/hidden-filter.ts';

describe('hidden filter', () => {
  it('has every key it was made from, says no for most others, and grows with the keys', () => {
    const keys = Array.from({ length: 300 }, (_, i) => `post:host-${i % 7}/ws/id-${i}`);
    const f = hiddenFilterMake(keys);
    expect(f.startsWith('8192.')).toBe(true);
    expect(keys.every((k) => hiddenFilterHas(f, k))).toBe(true);
    const others = Array.from({ length: 2000 }, (_, i) => `post:else/ws/id-${i}`).filter((k) => hiddenFilterHas(f, k));
    expect(others.length).toBeLessThan(10);
    expect(hiddenFilterMake(['post:a/b/c'])).toMatch(/^256\.[0-9a-f]{64}$/);
  });

  it('says nothing is hidden for "0.", and everything for a missing or malformed filter', () => {
    expect(hiddenFilterMake([])).toBe('0.');
    expect(hiddenFilterHas('0.', 'post:a/b/c')).toBe(false);
    for (const bad of [null, '', 'x', '256.zz', '128.00', '256.0']) expect(hiddenFilterHas(bad, 'post:a/b/c')).toBe(true);
  });
});
