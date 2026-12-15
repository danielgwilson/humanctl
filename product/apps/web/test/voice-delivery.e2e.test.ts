// Hold the actual browser request until after Back. The feed is frozen, the input is invented, and
// every request (including the page itself) is handled here without a server or a transcriber.
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Route } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PostView } from '../src/lib/api';
import { SIZES, type SizeName } from './harness.ts';

const origin = 'http://127.0.0.1:49381';
const owner = 'u_' + 'a'.repeat(20);
const at = '2026-12-10T10:00:00.000Z';
const post = (id: string): PostView => ({
  id, key: 'post:spruce/kiln/' + id, host: 'spruce', workspace: 'kiln', kind: 'post',
  agent: 'River', origin: { harness: 'fixture', project: 'kiln', session: null }, machine: null, media: [],
  blocks: [{ type: 'text', text: 'Follow the trail.' }], createdAt: at, updatedAt: at, readAt: at,
  title: id, summary: null, body: null, status: null, needsYou: false, seenAt: null,
  answer: null, closed: null, pinnedAt: null, savedAt: null,
  replies: [
    { replyId: 'first', from: 'agent', name: null, text: 'Follow the road.', at },
    { replyId: 'hello', from: 'agent', name: null, text: 'Turn at the oak.', at },
  ],
});
const voice = { id: 'abcdef0123456789abcdef01', seconds: 1, peaks: 'f'.repeat(48) };
const reply = { replyId: 'sent', from: 'human' as const, name: null, text: 'The path is clear.', at, voice };

let browser: Browser;
beforeAll(async () => {
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  browser = await chromium.launch({ ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  console.log('Synthetic media in Chromium', browser.version());
});
afterAll(async () => { await browser?.close(); });

async function run(test: (f: Awaited<ReturnType<typeof fixture>>) => Promise<void>, size: SizeName = 'phone-800') {
  const f = await fixture(size);
  try {
    await test(f);
    expect(f.errors).toEqual([]);
  } finally {
    await f.page.context().close();
  }
}

async function fixture(size: SizeName) {
  const ctx = await browser.newContext(SIZES[size]);
  await ctx.grantPermissions(['microphone'], { origin });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const errors: string[] = [];
  const uploads: Route[] = [];
  const state = { owner, item: post('Maple'), reads: 0, status: 200 };
  const html = fs.readFileSync('dist/index.html', 'utf8').replace('</head>', '<meta name="humanctl-person" content="' + owner + '"></head>');
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (url.origin !== origin) { errors.push('external request'); return route.abort(); }
    if (req.method() === 'POST' && p === '/api/posts/spruce/kiln/Maple/voice') { uploads.push(route); return; }
    if (p === '/api/stream' || p === '/api/taste-run') return route.abort();
    if (req.method() !== 'GET') { errors.push(req.method() + ' ' + p); return route.abort(); }
    if (p === '/api/analytics') return route.fulfill({ json: { enabled: false } });
    if (p === '/api/boards') return route.fulfill({ json: { boards: [] } });
    if (p === '/api/hidden/lock') return route.fulfill({ json: { ok: true, lock: { on: false, can: false, allow: [], devices: [] } } });
    if (p === '/api/feed') return route.fulfill({ json: { items: [post('Maple'), post('Birch')], next: null, needsYou: 0 } });
    if (p === '/api/me') return route.fulfill({ json: { kind: 'user', userId: state.owner } });
    if (p === '/api/posts/spruce/kiln/Maple') {
      state.reads++;
      return route.fulfill({ status: state.status, json: state.status === 200 ? state.item : { error: 'unavailable' } });
    }
    if (p === '/api/posts/spruce/kiln/Birch') return route.fulfill({ json: post('Birch') });
    if (/^\/assets\/[a-zA-Z0-9._-]+$/.test(p)) return route.fulfill({ path: path.join('dist', p) });
    if (req.resourceType() === 'document') return route.fulfill({ contentType: 'text/html', body: html });
    return route.abort();
  });
  await page.goto(origin);
  const open = (id: string) => page.locator('[data-variant=row] h2', { hasText: id }).first().click();
  await open('Maple');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const mic = button('Record a voice note');
  const send = button('Send voice note');
  const resume = button('Resume voice note');
  const pending = page.getByText('Sending your voice note.');
  const warning = page.getByText('Delivery uncertain');
  const sent = page.getByText(reply.text, { exact: true });
  await mic.waitFor();
  const tracks = await page.evaluateHandle(() => {
    const seen: MediaStreamTrack[] = [];
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      const stream = await get(options);
      seen.push(...stream.getAudioTracks());
      return stream;
    };
    return seen;
  });
  const states = () => tracks.evaluate((audio) => audio.map((t) => t.readyState));
  const start = async () => {
    await mic.press('Enter');
    await send.waitFor();
    await page.waitForTimeout(610);
    expect(await states()).toEqual(['live']);
  };
  const submit = async () => {
    await start();
    await send.click();
    await expect.poll(() => uploads.length).toBe(1);
    expect(uploads[0]!.request().postDataBuffer()!.length).toBeGreaterThan(0);
    expect(await states()).toEqual(['ended']);
    await page.goBack();
    await page.waitForURL(origin + '/');
  };
  const finish = async (status: number, accepted = status === 200) => {
    if (accepted) state.item.replies.push(reply);
    const json = status === 200 ? { ok: true, reply, voice, text: reply.text, transcribed: true } : { ok: false, error: 'nothing was recorded' };
    await uploads[0]!.fulfill({ status, json });
  };
  return { page, state, errors, uploads, open, mic, send, resume, pending, warning, sent, start, states, submit, finish };
}

