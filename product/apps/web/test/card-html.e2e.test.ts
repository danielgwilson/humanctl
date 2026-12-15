// Render the agent's HTML in a separate document at GET /api/boards/<board>/cards/<card>/html.
// Its policy allows inline styles, style blocks and board tokens while blocking scripts. A srcdoc
// frame inherits the parent policy (routes/web.ts, pageCsp) and loses the inline styles.

import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import type { Browser, Frame, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const CARD = '<style>.box{background:rgb(255,0,0)}</style>'
  + '<div class="box" id="b" style="height:100%;border-top:6px solid rgb(0,255,0)"><p id="ink" style="color:var(--ink);margin:0">Styled</p><p id="plain" style="margin:0">Plain</p></div>'
  + "<script>document.getElementById('b').style.background='rgb(0,0,255)';document.title='ran'</script>";
const BOARD = { meta: { title: 'Card styles', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
  { id: 'h1', n: 1, kind: 'html', title: 'Styled card', ratio: 1.6, html: CARD },
  { id: 'h2', n: 2, kind: 'html', title: 'Second card', ratio: 1.6, html: '<p>Two</p>' },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const put = s.cli(['boards', 'put', '-', '--id', 'cardcss'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/**
 * Model a gateway with a SameSite=Lax session cookie. Set gw=1 on the first response and
 * redirect /api/ requests without the cookie to /signin. Forward other requests unchanged,
 * including the Host header.
 */
async function gateway(target: string): Promise<{ url: string; refused: string[]; close: () => Promise<void> }> {
  const t = new URL(target);
  const refused: string[] = [];
  const srv = http.createServer((req, res) => {
    const signed = /(?:^|;\s*)gw=1(?:;|$)/.test(req.headers.cookie ?? '');
    if (/^\/api\//.test(req.url ?? '') && !signed) { refused.push(req.url ?? ''); res.writeHead(302, { location: '/signin' }); res.end(); return; }
    const up = http.request({ host: t.hostname, port: t.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, { ...r.headers, ...(signed ? {} : { 'set-cookie': ['gw=1; Path=/; HttpOnly; SameSite=Lax'] }) });
      r.pipe(res);
    });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, refused, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(() => r()); }) };
}

async function cardFrame(page: Page): Promise<Frame> {
  const el = await page.waitForSelector('iframe[title="Styled card"]', { timeout: 15_000 });
  const frame = await el.contentFrame();
  if (!frame) throw new Error('the card has no frame');
  await frame.waitForSelector('#b', { timeout: 10_000 });
  return frame;
}

describe('an agent HTML card on the page', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`draws with its own styles and the board's tokens, and runs no script (${theme})`, async () => {
      const ctx = await signedIn(browser, s, 'phone-956', theme);
      const page = await ctx.newPage();
      const pageCsp: string[] = [];
      page.on('response', (r) => { if (r.url() === `${s.url}/taste/cardcss`) pageCsp.push(r.headers()['content-security-policy'] ?? ''); });
      await page.goto(`${s.url}/taste/cardcss`);
      const frame = await cardFrame(page);
      // The page is under its own CSP, which allows no inline style.
      expect(pageCsp[0]).toMatch(/style-src 'self' 'nonce-/);
      const got = await frame.evaluate(() => {
        const css = (id: string) => getComputedStyle(document.getElementById(id)!);
        const root = getComputedStyle(document.documentElement);
        return {
          bg: css('b').backgroundColor, border: css('b').borderTopColor, ink: css('ink').color, plain: css('plain').color, font: css('plain').fontFamily, size: [css('plain').fontSize, css('plain').lineHeight], title: document.title,
          scheme: root.colorScheme, ground: [root.backgroundColor, getComputedStyle(document.body).backgroundColor],
        };
      });
      // The document follows the page color scheme and stays transparent over the card background.
      expect([got.scheme, got.ground]).toEqual([theme, ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']]);
      // <style> applies (red, not the script's blue), the inline style applies (the green border), the script did not run.
      expect(got).toMatchObject({ bg: 'rgb(255, 0, 0)', border: 'rgb(0, 255, 0)', title: '' });
      // The board's tokens and the board's ink: black on light, white on dark, for --ink and for text that sets none.
      const ink = theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
      expect([got.ink, got.plain]).toEqual([ink, ink]);
      // Use the board font at 17 px with 22 px line height.
      expect(got.font).toMatch(/^-apple-system/);
      expect(got.size).toEqual(['17px', '22px']);
      // The srcdoc control inherits the page policy and loses inline styles.
      await page.evaluate((html) => {
        const f = document.createElement('iframe');
        f.title = 'srcdoc control'; f.setAttribute('sandbox', ''); f.srcdoc = html;
        document.body.appendChild(f);
      }, BOARD.sections[0]!.families[0]!.items[0]!.html);
      const control = await (await page.waitForSelector('iframe[title="srcdoc control"]')).contentFrame();
      await control!.waitForSelector('#b');
      expect(await control!.evaluate(() => [getComputedStyle(document.getElementById('b')!).backgroundColor, getComputedStyle(document.getElementById('b')!).borderTopStyle]))
        .toEqual(['rgba(0, 0, 0, 0)', 'none']);
      await ctx.close();
    }, 60_000);
  }

  it('renders pictures without scripts in an opaque frame behind a SameSite=Lax gateway', async () => {
    // A board with a picture and a card that shows it (boards put <dir> uploads the picture), and a script.
    const dir = path.join(s.home, 'gw-build');
    fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'img', 'dot.png'), PNG);
    const spec = { meta: { title: 'Gateway', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
      { id: 'g1', n: 1, kind: 'html', title: 'Picture card', ratio: 1.6, html: '<img id="pic" src="img/dot.png" style="width:40px;height:40px"><div id="bg" style="width:4px;height:4px;background:url(img/dot.png)"></div><script>document.title="ran"</script>' },
      { id: 'g2', n: 2, title: 'The picture', file: 'img/dot.png' },
    ] }] }] };
    fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(spec).replace(/<\//g, '<\\/')}</script>`);
    const put = s.cli(['boards', 'put', dir, '--id', 'gw']);
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const gw = await gateway(s.url);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${gw.url}/taste/gw`);
    const el = await page.waitForSelector('iframe[title="Picture card"]', { timeout: 15_000 });
    // Nothing allowed in the sandbox: the frame is opaque, with no origin of the app's.
    expect(await el.getAttribute('sandbox')).toBe('');
    const frame = (await el.contentFrame())!;
    await frame.waitForFunction(() => (document.getElementById('pic') as HTMLImageElement | null)?.complete === true, undefined, { timeout: 10_000 });
    const got = await frame.evaluate(() => {
      const pic = document.getElementById('pic') as HTMLImageElement;
      return { origin: self.origin, width: pic.naturalWidth, src: pic.src.slice(0, 22), bg: getComputedStyle(document.getElementById('bg')!).backgroundImage.slice(0, 27), title: document.title };
    });
    // The picture draws from inside the document, the CSS background too, and the script did not run.
    expect(got).toEqual({ origin: 'null', width: 1, src: 'data:image/png;base64,', bg: 'url("data:image/png;base64,', title: '' });
    // The card's document came through the gateway with its cookie, and the frame asked for nothing it refused.
    expect(gw.refused).toEqual([]);
    await ctx.close();
    await gw.close();
  }, 60_000);
});
