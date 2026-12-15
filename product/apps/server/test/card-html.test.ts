// The board's HTML card endpoint returns a separate sandboxed document with the board's styles and embedded
// pictures. Enforce the same host and Hidden checks as the board read.

import crypto from 'node:crypto';

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { boardCss, budgeted, ByteCache, CARD_CSP, cardDocument, DOC_INLINE_MAX } from '../src/files/card-html.ts';
import { testApp } from './helpers.ts';

const SPEC = { meta: { title: 'Mockups', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
  { id: 'h1', n: 1, kind: 'html', title: 'Hero', ratio: 1.5, call: { v: 'love', why: 'sealed-reason-7' }, calls: { guest: { v: 'like', why: 'guest-reason-9' } }, html: '<style>.x{color:red}</style><div class="x" style="padding:8px">Hi</div><script>alert(1)</script>' },
  { id: 'p1', n: 2, title: 'A picture', file: 'img/a.png' },
] }] }] };

describe('card html', () => {
  it('serves the card under its own CSP, an opaque sandbox, with the tokens and the face', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: SPEC })).status).toBe(200);
    const r = await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser());
    expect(r.status).toBe(200);
    const csp = r.headers.get('content-security-policy')!;
    // The sandbox isolates the origin, blocks scripts and allows only embedded pictures.
    expect(csp).toBe(CARD_CSP);
    expect(csp.split('; ')).toEqual(['sandbox', "default-src 'none'", "style-src 'unsafe-inline'", 'img-src data:', 'font-src data:', "base-uri 'none'", "connect-src 'none'", "form-action 'none'", "frame-ancestors 'self'"]);
    const doc = await r.text();
    expect(doc).not.toContain('<base');
    expect(doc).toContain(':where(*,*::before,*::after){box-sizing:border-box}');
    expect(doc).toContain('<div class="htm"><div class="htm-in"><style>.x{color:red}</style><div class="x" style="padding:8px">Hi</div><script>alert(1)</script></div></div>');
    // Match the board's 17px/22px typography using --f-t.
    expect(doc).toContain(':where(html){font:400 17px/22px var(--f-t);letter-spacing:-.43px;');
    expect(doc).toContain('--raise:var(--field)');
    // Nothing of the card's prediction is in it.
    expect(doc).not.toMatch(/sealed-reason-7|guest-reason-9/);
    expect(await (await t.req('GET', '/api/boards/b1/cards/h1/html?theme=dark', t.asUser())).text()).toMatch(/^<!doctype html><html data-theme="dark">/);
    // Not an html card, or no such card or board.
    expect((await t.req('GET', '/api/boards/b1/cards/p1/html', t.asUser())).status).toBe(404);
    expect((await t.req('GET', '/api/boards/b1/cards/zz/html', t.asUser())).status).toBe(404);
    expect((await t.req('GET', '/api/boards/none/cards/h1/html', t.asUser())).status).toBe(404);
  });

  it('follows the board read: its own host\'s token, a hidden board', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: SPEC });
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html', t.asToken(token))).status).toBe(200);
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html', t.asToken(await t.issue('vm')))).status).toBe(403);
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'board', key: 'b1', hidden: true } }]);
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser())).status).toBe(403);
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html?hidden=1', t.asUser())).status).toBe(200);
    // The token of the board's own host reads its hidden board's card; another host's does not.
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html', t.asToken(token))).status).toBe(200);
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html', t.asToken(await t.issue('vm')))).status).toBe(403);
  });

  it('puts the card\'s pictures and fonts in its document from the board\'s files, after the board\'s hidden check', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const data = `data:image/png;base64,${png}`;
    const html = '<img src="img/a.png" srcset="./img/a.png 1x, /api/boards/b1/files/img/a.png 2x"><div style="background:url(\'img/a.png?v=2#x\')"></div>'
      + '<img src="data:image/png;base64,AA"><img src="img/none.png"><img src="../b2/files/img/a.png"><img src="notes.txt"><img src="/api/files/mac/w/a1"><img src="https://example.com/a.png">';
    const css = "@font-face{font-family:F;src:url('fonts/f.woff2') format('woff2')} .x{background:url(img/a.png)}";
    const spec = { meta: { title: 'Mockups', voterMode: 'solo', css }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'h1', n: 1, kind: 'html', title: 'Hero', html }] }] }] };
    const uploads = [['img/a.png', png], ['fonts/f.woff2', Buffer.from('wOF2').toString('base64')], ['notes.txt', Buffer.from('hi').toString('base64')]] as const;
    for (const [p, content] of uploads) {
      expect((await t.req('POST', '/api/boards/b1/files', t.asToken(token), { path: p, content })).status, p).toBe(200);
    }
    // The board put names the uploaded files so they can be served.
    const files = Object.fromEntries(uploads.map(([p, b64]) => [p, crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex')]));
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec, files })).status).toBe(200);
    const doc = await (await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser())).text();
    // Every local picture address it holds a file for: src, srcset (relative, ./ and its files address), CSS url() with a
    // query and a fragment; the board's CSS too, and its font. An address it holds none for, one stepping out of its
    // folder, a non-picture, another app path and another site's stay as written; the CSP loads none of them.
    expect(doc).toContain(`<img src="${data}" srcset="${data} 1x, ${data} 2x"><div style="background:url('${data}')"></div>`);
    expect(doc).toContain('<img src="data:image/png;base64,AA"><img src="img/none.png"><img src="../b2/files/img/a.png"><img src="notes.txt"><img src="/api/files/mac/w/a1"><img src="https://example.com/a.png">');
    expect(doc).toContain(`@font-face{font-family:F;src:url('data:font/woff2;base64,${Buffer.from('wOF2').toString('base64')}') format('woff2')} .x{background:url(${data})}`);
    // A hidden board: the person's card without ?hidden=1 is refused before any file is read; with it, the same document.
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'board', key: 'b1', hidden: true } }]);
    expect((await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser())).status).toBe(403);
    expect(await (await t.req('GET', '/api/boards/b1/cards/h1/html?hidden=1', t.asUser())).text()).toContain(`<img src="${data}"`);
  });

  it('keeps external stylesheets out of board documents, including Google Fonts', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const fonts = 'https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@400;600&display=swap';
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: { ...SPEC, meta: { ...SPEC.meta, fonts } } });
    expect(await (await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser())).text()).not.toContain('<link');
    await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: { ...SPEC, meta: { ...SPEC.meta, fonts: 'https://evil.example/x.css' } } });
    expect(await (await t.req('GET', '/api/boards/b2/cards/h1/html', t.asUser())).text()).not.toContain('<link');
  });

  it('serves the board\'s meta.css (what boards put <dir> sends) in its cards, safe inside <style>', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const spec = { ...SPEC, meta: { ...SPEC.meta, css: '/*mock-css*/ .x{color:blue} </style><script>alert(1)</script>' } };
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec })).status).toBe(200);
    const doc = await (await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser())).text();
    expect(doc).toContain('<style>/*mock-css*/ .x{color:blue} <\\/style><script>alert(1)</script></style></head>');
  });

  it('takes the CSS a board\'s agent added to its built page, and only that', () => {
    const page = '<style>body{background:var(--ground)} .dk{color:red} /*dsport-css*/ .mk{color:#121212} .mk .nav{display:flex}</style><style>.other{x:1}</style><style>/*fix-css*/ .y{z:2}</style>';
    expect(boardCss(page)).toBe('/*dsport-css*/ .mk{color:#121212} .mk .nav{display:flex}\n/*fix-css*/ .y{z:2}');
    expect(boardCss('<style>body{}</style>')).toBe('');
    expect(cardDocument({ html: '<p>x</p>', css: '.a{}' })).toMatch(/<style>\.a\{\}<\/style><\/head><body><div class="htm"><div class="htm-in"><p>x<\/p><\/div><\/div><\/body><\/html>$/);
  });

  it('inlines at most 16 MB into one card document: a picture named many times stops there, the rest stay as written', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const big = Buffer.alloc(2 * 1024 * 1024, 7).toString('base64');
    expect((await t.req('POST', '/api/boards/b1/files', t.asToken(token), { path: 'img/big.png', content: big })).status).toBe(200);
    const html = Array.from({ length: 10 }, () => '<img src="img/big.png">').join('');
    const spec = { meta: { title: 'Heavy', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'h1', n: 1, kind: 'html', title: 'Heavy', html }] }] }] };
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec, files: { 'img/big.png': crypto.createHash('sha256').update(Buffer.from(big, 'base64')).digest('hex') } })).status).toBe(200);
    const doc = await (await t.req('GET', '/api/boards/b1/cards/h1/html', t.asUser())).text();
    const uri = `data:image/png;base64,${big}`.length;
    const fit = Math.floor(DOC_INLINE_MAX / uri);
    expect([doc.split('src="data:image/png;base64,').length - 1, doc.split('src="img/big.png"').length - 1]).toEqual([fit, 10 - fit]);
    expect(doc.length).toBeLessThan(DOC_INLINE_MAX + 64 * 1024);
  });

  it('spends one budget per document, and holds the picture cache under its byte cap, oldest out first', () => {
    const inline = budgeted(() => 'data:x;12345', 25);
    expect([inline('a'), inline('b'), inline('c')]).toEqual(['data:x;12345', 'data:x;12345', null]);
    const cache = new ByteCache(100);
    cache.set('a', 'x'.repeat(60));
    cache.set('b', 'y'.repeat(60));
    expect([cache.get('a'), cache.get('b')?.length, cache.bytes]).toEqual([undefined, 60, 60]);
    cache.set('c', 'z'.repeat(30));
    cache.set('huge', 'w'.repeat(200));
    expect([cache.get('huge'), cache.bytes]).toEqual([undefined, 90]);
  });

  it("uses the board's background and raised surface colors in dark mode", () => {
    const doc = cardDocument({ html: '<p>x</p>', css: '' });
    expect(doc).toContain('--bg:#1C1C1E;--grouped:#2C2C2E;--field:#2C2C2E;--sheet:#2C2C2E;--disc:#3A3A3C;');
    expect(doc).not.toContain('--bg:#000000');
  });
});