it.each(['phone-800', 'laptop-669'] as const)('shows a pending upload and refreshes the verified thread without a live event on %s', async (size) => {
  await run(async ({ page, state, submit, finish, mic, pending, sent, send, resume, uploads }) => {
    await submit();
    await page.goForward();
    await pending.waitFor();
    expect(await mic.count() + await send.count() + await resume.count()).toBe(0);
    expect(await page.locator('[data-slot=voice-note]').count()).toBe(0);
    const before = state.reads;
    await finish(200);
    await sent.waitFor();
    await mic.waitFor();
    expect(state.reads).toBeGreaterThan(before);
    expect(await sent.count()).toBe(1);
    expect(await pending.count()).toBe(0);
    expect(uploads).toHaveLength(1);
  }, size);
});

it('protects the page when sign-in expires during the audio upload', async () => {
  await run(async ({ page, start, send, resume, uploads }) => {
    await start();
    await send.tap();
    await expect.poll(() => uploads.length).toBe(1);
    await uploads[0]!.fulfill({ status: 401, json: { ok: false, error: 'Sign in needed' } });
    const retry = page.getByRole('button', { name: 'Try again' });
    await expect.poll(() => retry.count()).toBe(1);
    expect(await page.locator('textarea').count()).toBe(0);
    expect(await page.getByText('Maple', { exact: true }).count()).toBe(0);
    await retry.tap();
    await resume.waitFor();
    expect(uploads).toHaveLength(1);
  });
});

it.each(['before', 'after'])('warns about a possible duplicate when the response is lost %s reopening', async (when) => {
  await run(async ({ page, submit, finish, pending, warning, sent, send, resume, uploads }) => {
    await submit();
    if (when === 'before') await finish(503, true);
    await page.goForward();
    if (when === 'after') { await pending.waitFor(); await finish(503, true); }
    await warning.waitFor();
    await sent.waitFor();
    expect(await send.count()).toBe(0);
    await resume.click();
    await send.waitFor();
    expect(await warning.isVisible()).toBe(true);
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    await page.keyboard.press('Enter');
    await page.goBack();
    await page.goForward();
    await warning.waitFor();
    await resume.waitFor();
    expect(uploads).toHaveLength(1);
  }, 'phone-800');
});

it('refreshes after a lost receipt when the last reply changed at the thread limit', async () => {
  await run(async ({ state, submit, finish, page, pending, warning, sent, uploads }) => {
    await submit();
    await page.goForward();
    await pending.waitFor();
    state.item.replies.shift();
    await finish(503, true);
    await sent.waitFor();
    await warning.waitFor();
    expect(uploads).toHaveLength(1);
  });
});

it.each(['account', 'item', 'identity'])('keeps the status and transcript private after a change of %s', async (change) => {
  await run(async ({ page, state, submit, finish, pending, warning, sent, resume, uploads }) => {
    await submit();
    if (change === 'account') state.owner = 'u_' + 'b'.repeat(20);
    if (change === 'item') state.status = 403;
    if (change === 'identity') state.item.createdAt = '2026-12-11T11:00:00.000Z';
    await page.goForward();
    const retry = page.getByRole('button', { name: 'Check again' });
    await retry.waitFor();
    expect(await pending.count()).toBe(0);
    await finish(200);
    await retry.waitFor();
    expect(await sent.count() + await resume.count() + await warning.count()).toBe(0);
    state.status = 200;
    state.owner = owner;
    state.item.createdAt = at;
    await retry.click();
    await sent.waitFor();
    expect(uploads).toHaveLength(1);
  });
});

