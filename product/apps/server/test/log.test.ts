import fs from 'node:fs';
import path from 'node:path';

import { createApp } from '../src/app.ts';
import { serverBuild } from '../src/build.ts';
import { createLog, logfmt, requestLine, type LogLevel } from '../src/log.ts';
import { describe, expect, it, vi } from 'vitest';

import { tempDir, testApp } from './helpers.ts';

describe('the log', () => {
  it('logfmt quotes what has a space and drops what is empty', () => {
    expect(logfmt({ method: 'GET', path: '/a b', status: 200, skip: undefined, none: '' })).toBe('method=GET path="/a b" status=200');
  });

  it('keeps a page view, a write, a failure and a slow answer, and drops the reads', () => {
    expect(requestLine('GET', '/api/feed', 200, 4, 100)).toBeNull();
    expect(requestLine('GET', '/assets/app.js', 200, 4, 100)).toBeNull();
    expect(requestLine('GET', '/healthz', 200, 1, 20)).toBeNull();
    expect(requestLine('GET', '/taste/x/?q=secret', 200, 3.6, 900)).toEqual({ level: 'info', attrs: { method: 'GET', path: '/taste/x/', status: 200, ms: 4, bytes: 900 } });
    expect(requestLine('POST', '/api/posts/m/w/p/answer', 200, 4, 10)!.level).toBe('info');
    expect(requestLine('GET', '/api/feed', 403, 4, 10)!.level).toBe('warn');
    expect(requestLine('GET', '/api/feed', 500, 4, 10)!.level).toBe('error');
    expect(requestLine('GET', '/api/nope', 404, 4, 10)!.level).toBe('info');
    expect(requestLine('GET', '/api/feed', 200, 1500, 10)).not.toBeNull();
    expect(requestLine('GET', '/api/feed', 200, 4, 100, true)).not.toBeNull();
  });

  it('omits private link codes, file names and sign-in addresses from the console', async () => {
    expect(requestLine('GET', '/link/private-code', 200, 1, 1)?.attrs.path).toBe('/link/...');
    expect(requestLine('GET', '/api/files/item/names.txt', 403, 1, 1)?.attrs.path).toBe('/api/files/...');
    const t = testApp();
    const lines: string[] = [];
    const app = createApp({ ...t.deps, log: createLog({ out: (_level, line) => lines.push(line) }) });
    const err = vi.spyOn(console, 'error').mockImplementation((line) => { lines.push(String(line)); });
    try {
      const res = await app.request('/link/private-code?q=search', { headers: t.asUser({ 'x-humanctl-email': 'unrecognized@example.test' }) });
      expect(res.status).toBe(403);
      expect(lines.join(' ')).toContain('403');
      expect(lines.join(' ')).not.toMatch(/unrecognized|private-code|search/);
    } finally { err.mockRestore(); }
  });

  it('reads the build from HUMANCTL_BUILD, a detached HEAD, a branch file or packed-refs', () => {
    expect(serverBuild('/nope', { HUMANCTL_BUILD: 'abc1234' })).toBe('abc1234');
    expect(serverBuild(tempDir('nogit'), {})).toBe('dev');
    const a = tempDir('git-a'); fs.mkdirSync(path.join(a, '.git')); fs.writeFileSync(path.join(a, '.git', 'HEAD'), `f46ac98${'a'.repeat(33)}\n`);
    expect(serverBuild(a, {})).toBe('f46ac98');
    const b = tempDir('git-b'); fs.mkdirSync(path.join(b, '.git', 'refs', 'heads'), { recursive: true }); fs.writeFileSync(path.join(b, '.git', 'HEAD'), 'ref: refs/heads/main\n'); fs.writeFileSync(path.join(b, '.git', 'refs', 'heads', 'main'), `1234567${'a'.repeat(33)}\n`);
    expect(serverBuild(b, {})).toBe('1234567');
    const c = tempDir('git-c'); fs.mkdirSync(path.join(c, '.git')); fs.writeFileSync(path.join(c, '.git', 'HEAD'), 'ref: refs/heads/x.y\n'); fs.writeFileSync(path.join(c, '.git', 'packed-refs'), `# pack-refs\n7654321${'a'.repeat(33)} refs/heads/x.y\n`);
    expect(serverBuild(c, {})).toBe('7654321');
  });
});

describe('the app writes to the log', () => {
  it('logs a kept request with its path and no query, skips a read, and keeps fault details off the wire', async () => {
    const t = testApp();
    const lines: [LogLevel, string][] = [];
    const log = createLog({ out: (lv, l) => lines.push([lv, l]) });
    const app = createApp({ ...t.deps, log });
    app.post('/boom', () => { throw new Error('the disk is gone'); });
    await app.request('/api/feed?q=secret', { headers: t.asUser() });
    expect(lines).toEqual([]);
    await app.request('/api/feed', {});
    expect(lines).toEqual([['warn', expect.stringMatching(/^server: request method=GET path=\/api\/feed status=401 ms=\d+ bytes=\d+$/)]]);
    const r = await app.request('/boom', { method: 'POST', headers: t.asUser() });
    expect(r.status).toBe(500);
    expect(await r.text()).not.toMatch(/disk/);
    await log.flush();
    expect(lines.some(([lv, l]) => lv === 'error' && /^server: Error: the disk is gone method=POST path=\/boom/.test(l))).toBe(true);

  });
});
