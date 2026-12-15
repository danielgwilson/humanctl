// Render catalog states at the configured device sizes in both themes and compare with approved images
// in shots/. Capture the state frame or the entire window for a full-screen state. Finish animations,
// pin the browser (scripts/lib/browser.ts) and use the bundled fonts (catalog/fonts/) for consistent renders.
//
// Count a pixel as changed when a channel differs by more than 8. A single digit change in the date line
// or Taste badge can affect over 100 pixels. MAX_CHANGED leaves room for antialiasing differences while
// still catching that change. Any system font also fails the check.
//
//   node scripts/ui-shots.ts                 render into .shots-new/, diff against shots/, fail on any difference
//   node scripts/ui-shots.ts --approve       render and write the approved set into shots/ (removes stale shots)
//   node scripts/ui-shots.ts --render-only   render only; fail on a page error, a console error, a missing frame or
//                                            a system font
//   --item <name>[,<name>...]  --device phone|laptop|tablet  --theme light|dark   limit the run
//   UI_TABS=<n>    pages open at once per device (default 4; scripts/lib/run-opts.ts)
//   --shard k/n    render every n-th shot from the k-th, so n processes split one run (scripts/test-parallel.ts)
//   node scripts/ui-shots.ts --selftest      every finding kind must fire on a fixture site, then a clean run passes
//
// Needs the built catalog (npm run catalog:build) and the pinned browser (npm run browser:install).

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { PNG } from 'pngjs';
import { DEFAULT_DEVICES, DEVICES, isDevice, launch, type DeviceName } from './lib/browser.ts';
import { parseEntries, type ParsedEntry } from './lib/catalog-parse.ts';
import { serve } from './lib/serve.ts';
import { isMain } from './lib/main.ts';
import { TABS } from './lib/run-opts.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
/** A channel difference above this counts the pixel as changed. */
const CHANNEL = 8;
/** More changed pixels than this fail the shot (see the header for how it was set). */
export const MAX_CHANGED = 16;

export type Kind = 'page-error' | 'console-error' | 'missing-frame' | 'system-font' | 'changed' | 'size-change' | 'unapproved' | 'stale';
export const KINDS: Kind[] = ['page-error', 'console-error', 'missing-frame', 'system-font', 'changed', 'size-change', 'unapproved', 'stale'];

export interface Finding {
  kind: Kind;
  shot: string;
  detail: string;
}

interface Job {
  item: string;
  state: string;
  frame: string;
  device: DeviceName;
  theme: Theme;
  reducedMotion: boolean;
  force?: { selector: string; pseudo: string[] };
  /** shots/<item>/<state>.<device>.<theme>.png, relative. */
  name: string;
  /** Check that every glyph came from a font the catalog carries (once per state). */
  fontCheck: boolean;
}

export interface Options {
  site: string;
  entries: string;
  approved: string;
  out: string;
  mode: 'diff' | 'approve' | 'render';
  item?: string | undefined;
  device?: string | undefined;
  theme?: string | undefined;
  quiet?: boolean;
  /** Render every n-th job, starting at the k-th (1-based), so n processes can split one run. */
  shard?: { k: number; n: number } | undefined;
}

function jobs(entries: ParsedEntry[], o: Options): Job[] {
  const out: Job[] = [];
  for (const e of entries) {
    if (o.item && !o.item.split(',').includes(e.item)) continue;
    for (const s of e.states) {
      const devices = s.devices ? s.devices.filter(isDevice) : [...DEFAULT_DEVICES];
      let checked = false;
      for (const device of devices) {
        if (o.device && device !== o.device) continue;
        for (const theme of THEMES) {
          if (o.theme && theme !== o.theme) continue;
          const job: Job = { item: e.item, state: s.id, frame: s.frame, device, theme, reducedMotion: s.reducedMotion ?? false, name: `${e.item}/${s.id}.${device}.${theme}.png`, fontCheck: !checked };
          checked = true;
          if (s.force) job.force = s.force;
          out.push(job);
        }
      }
    }
  }
  return out;
}

