// feed follow's watchdog (commands/feed.ts): the server's `: ping` every 15 s counts as hearing it, so a quiet stream
// stays up; a stream that sends nothing at all is still reconnected after 45 s. In-process, on fake timers, with a
// fake fetch: no server and no network.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { EXIT, type Io } from '../src/io.ts';
import { run } from '../src/run.ts';

/** A /api/stream that says hello, then sends `: ping` every `pingMs` (or nothing, when null), until aborted. */
function fakeStream(pingMs: number | null): { fetch: typeof fetch; opened: () => number } {
  let opened = 0;
  const fetchFake = (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    opened += 1;
    const enc = new TextEncoder();
    let ping: ReturnType<typeof setInterval> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(`event: hello\ndata: ${JSON.stringify({ cursor: '1', resumed: opened > 1 })}\n\n`));
        if (pingMs !== null) ping = setInterval(() => c.enqueue(enc.encode(': ping\n\n')), pingMs);
        init?.signal?.addEventListener('abort', () => { clearInterval(ping); c.error(new DOMException('aborted', 'AbortError')); });
      },
      cancel() { clearInterval(ping); },
    });
    return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  };
  return { fetch: fetchFake as typeof fetch, opened: () => opened };
}

function io(f: typeof fetch): { io: Io; out: string[] } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-follow-'));
  const out: string[] = [];
  const x: Io = {
    env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: 'test-token' },
    cwd: home, out: (l) => out.push(l), err: () => undefined, readStdin: () => Promise.resolve(''), fetch: f,
  };
  return { io: x, out };
}

describe('feed follow on a quiet stream', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('stays up through 60 s of pings only: no down, one connection', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const s = fakeStream(15_000);
    const t = io(s.fetch);
    const done = run(['feed', 'follow', '--timeout', '61'], t.io);
    await vi.advanceTimersByTimeAsync(62_000);
    expect(await done).toBe(EXIT.timeout);
    expect(t.out.filter((l) => l.includes('"down"'))).toEqual([]);
    expect(s.opened()).toBe(1);
  });

  it('still reconnects a stream that sends nothing for 45 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const s = fakeStream(null);
    const t = io(s.fetch);
    const done = run(['feed', 'follow', '--timeout', '61'], t.io);
    await vi.advanceTimersByTimeAsync(62_000);
    expect(await done).toBe(EXIT.timeout);
    expect(t.out.map((l) => JSON.parse(l) as { event: string; reason?: string })).toEqual([{ event: 'down', reason: 'no ping for 45 s' }, { event: 'up' }]);
    expect(s.opened()).toBe(2);
  });
});
