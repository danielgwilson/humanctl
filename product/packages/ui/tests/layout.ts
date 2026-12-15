// Check the built catalog in Chrome for layout issues that screenshots can miss.
//
//   no-centered-dialog  Flag centered dialogs over a scrim at 440, 800 and 1512 px. Below 1000 px,
//                       sheets rise from the bottom. Wider screens place details beside the content.
//   small-hit-area      At 440 px, check for targets smaller than 44 by 44 px. Sample points around
//                       controls to account for padding and pseudo-elements. Skip links within text.
//
//   node tests/layout.ts              every catalog state
//   node tests/layout.ts --item x,y   those items (UI_TABS=<n>: pages open at once, default 4)
//   node tests/layout.ts --selftest   both kinds fire on a fixture page, and a clean fixture passes
//
// Needs the built catalog (npm run catalog:build).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import { launch } from '../scripts/lib/browser.ts';
import { parseEntries } from '../scripts/lib/catalog-parse.ts';
import { isMain } from '../scripts/lib/main.ts';
import { itemsArg, TABS } from '../scripts/lib/run-opts.ts';
import { serve } from '../scripts/lib/serve.ts';
import { settle } from '../scripts/lib/settle.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');
const MIN = 44;
const WIDTHS = [440, 800, 1512] as const;

/** Exceptions for closely spaced controls whose hit areas would overlap at 44 px. `min` sets the minimum
 *  width. Height defaults to 44 px unless `minH` specifies a different minimum. */
const ALLOW: Array<{ name: string; selector: string; min: number; minH?: number; reason: string }> = [
  { name: '^(React|Save|Saved\\. Remove from Saved)$', selector: '[data-slot="reactions"] [data-slot="icon-button"]', min: 36, reason: "The post footer spaces React, Save and More 36 px apart. React and Save reach 36 to 42 px, and More reaches 44 px." },
  { name: '', selector: '[data-slot="reactions"] button[aria-pressed]', min: 43, reason: 'Reaction chips have a 6 px gap. A 37 px chip beside another reaches 43 px, and the first reaches 44 px.' },
  { name: '^Posts in ', selector: '.post-project', min: 24, reason: 'A short project name shares its line with the machine label, which limits its hit area.' },
  { name: '^Retry$', selector: '[data-slot="board-controls"] .board-controls-action', min: 30, minH: 18, reason: "Retry fits on the 18 px line above the answer row. A taller hit area would overlap the vote buttons." },
  { name: '^Go to \\d+ of \\d+$', selector: '.media-set-dot', min: 13, minH: 22, reason: "Picture sets use 6 px dots with 7 px gaps in a 22 px row. Each mouse target is 13 by 22 px. Touch users swipe or use a chevron." },
];

export type Kind = 'no-centered-dialog' | 'small-hit-area';
export interface Finding { kind: Kind; where: string; detail: string }

interface Page440 { url: string; label: string }