async function forcePseudo(page: Page, selector: string, pseudo: string[]): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
  for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: pseudo });
  return nodeIds.length;
}

/** Text drawn with a font the page did not load itself (a system font): such a shot depends on the machine. */
async function systemFonts(page: Page): Promise<string[]> {
  const marked = await page.evaluate(() => {
    let n = 0;
    for (const el of document.body.querySelectorAll('*')) {
      if ([...el.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').trim())) {
        el.setAttribute('data-font-check', String(n));
        n += 1;
      }
    }
    return n;
  });
  if (!marked) return [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-font-check]' });
  const out = new Map<string, string>();
  // A redraw can remove a marked node before the font query. Skip missing nodes and surface all other errors.
  const gone = (e: unknown): boolean => /Could not find node with given id/.test(String((e as Error)?.message ?? e));
  for (const nodeId of nodeIds) {
    try {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      for (const f of fonts) {
        if (f.isCustomFont || out.has(f.familyName)) continue;
        const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId });
        out.set(f.familyName, outerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40));
      }
    } catch (e) {
      if (!gone(e)) throw e;
    }
  }
  await cdp.detach();
  return [...out].map(([family, text]) => `"${family}" draws "${text}"`);
}

// Apply two overrides only for screenshots. Pin Inter’s optical size to its text default to keep the bundled
// web font’s width consistent with the system font. The catalog on macOS retains SF Pro’s optical sizes.
// Clip the contained feed at the frame boundary so its own scroll layer cannot change tile edges between runs.
export const SHOT_CSS = 'body, body * { font-variation-settings: "opsz" 14 !important; } .feed-shell.is-contained { overflow-y: visible; }';

async function shoot(page: Page, url: string, job: Job, file: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  const onError = (e: Error): void => { findings.push({ kind: 'page-error', shot: job.name, detail: e.message.split('\n')[0] ?? '' }); };
  const onConsole = (m: { type: () => string; text: () => string }): void => {
    if (m.type() === 'error') findings.push({ kind: 'console-error', shot: job.name, detail: m.text().split('\n')[0] ?? '' });
  };
  page.on('pageerror', onError);
  page.on('console', onConsole);
  try {
    await page.emulateMedia({ colorScheme: job.theme, reducedMotion: job.reducedMotion ? 'reduce' : 'no-preference' });
    await page.goto(`${url}?item=${encodeURIComponent(job.item)}&state=${encodeURIComponent(job.state)}&theme=${job.theme}`, { waitUntil: 'load' });
    await page.addStyleTag({ content: SHOT_CSS });
    const frame = page.locator('[data-shot]').first();
    if ((await frame.count()) === 0) {
      findings.push({ kind: 'missing-frame', shot: job.name, detail: 'no [data-shot] on the page' });
      return findings;
    }
    // Load even offscreen images for the still frame. A 15-second limit prevents a stalled image from blocking the run.
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const i of document.querySelectorAll('img[loading="lazy"]')) (i as HTMLImageElement).loading = 'eager';
      const all = Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))));
      await Promise.race([all, new Promise((r) => { setTimeout(r, 15_000); })]);
      // A loaded image may still be decoding asynchronously. Allow up to five seconds for decoding
      // before capture and leave images that failed to load unchanged.
      await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => undefined))), new Promise((r) => { setTimeout(r, 5000); })]);
    });
    // Let Base UI's open transitions and the motion package settle before the frame is taken. An animation that ends
    // within 1 s (the Settings screen slides in over 420 ms; the streak closes) is waited out: on a loaded machine a
    // transition still running at the capture left its layer composited and shifted antialiasing by a few pixels from
    // run to run. A longer one is not: the capture's animations: 'disabled' ends it, and waiting would let a part's own
    // timer run out first (the board card's hint goes after 4.5 s, and its bob runs 2.7 s).
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      const soon = document.getAnimations().filter((a) => {
        const end = a.effect?.getComputedTiming().endTime;
        const now = typeof a.currentTime === 'number' ? a.currentTime : 0;
        return typeof end === 'number' && Number.isFinite(end) && end - now <= 1000;
      });
      return Promise.race([Promise.all(soon.map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 1000))]);
    });
    // Some frame-driven transitions are invisible to the animation API. Wait up to two seconds for
    // data-sharpening on images and data-entering on components with delayed entrances such as BoardSlip.
    await page.evaluate(() => new Promise<void>((done) => {
      const t0 = Date.now();
      const check = (): void => { if (!document.querySelector('[data-sharpening], [data-entering]') || Date.now() - t0 > 2000) done(); else requestAnimationFrame(check); };
      check();
    }));
    // Repaint images before capture. A fade can leave them on separate layers and change how rounded
    // corners are rasterized.
    await page.evaluate(() => new Promise<void>((done) => {
      const imgs = [...document.images];
      const was = imgs.map((i) => i.style.visibility);
      for (const i of imgs) i.style.visibility = 'hidden';
      requestAnimationFrame(() => {
        imgs.forEach((i, k) => { i.style.visibility = was[k] ?? ''; });
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      });
    }));
    // Finish finite animations and cancel infinite ones two frames before capture. This gives the browser
    // time to settle layers such as a shimmering progress bar and keeps avatar edges consistent.
    await page.evaluate(() => new Promise<void>((done) => {
      for (const a of document.getAnimations()) {
        if (a.playState === 'finished') continue;
        const end = a.effect?.getComputedTiming().endTime;
        if (typeof end === 'number' && Number.isFinite(end)) a.finish(); else a.cancel();
      }
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
    }));
    if (job.force) {
      const n = await forcePseudo(page, job.force.selector, job.force.pseudo);
      if (n === 0) findings.push({ kind: 'missing-frame', shot: job.name, detail: `force selector ${job.force.selector} matched nothing` });
    }
    if (job.fontCheck) for (const f of await systemFonts(page)) findings.push({ kind: 'system-font', shot: job.name, detail: `${f}; vendor the face in catalog/fonts` });
    mkdirSync(dirname(file), { recursive: true });
    if (job.frame === 'screen') await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
    else await frame.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  } finally {
    page.off('pageerror', onError);
    page.off('console', onConsole);
  }
  return findings;
}