it.each(['Post', 'Reply'])('ends hands-free capture when touch alone opens the %s menu', async (name) => {
  await run(async ({ page, start, states, resume, uploads }) => {
    await start();
    // Suppress native compatibility events, leaving the real long-press timer and menu intact.
    const events = await page.evaluateHandle(() => {
      const observed: string[] = [];
      window.addEventListener('touchstart', (e) => { observed.push(e.type); e.preventDefault(); }, { passive: false, capture: true });
      for (const type of ['contextmenu', 'blur']) window.addEventListener(type, () => observed.push(type));
      return observed;
    });
    const target = name === 'Post' ? page.locator('[data-variant=open]').getByText('Follow the trail.') : page.getByText('Turn at the oak.');
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    expect(await states()).toEqual(['live']);
    await page.getByRole('menu', { name: name + ' actions' }).waitFor();
    expect(await events.jsonValue()).toEqual(['touchstart']);
    expect(await states()).toEqual(['ended']);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.keyboard.press('Escape');
    await resume.waitFor();
    expect(uploads).toHaveLength(0);
  });
});

it.each([1, 2])('a second tap cancels Starting at confirmation %i, including late permission', async (step) => {
  await run(async ({ page, states, uploads, mic, send }) => {
    let seen = 0;
    let pending: Route | undefined;
    await page.route('**/api/me', (route) => {
      if (++seen !== step) return route.fallback();
      pending = route;
    });
    if (step === 1) await page.getByRole('textbox').last().fill(' ');
    await mic.tap();
    await expect.poll(() => !!pending).toBe(true);
    await page.locator('[data-recording="arm"] .reply-field-mic').tap();
    await pending!.fallback();
    await page.waitForTimeout(380);
    expect(await states()).toEqual(step === 1 ? [] : ['ended']);
    expect(await send.count()).toBe(0);
    expect(uploads).toHaveLength(0);
    await mic.tap();
    await send.waitFor();
    expect((await states()).at(-1)).toBe('live');
    await page.getByRole('button', { name: 'Delete the recording' }).click();
    expect((await states()).at(-1)).toBe('ended');
    expect(uploads).toHaveLength(0);
  });
});

it('keeps the warning for interrupted audio after canceling a send check on Back', async () => {
  await run(async ({ page, start, send, uploads, states, resume, finish }) => {
    const recording = await page.evaluateHandle(() => {
      const startRecorder = MediaRecorder.prototype.start;
      let interrupt: () => boolean;
      MediaRecorder.prototype.start = function (ms) {
        interrupt = () => this.dispatchEvent(new Event('error'));
        startRecorder.call(this, ms);
      };
      return () => interrupt();
    });
    await start();
    await recording.evaluate((interrupt) => interrupt());
    const warning = page.getByText('Recording stopped early', { exact: true });
    await warning.waitFor();
    expect(await states()).toEqual(['ended']);
    await page.goBack();
    await page.goForward();
    await resume.click();
    await send.waitFor();
    await warning.waitFor();
    let pending = false;
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/me', async (route) => {
      pending = true;
      await hold;
      await route.fulfill({ json: { kind: 'user', userId: owner } });
    }, { times: 1 });
    try {
      await send.click();
      await expect.poll(() => pending).toBe(true);
      await page.getByText('Checking before sending.').waitFor();
      await page.goBack();
    } finally { release(); }
    await page.goForward();
    await resume.waitFor();
    expect(await warning.isVisible()).toBe(true);
    await resume.click();
    await send.waitFor();
    expect(await warning.isVisible()).toBe(true);
    expect(uploads).toHaveLength(0);
    await send.click();
    await expect.poll(() => uploads.length).toBe(1);
    await finish(503);
    await page.getByText('Delivery uncertain', { exact: true }).waitFor();
    await page.getByText('Recording stopped early. Check the thread before sending again.').waitFor();
    expect(uploads).toHaveLength(1);
  });
});

it.each(['Back', 'audio error'])('stops an existing voice reply on %s even when the microphone check failed', async (reason) => {
  await run(async ({ page, state, submit, finish, mic, sent, uploads, open }) => {
    // Leave the media read pending. An abort from the fallback route can
    // dispatch an error before Back, which would test a different path.
    await page.route('**/api/voice/**', () => undefined);
    await submit();
    await finish(200);
    await page.goForward();
    await sent.waitFor();
    state.status = 503;
    await mic.tap();
    await page.getByText('Voice unavailable', { exact: true }).waitFor();
    // Observe the player separately from the post, which leaves the screen.
    const playing = await page.evaluateHandle(() => {
      const started = new Set<HTMLAudioElement>();
      HTMLAudioElement.prototype.play = function () { started.add(this); return Promise.resolve(); };
      HTMLAudioElement.prototype.pause = function () { started.delete(this); };
      return started;
    });
    await page.getByRole('button', { name: /Play voice note/ }).tap();
    expect(await playing.evaluate((s) => s.size)).toBe(1);
    if (reason === 'audio error') {
      await playing.evaluate(s => { for (const el of s) el.dispatchEvent(new Event('error')); });
      expect(await playing.evaluate((s) => s.size)).toBe(0);
    }
    await page.goBack();
    await page.waitForURL(origin + '/');
    await open('Birch');
    await mic.waitFor();
    expect(await playing.evaluate((s) => s.size)).toBe(0);
    expect(uploads).toHaveLength(1);
  });
});