/** Every dialog floating centered over a scrim. */
async function centeredDialogs(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const alpha = (c: string): number => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m || !m[1]) return 0;
      const p = m[1].split(',').map((x) => parseFloat(x));
      return p.length === 4 ? (p[3] ?? 0) : 1;
    };
    const scrim = [...document.querySelectorAll<HTMLElement>('body *')].some((el) => {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.left <= 0 && r.top <= 0 && r.right >= W && r.bottom >= H && alpha(cs.backgroundColor) > 0 && !el.closest('[data-shot]')?.isSameNode(el);
    });
    const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]')];
    const out: string[] = [];
    for (const d of dialogs) {
      const r = d.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const floats = r.left > 1 && W - r.right > 1 && r.top > 1 && H - r.bottom > 1;
      const centered = Math.abs(r.left - (W - r.right)) < 24;
      if (floats && centered && scrim) out.push(`${d.getAttribute('aria-label') ?? d.getAttribute('data-slot') ?? d.tagName.toLowerCase()} at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** Every control in the frame whose hit area is under 44 px in either direction. */
async function smallHitAreas(page: Page): Promise<string[]> {
  return page.evaluate(({ min, allow }) => {
    const sel = 'button, a[href], [role="button"], input, textarea, select, summary, [tabindex]:not([tabindex="-1"])';
    // The whole page: a sheet renders in a portal outside the frame.
    const root = document.body;
    const out: string[] = [];
    const owns = (el: Element, hit: Element | null): boolean => {
      for (let n: Element | null = hit; n; n = n.parentElement) {
        if (n === el) return true;
        const forId = n.getAttribute('data-hit-for');
        if (forId && el.id === forId) return true;
      }
      return false;
    };
    // A link drawn as text inside a line or a row that holds other words: its size is the text's.
    const inlineLink = (el: HTMLElement): boolean => {
      if (el.tagName !== 'A' || getComputedStyle(el).display !== 'inline') return false;
      const part = el.parentElement?.closest('[data-slot], p, li') ?? null;
      return Boolean(part && (part.textContent ?? '').trim().length > (el.textContent ?? '').trim().length);
    };
    for (const el of root.querySelectorAll<HTMLElement>(sel)) {
      if (el.closest('[aria-hidden="true"], [inert]') || el.hasAttribute('disabled') || inlineLink(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cx = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
      const cy = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
      if (!owns(el, document.elementFromPoint(cx, cy))) continue; // covered by something else here: not this rule's question
      const span = (dx: number, dy: number): number => {
        let n = 0;
        for (let i = 1; i <= 60; i += 1) {
          const x = cx + dx * i;
          const y = cy + dy * i;
          if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) break;
          if (!owns(el, document.elementFromPoint(x, y))) break;
          n = i;
        }
        return n;
      };
      const w = span(-1, 0) + span(1, 0) + 1;
      const h = span(0, -1) + span(0, 1) + 1;
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const allowed = allow.find((a) => new RegExp(a.name).test(name) && el.matches(a.selector));
      const need = allowed ? allowed.min : min;
      if (w < need || h < (allowed?.minH ?? min)) {
        out.push(`"${name}" <${el.tagName.toLowerCase()}${el.getAttribute('data-slot') ? ` data-slot=${el.getAttribute('data-slot')}` : ''}> hit area ${w}x${h}`);
      }
    }
    return out;
  }, { min: MIN, allow: ALLOW });
}

async function pool<T>(items: T[], n: number, fn: (it: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const it = items[next];
      next += 1;
      if (it !== undefined) await fn(it);
    }
  }));
}

export async function run(siteDir: string, pages: Page440[], browser?: Browser): Promise<Finding[]> {
  const site = await serve(siteDir);
  const b = browser ?? (await launch());
  const findings: Finding[] = [];
  try {
    for (const width of WIDTHS) {
      const ctx = await b.newContext({ viewport: { width, height: width === 1512 ? 797 : width === 800 ? 1000 : 956 }, deviceScaleFactor: 1, isMobile: width === 440, hasTouch: width === 440 });
      const tabs = await Promise.all(Array.from({ length: TABS }, () => ctx.newPage()));
      const queue = pages.slice();
      await pool(tabs, tabs.length, async (page) => {
        for (let p = queue.shift(); p; p = queue.shift()) {
          await page.goto(`${site.url}${p.url}`, { waitUntil: 'load' });
          // Wait for motion to finish before measuring. A control still entering the viewport can look
          // clipped and produce a false hit-area failure (scripts/lib/settle.ts).
          await settle(page);
          // Room above and below the frame, so a control at its edge can be measured past it.
          await page.addStyleTag({ content: 'body { padding: 60px 0 !important; }' });
          for (const d of await centeredDialogs(page)) findings.push({ kind: 'no-centered-dialog', where: `${p.label} @${width}`, detail: d });
          if (width === 440) for (const s of await smallHitAreas(page)) findings.push({ kind: 'small-hit-area', where: `${p.label} @440`, detail: s });
        }
      });
      await ctx.close();
    }
  } finally {
    if (!browser) await b.close();
    await site.close();
  }
  return findings;
}

const FIXTURE = (bad: boolean): string => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<body style="margin:0;font:16px sans-serif">
<div data-shot>
  <button style="display:block;width:${bad ? 30 : 44}px;height:${bad ? 30 : 44}px;margin:40px">x</button>
  <p style="margin:40px">Read <a href="#">a link inside text</a> here.</p>
</div>
${bad ? '<div style="position:fixed;inset:0;background:rgba(0,0,0,.4);pointer-events:none"></div><div role="dialog" aria-label="Centered" style="position:fixed;left:50%;top:60%;width:300px;height:200px;transform:translate(-50%,-50%);background:#fff"></div>' : '<div role="dialog" aria-label="Bottom sheet" style="position:fixed;left:0;right:0;bottom:0;height:300px;background:#fff"></div><div style="position:fixed;inset:0;background:rgba(0,0,0,.4);pointer-events:none;z-index:-1"></div>'}
</body>`;

async function selftest(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'ui-layout-selftest-'));
  const failures: string[] = [];
  const browser = await launch();
  try {
    for (const bad of [true, false]) {
      const site = join(dir, bad ? 'bad' : 'clean');
      mkdirSync(site, { recursive: true });
      writeFileSync(join(site, 'index.html'), FIXTURE(bad));
      const f = await run(site, [{ url: '', label: bad ? 'bad' : 'clean' }], browser);
      if (bad) {
        for (const k of ['no-centered-dialog', 'small-hit-area'] as const) if (!f.some((x) => x.kind === k)) failures.push(`kind ${k} did not fire`);
      } else if (f.length) failures.push(`the clean fixture reported ${f.map((x) => `${x.kind} ${x.detail}`).join('; ')}`);
    }
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
  for (const x of failures) console.log(`selftest ${x}`);
  console.log(`ui:layout --selftest: ${failures.length ? `${failures.length} failures` : 'pass (2 kinds fire on the bad fixture, 0 on the clean one)'}`);
  process.exit(failures.length ? 1 : 0);
}

async function main(): Promise<void> {
  if (process.argv.includes('--selftest')) return selftest();
  const only = itemsArg(process.argv);
  const pages: Page440[] = [];
  for (const e of parseEntries(join(PKG, 'catalog/entries'))) {
    if (only && !only.has(e.item)) continue;
    for (const s of e.states) pages.push({ url: `?item=${e.item}&state=${s.id}`, label: `${e.item}/${s.id}` });
  }
  const t0 = Date.now();
  const findings = await run(join(PKG, '.catalog-dist'), pages);
  for (const f of findings) console.log(`${f.kind} ${f.where} ${f.detail}`);
  const by = new Map<string, number>();
  for (const f of findings) by.set(f.kind, (by.get(f.kind) ?? 0) + 1);
  console.log(`ui:layout: ${pages.length} states at ${WIDTHS.join(', ')} px in ${Math.round((Date.now() - t0) / 1000)} s; ${findings.length ? [...by].map(([k, n]) => `${n} ${k}`).join(', ') : 'no findings'}`);
  process.exit(findings.length ? 1 : 0);
}

if (isMain(import.meta.url)) void main();
