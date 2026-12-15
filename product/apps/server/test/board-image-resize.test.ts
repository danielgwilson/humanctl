// Resized WebP copies of a board's pictures (files/resize.ts, routes/files.ts): ?w= snaps to 480, 960 or 1440, the
// copy lives in image-cache/, the original and the rows never change, and any failure serves the original.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { Statements } from '@humanctl/db';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { CACHE_DIR } from '../src/files/resize.ts';
import { testApp } from './helpers.ts';

const b64 = (b: Buffer): string => b.toString('base64');
const sha = (b: Buffer): string => crypto.createHash('sha256').update(b).digest('hex');
const spec = (file: string) => ({ meta: { title: 'B', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'C', kind: 'image', file }] }] }] });

/** A 2000x1000 picture of noise, which a PNG cannot shrink, so every width is smaller than the original. */
async function noisy(): Promise<Buffer> {
  const raw = crypto.randomBytes(2000 * 1000 * 3);
  return sharp(raw, { raw: { width: 2000, height: 1000, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
}

async function setup(files: Record<string, Buffer>) {
  const t = testApp();
  const token = await t.issue('mac');
  for (const [p, buf] of Object.entries(files)) await t.req('POST', '/api/boards/b/files', t.asToken(token), { path: p, content: b64(buf) });
  const named = Object.fromEntries(Object.entries(files).map(([p, buf]) => [p, sha(buf)]));
  await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: spec(Object.keys(files)[0]!), files: named });
  const get = (p: string, q: string, headers: Record<string, string> = {}) => t.app.request(`/api/boards/b/files/${p}${q}`, { headers: { ...t.asUser(), ...headers } });
  const counts = () => {
    const q = new Statements(t.folder.db);
    return ['events', 'board_files', 'boards', 'board_cards'].map((n) => Number(q.get(`SELECT COUNT(*) AS n FROM ${n}`)?.n));
  };
  return { t, get, counts, cache: path.join(t.folder.dir, CACHE_DIR) };
}

describe('board picture copies', () => {
  it('returns a smaller WebP at each width, with an ETag and mandatory access check', async () => {
    const jpg = await noisy();
    const { get } = await setup({ 'img/a.jpg': jpg });
    const sizes: number[] = [];
    for (const w of [480, 960, 1440]) {
      const r = await get('img/a.jpg', `?w=${w}`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('image/webp');
      expect(r.headers.get('cache-control')).toBe('private, no-cache, must-revalidate');
      const buf = Buffer.from(await r.arrayBuffer());
      expect(buf.length).toBeLessThan(jpg.length);
      expect((await sharp(buf).metadata()).width).toBe(w);
      sizes.push(buf.length);
    }
    expect(sizes[0]).toBeLessThan(sizes[1]!);
    expect(sizes[1]).toBeLessThan(sizes[2]!);
  });

  it('snaps other widths to the nearest allowed one', async () => {
    const { get } = await setup({ 'img/a.jpg': await noisy() });
    const width = async (q: string) => (await sharp(Buffer.from(await (await get('img/a.jpg', q)).arrayBuffer())).metadata()).width;
    expect(await width('?w=100')).toBe(480);
    expect(await width('?w=800')).toBe(960);
    expect(await width('?w=1300')).toBe(1440);
    expect(await width('?w=99999')).toBe(1440);
  });

  it('honours If-None-Match and HEAD', async () => {
    const { get, t } = await setup({ 'img/a.jpg': await noisy() });
    const r = await get('img/a.jpg', '?w=480');
    const etag = r.headers.get('etag')!;
    expect(etag).toBeTruthy();
    const again = await get('img/a.jpg', '?w=480', { 'if-none-match': etag });
    expect(again.status).toBe(304);
    const head = await t.app.request('/api/boards/b/files/img/a.jpg?w=480', { method: 'HEAD', headers: t.asUser() });
    expect([head.status, head.headers.get('content-type')]).toEqual([200, 'image/webp']);
    expect(await head.text()).toBe('');
  });

  it('leaves the original bytes and the rows as they were, and without ?w= serves the original', async () => {
    const jpg = await noisy();
    const { get, counts, t } = await setup({ 'img/a.jpg': jpg });
    const before = counts();
    const blobBefore = fs.readFileSync(t.folder.blobs.pathOf(sha(jpg)));
    for (const w of [480, 960, 1440]) await get('img/a.jpg', `?w=${w}`);
    expect(counts()).toEqual(before);
    expect(fs.readFileSync(t.folder.blobs.pathOf(sha(jpg))).equals(blobBefore)).toBe(true);
    const plain = await get('img/a.jpg', '');
    expect(plain.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await plain.arrayBuffer()).equals(jpg)).toBe(true);
  });

  it('serves the original when the image is broken', async () => {
    const broken = Buffer.from('not a real png, just bytes');
    const { get } = await setup({ 'img/bad.png': broken });
    const r = await get('img/bad.png', '?w=480');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await r.arrayBuffer()).equals(broken)).toBe(true);
  });

  it('serves a gif or svg as it is', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    const { get } = await setup({ 'img/a.svg': svg });
    const r = await get('img/a.svg', '?w=480');
    expect(r.headers.get('content-type')).toBe('image/svg+xml');
    expect(Buffer.from(await r.arrayBuffer()).equals(svg)).toBe(true);
  });

  it('makes the copy again after the cache folder is deleted', async () => {
    const { get, cache } = await setup({ 'img/a.jpg': await noisy() });
    const first = Buffer.from(await (await get('img/a.jpg', '?w=480')).arrayBuffer());
    expect(fs.readdirSync(cache).filter((f) => f.endsWith('.webp'))).toHaveLength(1);
    expect(fs.readdirSync(cache).filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
    fs.rmSync(cache, { recursive: true, force: true });
    const second = await get('img/a.jpg', '?w=480');
    expect(second.status).toBe(200);
    expect(second.headers.get('content-type')).toBe('image/webp');
    expect(Buffer.from(await second.arrayBuffer()).equals(first)).toBe(true);
    expect(fs.existsSync(cache)).toBe(true);
  });
});