/** Retry changed screenshots once on an idle page. A match on retry reports `flaky` and passes.
 *  Set UI_SHOTS_RETRY=0 to disable the retry. */
async function retryChanged(o: Options, all: Job[], findings: Finding[], browser?: Browser): Promise<void> {
  const again = findings.filter((f) => f.kind === 'changed' || f.kind === 'size-change');
  if (!again.length) return;
  const byName = new Map(all.map((j) => [j.name, j]));
  const served = await serve(o.site);
  const b = browser ?? (await launch());
  try {
    for (const f of again) {
      const job = byName.get(f.shot);
      if (!job) continue;
      const d = DEVICES[job.device];
      const ctx = await b.newContext({ viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch });
      // The first render stays beside it as <state>.first.png, to see what moved.
      const first = join(o.out, job.name.replace(/\.png$/, '.first.png'));
      if (existsSync(join(o.out, job.name))) copyFileSync(join(o.out, job.name), first);
      try {
        const page = await ctx.newPage();
        const errs = await shoot(page, served.url, job, join(o.out, job.name));
        const n = errs.length ? undefined : changedPixels(readFileSync(join(o.out, job.name)), readFileSync(join(o.approved, job.name)));
        if (n !== undefined && n !== null && n <= MAX_CHANGED) {
          findings.splice(findings.indexOf(f), 1);
          console.log(`flaky ${f.shot} matched on a retry (first render: ${f.detail}; it is .shots-new/${relative(o.out, first)})`);
        } else rmSync(first, { force: true });
      } finally {
        await ctx.close();
      }
    }
  } finally {
    if (!browser) await b.close();
    await served.close();
  }
}

