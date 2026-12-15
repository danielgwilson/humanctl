// humanctl shot: a phone-width picture of a page to attach to a post, and the line a words-only post
// gets after it is sent. The shot runs a real browser: system Chrome, or Playwright's headless shell where Chrome
// is missing (CI), the same order the web tests take.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Post } from '@humanctl/api';

import { UsageError } from '../src/args.ts';
import { EXIT, type Io } from '../src/io.ts';
import { run } from '../src/run.ts';
import { shotTarget } from '../src/commands/shot.ts';
import { wordsOnly } from '../src/commands/post.ts';

function io() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-shot-'));
  const out: string[] = []; const err: string[] = [];
  const env: NodeJS.ProcessEnv = { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), ...(process.env.HUMANCTL_CHROME ? { HUMANCTL_CHROME: process.env.HUMANCTL_CHROME } : {}) };
  const x: Io = { env, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve('') };
  return { io: x, out, err, home };
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('shot', () => {
  it('names the picture after the page and takes only http(s) or a local .html file', () => {
    const t = io();
    expect(shotTarget('https://example.com/settings/', t.home)).toEqual({ url: 'https://example.com/settings/', name: 'example.com-settings' });
    expect(shotTarget('http://127.0.0.1:8601/pricing.html', t.home).name).toBe('127.0.0.1-pricing');
    fs.writeFileSync(path.join(t.home, 'report.html'), '<p>x</p>');
    expect(shotTarget('report.html', t.home)).toMatchObject({ name: 'report', url: expect.stringMatching(/^file:\/\/.*report\.html$/) });
    fs.writeFileSync(path.join(t.home, 'a.png'), 'x');
    expect(() => shotTarget('a.png', t.home)).toThrow(/attach it as it is/);
    expect(() => shotTarget('missing.html', t.home)).toThrow(/does not exist/);
    expect(() => shotTarget('ftp://example.com/x', t.home)).toThrow(UsageError);
  });

  it('refuses bad flags before starting a browser', async () => {
    const t = io();
    expect(await run(['shot'], t.io)).toBe(EXIT.usage);
    fs.writeFileSync(path.join(t.home, 'p.html'), '<p>x</p>');
    expect(await run(['shot', 'p.html', '--width', '20'], t.io)).toBe(EXIT.usage);
    expect(await run(['shot', 'p.html', '--out', 'p.jpg'], t.io)).toBe(EXIT.usage);
    expect(t.err.join('\n')).toMatch(/--width is a whole number from 200 to 2000[\s\S]*--out names a \.png file/);
  });

  it('takes a 390 px picture at twice the pixels, and the whole page with --full', async () => {
    const t = io();
    const rows = Array.from({ length: 60 }, (_, i) => `<p style="margin:0;height:40px">Row ${i + 1}</p>`).join('');
    fs.writeFileSync(path.join(t.home, 'page.html'), `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0">${rows}</body>`);
    expect(await run(['shot', 'page.html'], t.io)).toBe(EXIT.ok);
    const first = JSON.parse(t.out[0]!);
    expect(first).toMatchObject({ ok: true, width: 390, height: 844, scale: 2, file: path.join(t.home, 'shot-page-390.png') });
    const png = fs.readFileSync(first.file);
    expect(png.subarray(0, 4)).toEqual(PNG);
    // IHDR width and height at bytes 16 and 20: 390 x 844 CSS pixels at scale 2.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([780, 1688]);
    expect(await run(['shot', 'page.html', '--full', '--dark', '--out', 'whole.png'], t.io)).toBe(EXIT.ok);
    const whole = JSON.parse(t.out[1]!);
    expect(whole).toMatchObject({ file: path.join(t.home, 'whole.png'), height: 2400 });
    expect(fs.readFileSync(whole.file).readUInt32BE(20)).toBe(4800);
  });
});

describe('a post of words only', () => {
  const post = (blocks: Post['blocks']): Post => ({ title: 'Merged the fix', blocks });
  it('gets one line naming what could show it; a post that shows something gets none', () => {
    expect(wordsOnly(post([{ type: 'text', text: 'Merged.' }, { type: 'check', what: 'npm test', result: '48 passed' }, { type: 'link', url: 'https://example.com/pr/1' }]), 'p1'))
      .toMatch(/^this post is words only\. If the work has something to show, add it: humanctl posts update p1 with --attach a picture \(humanctl shot <url> takes one/);
    for (const b of [
      { type: 'stats', items: [{ value: '48', label: 'tests passed' }] },
      { type: 'image', path: 'p1-1.png' },
      { type: 'progress', done: 4, total: 6 },
      { type: 'choices', question: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
    ] as Post['blocks']) expect(wordsOnly(post([{ type: 'text', text: 'x' }, b]), 'p1')).toBeNull();
  });
});
