// Verify the default port against Node's implementation of the Fetch blocked-port list
// (https://fetch.spec.whatwg.org/#port-blocking). Browsers and Node reject blocked ports such as 4190 before
// connecting. Testing with fetch also covers future changes to the list.

import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { DEFAULT_PORT } from '../src/config.ts';

describe('the default port', () => {
  it('is not refused by fetch as a blocked port', async () => {
    // The host is in .invalid (RFC 6761), so nothing is ever contacted: fetch refuses a blocked port
    // before any lookup with cause "bad port", and an allowed port fails at the lookup instead.
    const err = await fetch(`http://port-check.invalid:${DEFAULT_PORT}/`).then(() => null, (e: unknown) => e);
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : '';
    expect(cause).not.toMatch(/bad port/i);
  });

  it('is told apart from a blocked one by the check above', async () => {
    const err = await fetch('http://port-check.invalid:4190/').then(() => null, (e: unknown) => e);
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : '';
    expect(cause).toMatch(/bad port/i);
  });

  it('serves a fetch when something listens there (control)', async () => {
    const s = http.createServer((_q, r) => r.end('ok'));
    await new Promise<void>((done) => s.listen(0, '127.0.0.1', done));
    const { port } = s.address() as AddressInfo;
    const body = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    await new Promise<void>((done) => s.close(() => done()));
    expect(body).toBe('ok');
  });
});