/** How many pixels changed, or null when the sizes differ. */
export function changedPixels(a: Buffer, b: Buffer): number | null {
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  if (pa.width !== pb.width || pa.height !== pb.height) return null;
  let changed = 0;
  for (let i = 0; i < pa.data.length; i += 4) {
    const d = Math.max(Math.abs((pa.data[i] ?? 0) - (pb.data[i] ?? 0)), Math.abs((pa.data[i + 1] ?? 0) - (pb.data[i + 1] ?? 0)), Math.abs((pa.data[i + 2] ?? 0) - (pb.data[i + 2] ?? 0)), Math.abs((pa.data[i + 3] ?? 0) - (pb.data[i + 3] ?? 0)));
    if (d > CHANNEL) changed += 1;
  }
  return changed;
}

function listPngs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.png')) out.push(relative(dir, p));
    }
  };
  walk(dir);
  return out.sort();
}

async function pool<T>(items: T[], n: number, fn: (item: T, worker: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async (_, w) => {
    while (next < items.length) {
      const i = next;
      next += 1;
      const it = items[i];
      if (it !== undefined) await fn(it, w);
    }
  }));
}

export async function run(o: Options, browser?: Browser): Promise<Finding[]> {
  const entries = parseEntries(o.entries);
  const every = jobs(entries, o);
  const all = o.shard ? every.filter((_, i) => i % o.shard!.n === o.shard!.k - 1) : every;
  const served = await serve(o.site);
  const b = browser ?? (await launch());
  const findings: Finding[] = [];
  const target = o.mode === 'approve' ? o.approved : o.out;
  // A shard clears only its own shots: the other shards write into the same folder at the same time.
  if (o.mode !== 'approve' && o.shard) for (const j of all) rmSync(join(o.out, j.name), { force: true });
  else if (o.mode !== 'approve') rmSync(o.out, { recursive: true, force: true });
  try {
    for (const device of Object.keys(DEVICES).filter(isDevice)) {
      const mine = all.filter((j) => j.device === device);
      if (!mine.length) continue;
      const d = DEVICES[device];
      const ctx: BrowserContext = await b.newContext({ viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch });
      const pages = await Promise.all(Array.from({ length: TABS }, () => ctx.newPage()));
      await pool(mine, pages.length, async (job, w) => {
        const page = pages[w];
        if (!page) return;
        findings.push(...(await shoot(page, served.url, job, join(target, job.name))));
      });
      await ctx.close();
    }
  } finally {
    if (!browser) await b.close();
    await served.close();
  }
  const names = new Set(all.map((j) => j.name));
  // Stale: an approved shot no state makes any more (only on a full run, where every state was rendered; with
  // shards, the first one checks against every shard's names).
  const full = !o.item && !o.device && !o.theme && (!o.shard || o.shard.k === 1);
  const everyName = new Set(every.map((j) => j.name));
  if (full) for (const f of listPngs(o.approved)) if (!everyName.has(f)) findings.push({ kind: 'stale', shot: f, detail: 'approved shot has no catalog state' });
  if (o.mode === 'approve') {
    if (full) for (const f of findings.filter((x) => x.kind === 'stale')) rmSync(join(o.approved, f.shot));
    return findings.filter((x) => x.kind !== 'stale');
  }
  if (o.mode === 'diff') {
    for (const name of names) {
      const fresh = join(o.out, name);
      const old = join(o.approved, name);
      if (!existsSync(fresh)) continue;
      if (!existsSync(old)) {
        findings.push({ kind: 'unapproved', shot: name, detail: 'no approved copy in shots/' });
        continue;
      }
      const n = changedPixels(readFileSync(fresh), readFileSync(old));
      if (n === null) findings.push({ kind: 'size-change', shot: name, detail: 'size differs from the approved copy' });
      else if (n > MAX_CHANGED) findings.push({ kind: 'changed', shot: name, detail: `${n} pixels differ (more than ${MAX_CHANGED})` });
    }
    if (process.env.UI_SHOTS_RETRY !== '0') await retryChanged(o, all, findings, browser);
  }
  if (o.mode === 'render') return findings.filter((x) => x.kind === 'page-error' || x.kind === 'console-error' || x.kind === 'missing-frame' || x.kind === 'system-font');
  return findings;
}

