import { afterEach, expect, it, vi } from 'vitest';

import { api, call } from '../src/lib/api';

afterEach(() => { vi.unstubAllGlobals(); });

it.each(['{"ok":', '', 'null', '<html>Sign in</html>'])('treats a 200 without a JSON receipt as unconfirmed (%s)', async (body) => {
  const send = vi.fn(async () => new Response(body, { status: 200 }));
  vi.stubGlobal('fetch', send);
  const result = await call('POST', '/api/posts/studio/desk/one/marks', { mark: 'saved', on: true });
  expect(result).toMatchObject({ ok: false, status: 0, signedOut: false });
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not replace the Feed with a truncated response or change a sign-out into a retry', async () => {
  const read = vi.fn()
    .mockResolvedValueOnce(new Response('{"items":[', { status: 200 }))
    .mockResolvedValueOnce(new Response('', { status: 401 }))
    .mockResolvedValueOnce(Response.json({ items: [], next: null, needsYou: 0 }));
  vi.stubGlobal('fetch', read);
  expect(await api.feed()).toMatchObject({ ok: false, status: 0, signedOut: false });
  expect(await api.feed()).toMatchObject({ ok: false, status: 401, signedOut: true });
  expect(await api.feed()).toMatchObject({ ok: true, status: 200, data: { items: [] } });
  expect(read).toHaveBeenCalledTimes(3);
});
