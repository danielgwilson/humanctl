// A re-render during the countdown continues filling from the current progress and meets the same
// deadline. A new countdown starts at the left (packages/ui run-handoff.tsx).

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { RunHandoff } from '@humanctl/ui/blocks/run-handoff';

const draw = (key: number): string => {
  const html = renderToStaticMarkup(createElement(RunHandoff, {
    done: { title: 'Brand', sub: '3 answered' },
    state: { kind: 'end', title: 'That’s everything', text: 'No board has a card left to answer.' },
    main: { label: 'Opening in 2', onClick: () => undefined },
    more: [],
    fill: { from: 0, ms: 3000, key },
  }));
  return /class="run-handoff-bar"[^>]*style="([^"]*)"/.exec(html)?.[1] ?? '';
};

describe('the count’s fill', () => {
  it('starts where the count is when drawn mid-count', () => {
    const style = draw(Date.now() + 1200);
    expect(style).toContain('animation-duration:3000ms');
    const delay = Number(/animation-delay:(-?\d+)ms/.exec(style)?.[1]);
    expect(delay).toBeLessThanOrEqual(-1750);
    expect(delay).toBeGreaterThanOrEqual(-1850);
  });
  it('starts at the left for a new count', () => {
    expect(draw(Date.now() + 3100)).not.toContain('animation-delay');
  });
});