function report(findings: Finding[], total: string): void {
  for (const f of findings) console.log(`${f.kind} ${f.shot} ${f.detail}`);
  const by = new Map<string, number>();
  for (const f of findings) by.set(f.kind, (by.get(f.kind) ?? 0) + 1);
  console.log(`ui:shots: ${total}; ${findings.length ? [...by].map(([k, n]) => `${n} ${k}`).join(', ') : 'no findings'}`);
}

// ---- selftest ---------------------------------------------------------------------------------------------

/** A fixture page: colored boxes, a line of text whose count the selftest changes, and states that fail. */
const fixtureSite = (count: number): string => `<!doctype html><meta charset="utf-8">
<style>@font-face { font-family: "Fixture"; src: url("InterVariable.ttf"); font-weight: 100 900; }</style>
<body style="margin:0">
<script>
const COUNT = ${count};
const q = new URLSearchParams(location.search);
const item = q.get('item'), state = q.get('state'), dark = q.get('theme') === 'dark';
const color = { a: '#5856D6', b: '#34C759', c: '#FF9500' }[state] || '#8E8E93';
if (state === 'throws') throw new Error('fixture throws');
if (state === 'logs') console.error('fixture logs an error');
if (state === 'count') {
  const f = document.createElement('div');
  f.dataset.shot = item + '/' + state;
  f.textContent = 'Nov 29 \u00B7 ' + COUNT + ' posts';
  f.style.cssText = 'display:inline-block;padding:8px;font:600 13px/18px Fixture;color:' + (dark ? '#fff' : '#000') + ';background:' + (dark ? '#1C1C1E' : '#fff');
  document.body.appendChild(f);
} else if (state === 'sysfont') {
  const f = document.createElement('div');
  f.dataset.shot = item + '/' + state;
  f.textContent = 'system sans';
  f.style.cssText = 'display:inline-block;padding:8px;font:400 13px/18px sans-serif';
  document.body.appendChild(f);
} else if (state !== 'missing') {
  const f = document.createElement('div');
  f.dataset.shot = item + '/' + state;
  f.style.cssText = 'width:' + (state === 'wide' ? 120 : 80) + 'px;height:40px;background:' + color + ';border:4px solid ' + (dark ? '#000' : '#fff');
  document.body.appendChild(f);
}
</script>`;

function fixtureEntry(item: string, states: string[]): string {
  return `import type { CatalogEntry } from '../types';
const entry: CatalogEntry = {
  item: '${item}',
  summary: 'fixture',
  props: [{ name: 'x', type: 'string', description: 'fixture' }],
  usage: '<X />',
  states: [${states.map((s) => `{ id: '${s}', title: '${s}', frame: 'inline', devices: ['phone'], render: () => <i /> }`).join(', ')}],
  reference: [],
};
export default entry;
`;
}

