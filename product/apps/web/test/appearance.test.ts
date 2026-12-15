// The head script in index.html applies stored choices before first paint. Compare its accent labels
// and hidden mark colors against src/lib/appearance.ts.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { describe, expect, it } from 'vitest';

import { ACCENTS, labelOn, nearPink } from '../src/lib/appearance';
import { parse, pathOf } from '../src/lib/route';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'index.html'), 'utf8');
const head = /<script>\s*([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';

interface Root { attrs: Record<string, string>; props: Record<string, string> }
function boot(store: Record<string, string>, metas: string[] = ['#ffffff', '#1c1c1e']): { root: Root; metas: Array<Record<string, string>> } {
  const root: Root = { attrs: {}, props: {} };
  const metaEls = metas.map((content) => ({ a: { content } as Record<string, string> }));
  const sandbox = {
    window: { localStorage: { getItem: (k: string) => store[k] ?? null } },
    document: {
      documentElement: {
        setAttribute: (k: string, v: string) => { root.attrs[k] = v; },
        style: { setProperty: (k: string, v: string) => { root.props[k] = v; } },
      },
      querySelectorAll: () => metaEls.map((m) => ({ getAttribute: (k: string) => m.a[k] ?? null, setAttribute: (k: string, v: string) => { m.a[k] = v; } })),
    },
    Math, String, parseInt,
  };
  vm.runInNewContext(head, sandbox);
  return { root, metas: metaEls.map((m) => m.a) };
}

/** The head script's own label and pink test, run on one color through a stored custom accent. */
function headPick(hex: string): { on: string; pink: boolean } {
  const { root } = boot({ 'hub:accent': 'custom', 'hub:accent-custom': hex });
  return { on: root.props['--accent-custom-on'] ?? '', pink: root.props['--accent-custom-hidden'] !== undefined };
}

describe('a picked color', () => {
  const colors = ['#FF3B30', '#FF9500', '#FFCC00', '#30B0C7', '#32ADE6', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#A2845E', '#8E8E93', '#2E8B57', '#FFFFFF', '#000000', '#E91E63', '#C71585', '#FF6B6B'];
  it.each(colors)('%s: the head script and the page agree', (hex) => {
    expect(headPick(hex)).toEqual({ on: labelOn(hex), pink: nearPink(hex) });
  });
  it('uses dark labels on light fills and white labels on Indigo', () => {
    expect(labelOn('#FFCC00')).toBe('#1C1C1E');
    expect(labelOn('#FF9500')).toBe('#1C1C1E');
    expect(labelOn('#5856D6')).toBe('#FFFFFF');
    expect(labelOn('#007AFF')).toBe('#FFFFFF');
  });
  it('turns hidden marks indigo only beside pink and red', () => {
    expect(nearPink('#FF2D55')).toBe(true);
    expect(nearPink('#FF3B30')).toBe(true);
    expect(nearPink('#5856D6')).toBe(false);
    expect(nearPink('#8E8E93')).toBe(false);
  });
});

describe('the head script', () => {
  it('sets nothing for the defaults: Automatic, Indigo, the looks off, the tray swipe', () => {
    const { root, metas } = boot({});
    expect(root.attrs).toEqual({ 'data-swipe': 'tray' });
    expect(metas.map((m) => m.content)).toEqual(['#ffffff', '#1c1c1e']);
  });
  it('sets the theme, the accent and the looks, and forces theme-color', () => {
    const { root, metas } = boot({ 'hub:theme': 'dark', 'hub:accent': 'teal', 'hub:tile-badge': 'on', 'hub:pull-mark': 'accent', 'hub:swipe': 'blocks' });
    expect(root.attrs).toEqual({ 'data-theme': 'dark', 'data-accent': 'teal', 'data-tile-badge': 'on', 'data-pull-mark': 'accent', 'data-swipe': 'blocks' });
    expect(metas).toEqual([{ content: '#1C1C1E', 'data-sys': '#ffffff' }, { content: '#1C1C1E', 'data-sys': '#1c1c1e' }]);
  });
  it('ignores what it does not know, and a custom accent with no color falls back to Indigo', () => {
    const { root } = boot({ 'hub:theme': 'sepia', 'hub:accent': 'green', 'hub:tile-badge': 'yes', 'hub:pull-mark': 'on' });
    expect(root.attrs).toEqual({ 'data-swipe': 'tray' });
    expect(boot({ 'hub:accent': 'custom', 'hub:accent-custom': 'blue' }).root.attrs['data-accent']).toBeUndefined();
    expect(boot({ 'hub:accent': 'indigo' }).root.attrs['data-accent']).toBeUndefined();
  });
  it('knows every accent the page offers', () => {
    for (const a of ACCENTS.filter((x) => x !== 'indigo')) expect(boot({ 'hub:accent': a }).root.attrs['data-accent']).toBe(a);
  });
  it('draws a picked color as picked, upper case', () => {
    const { root } = boot({ 'hub:accent': 'custom', 'hub:accent-custom': '#2e8b57' });
    expect(root.attrs['data-accent']).toBe('custom');
    expect(root.props).toEqual({ '--accent-custom': '#2E8B57', '--accent-custom-on': '#FFFFFF' });
  });
});

describe('the address', () => {
  it('/settings is the Settings screen; /settings/x is not', () => {
    expect(parse('/settings')).toEqual({ screen: 'settings' });
    expect(pathOf({ screen: 'settings' })).toBe('/settings');
    expect(parse('/settings/x')).toEqual({ screen: 'feed' });
  });
});
