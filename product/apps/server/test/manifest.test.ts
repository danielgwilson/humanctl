// The install files of the page (apps/web/public): the manifest parses, names icons that exist at the sizes it
// claims, matches index.html's light theme-color, and the server serves it with the manifest type, signed in or not.

import fs from 'node:fs';
import path from 'node:path';

import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { tempDir, testApp } from './helpers.ts';

const PUBLIC = path.resolve(import.meta.dirname, '../../web/public');
const INDEX = fs.readFileSync(path.resolve(import.meta.dirname, '../../web/index.html'), 'utf8');

type Icon = { src: string; sizes: string; type: string; purpose: string };
const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8')) as {
  name: string; start_url: string; scope: string; id: string; display: string; theme_color: string; background_color: string; icons: Icon[];
};

describe('web app manifest', () => {
  it('opens at the root in a standalone window', () => {
    expect(manifest).toMatchObject({ name: 'humanctl', start_url: '/', scope: '/', id: '/', display: 'standalone' });
  });

  it('names icons that exist at the sizes it claims, with a maskable one', () => {
    for (const icon of manifest.icons) {
      const png = PNG.sync.read(fs.readFileSync(path.join(PUBLIC, icon.src.replace(/^\//, ''))));
      expect(`${png.width}x${png.height}`, icon.src).toBe(icon.sizes);
      expect(icon.type).toBe('image/png');
    }
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
  });

  it('has an opaque 180x180 apple-touch-icon and the link tags that use it', () => {
    const png = PNG.sync.read(fs.readFileSync(path.join(PUBLIC, 'apple-touch-icon.png')));
    expect([png.width, png.height]).toEqual([180, 180]);
    for (let i = 3; i < png.data.length; i += 4) if (png.data[i] !== 255) throw new Error(`transparent pixel at byte ${i}`);
    expect(INDEX).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"');
    expect(INDEX).toContain('rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials"');
  });

  it('uses the light theme-color of index.html for the launch color', () => {
    const light = /<meta name="theme-color" content="(#[0-9a-fA-F]{6})" media="\(prefers-color-scheme: light\)"/.exec(INDEX)?.[1];
    expect(light).toBeTruthy();
    expect(manifest.theme_color.toLowerCase()).toBe(light?.toLowerCase());
    expect(manifest.background_color.toLowerCase()).toBe(light?.toLowerCase());
  });

  it('is served as application/manifest+json, with its icons, signed in and signed out', async () => {
    const dist = tempDir('web');
    for (const f of fs.readdirSync(PUBLIC)) fs.copyFileSync(path.join(PUBLIC, f), path.join(dist, f));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    const t = testApp({ webDist: dist });
    for (const headers of [t.asUser(), {}]) {
      const m = await t.app.request('/manifest.webmanifest', { headers });
      expect(m.status).toBe(200);
      expect(m.headers.get('content-type')).toBe('application/manifest+json');
      expect(JSON.parse(await m.text())).toEqual(manifest);
      for (const icon of [...manifest.icons.map((i) => i.src), '/apple-touch-icon.png']) {
        const r = await t.app.request(icon, { headers });
        expect(r.status, icon).toBe(200);
        expect(r.headers.get('content-type')).toBe('image/png');
      }
    }
    const page = await t.app.request('/', { headers: t.asUser() });
    expect(page.headers.get('content-security-policy')).toContain("manifest-src 'self'");
  });
});