async function selftest(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'ui-shots-selftest-'));
  const site = join(dir, 'site');
  const entries = join(dir, 'entries');
  const approved = join(dir, 'approved');
  const out = join(dir, 'new');
  mkdirSync(site, { recursive: true });
  mkdirSync(entries, { recursive: true });
  writeFileSync(join(site, 'index.html'), fixtureSite(195));
  copyFileSync(join(ROOT, 'catalog/fonts/InterVariable.ttf'), join(site, 'InterVariable.ttf'));
  const failures: string[] = [];
  const browser = await launch();
  try {
    // Approve a clean set: three boxes and a line of text, both themes.
    writeFileSync(join(entries, 'swatch.tsx'), fixtureEntry('swatch', ['a', 'b', 'c', 'count']));
    const base: Options = { site, entries, approved, out, mode: 'approve', quiet: true };
    const approvedFindings = await run(base, browser);
    if (approvedFindings.length) failures.push(`approving the clean fixture reported ${approvedFindings.map((f) => f.kind).join(', ')}`);
    const clean = await run({ ...base, mode: 'diff' }, browser);
    if (clean.length) failures.push(`the clean fixture reported ${clean.map((f) => `${f.kind} ${f.shot}`).join(', ')}`);
    // One changed digit, "195 posts" to "196 posts", must fail the count shots and nothing else.
    writeFileSync(join(site, 'index.html'), fixtureSite(196));
    const digit = await run({ ...base, mode: 'diff' }, browser);
    const digitShots = digit.filter((f) => f.kind === 'changed').map((f) => f.shot).sort();
    const wantDigit = ['swatch/count.phone.dark.png', 'swatch/count.phone.light.png'];
    if (JSON.stringify(digitShots) !== JSON.stringify(wantDigit) || digit.length !== wantDigit.length) {
      failures.push(`one changed digit reported ${digit.map((f) => `${f.kind} ${f.shot} (${f.detail})`).join(', ') || 'nothing'}`);
    }
    writeFileSync(join(site, 'index.html'), fixtureSite(195));
    // Break it: one approved shot swapped (changed), one with another size, one removed (unapproved), one stale
    // file, and states that throw, log and draw no frame.
    copyFileSync(join(approved, 'swatch/b.phone.light.png'), join(approved, 'swatch/a.phone.light.png'));
    const other = new PNG({ width: 3, height: 3 });
    writeFileSync(join(approved, 'swatch/b.phone.dark.png'), PNG.sync.write(other));
    rmSync(join(approved, 'swatch/c.phone.light.png'));
    mkdirSync(join(approved, 'gone'), { recursive: true });
    copyFileSync(join(approved, 'swatch/b.phone.light.png'), join(approved, 'gone/old.phone.light.png'));
    writeFileSync(join(entries, 'broken.tsx'), fixtureEntry('broken', ['throws', 'logs', 'missing', 'sysfont']));
    const bad = await run({ ...base, mode: 'diff' }, browser);
    for (const k of KINDS) if (!bad.some((f) => f.kind === k)) failures.push(`kind ${k} did not fire`);
    const render = await run({ ...base, mode: 'render' }, browser);
    if (render.some((f) => f.kind === 'changed' || f.kind === 'unapproved' || f.kind === 'stale')) failures.push('--render-only reported a diff finding');
    if (!render.some((f) => f.kind === 'page-error')) failures.push('--render-only missed the page error');
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
  for (const f of failures) console.log(`selftest ${f}`);
  console.log(`ui:shots --selftest: ${failures.length ? `${failures.length} failures` : `every kind fired (${KINDS.join(', ')}), one changed digit failed, and the clean fixture passed`}`);
  process.exit(failures.length ? 1 : 0);
}

/** `--shard k/n`: the k-th of n processes that split one run (1-based). */
function shardArg(v: string | undefined): { k: number; n: number } | undefined {
  const m = v ? /^(\d+)\/(\d+)$/.exec(v) : null;
  if (!v) return undefined;
  const k = Number(m?.[1]); const n = Number(m?.[2]);
  if (!m || n < 1 || k < 1 || k > n) throw new Error(`--shard takes k/n with 1 <= k <= n, not ${v}`);
  return n === 1 ? undefined : { k, n };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--selftest')) return selftest();
  const val = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const mode = argv.includes('--approve') ? 'approve' : argv.includes('--render-only') ? 'render' : 'diff';
  const o: Options = {
    site: join(ROOT, '.catalog-dist'),
    entries: join(ROOT, 'catalog/entries'),
    approved: join(ROOT, 'shots'),
    out: join(ROOT, '.shots-new'),
    mode,
    item: val('--item'),
    device: val('--device'),
    theme: val('--theme'),
    shard: shardArg(val('--shard')),
  };
  const t0 = Date.now();
  const findings = await run(o);
  const n = o.shard ? Math.ceil((jobs(parseEntries(o.entries), o).length - (o.shard.k - 1)) / o.shard.n) : jobs(parseEntries(o.entries), o).length;
  report(findings, `${n} shots ${mode === 'approve' ? 'approved' : 'rendered'} in ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(findings.length ? 1 : 0);
}

if (isMain(import.meta.url)) void main();
