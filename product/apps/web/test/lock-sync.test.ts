// The eye through the lock while the first lock read is pending or failed: nothing shows without the server's answer.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const lockInfo = (on: boolean) => ({ on, here: 1, total: 1, can: true, rpId: 'localhost', allow: ['YQ'], devices: ['Mac'], challenge: 'Y2hhbGw', setup: '' });
const api = vi.hoisted(() => ({ lock: vi.fn(), lockUnlock: vi.fn(), lockRelease: vi.fn() }));
const hidden = vi.hoisted(() => ({ on: false, showHidden: vi.fn() }));
const toasts = vi.hoisted(() => ({ list: [] as string[] }));

vi.mock('../src/lib/api', () => ({ api }));
vi.mock('../src/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('../src/lib/toast', () => ({ showToast: (m: string) => { toasts.list.push(m); } }));
vi.mock('../src/lib/hidden', () => ({
  hiddenOn: () => hidden.on, hiddenGrace: vi.fn(), hideHidden: vi.fn(), onHiddenOff: vi.fn(), showHidden: hidden.showHidden,
}));

const get = vi.fn();

beforeEach(() => {
  vi.resetModules();
  toasts.list.length = 0;
  hidden.on = false;
  hidden.showHidden.mockReset();
  api.lock.mockReset();
  get.mockReset();
  vi.stubGlobal('window', { isSecureContext: true, PublicKeyCredential: function PublicKeyCredential() {} });
  vi.stubGlobal('navigator', { userAgent: 'Linux Chrome/1', maxTouchPoints: 0, credentials: { get } });
});

const deferred = <T>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };

describe('showThroughLock before the first lock read lands', () => {
  it('waits for a read in flight, and asks for the passkey when the lock turns out on', async () => {
    const read = deferred<{ ok: true; data: { lock: ReturnType<typeof lockInfo> } }>();
    api.lock.mockReturnValueOnce(read.promise);
    let readsAtPrompt = -1;
    get.mockImplementation(async () => { readsAtPrompt = api.lock.mock.calls.length; return null; }); // the prompt is cancelled
    const { keepLock, showThroughLock } = await import('../src/lib/lock');
    Object.assign(globalThis, { document: { hidden: false } });
    keepLock();
    const shown = showThroughLock('eye');
    await Promise.resolve();
    expect(hidden.showHidden).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    read.resolve({ ok: true, data: { lock: lockInfo(true) } });
    await shown;
    expect(readsAtPrompt).toBe(1); // the tap shared the read in flight
    expect(get).toHaveBeenCalledTimes(1);
    expect(hidden.showHidden).not.toHaveBeenCalled();
  });

  it('shows at once when the late answer says the lock is off', async () => {
    const read = deferred<{ ok: true; data: { lock: ReturnType<typeof lockInfo> } }>();
    api.lock.mockReturnValueOnce(read.promise);
    const { syncLock, showThroughLock } = await import('../src/lib/lock');
    void syncLock();
    const shown = showThroughLock('eye');
    read.resolve({ ok: true, data: { lock: lockInfo(false) } });
    await shown;
    expect(hidden.showHidden).toHaveBeenCalledWith('eye');
  });
});

describe('showThroughLock when the lock read fails', () => {
  it('shows nothing, says why, and works on a later tap', async () => {
    api.lock.mockResolvedValueOnce({ ok: false, error: 'offline' });
    const { showThroughLock } = await import('../src/lib/lock');
    await showThroughLock('eye');
    expect(hidden.showHidden).not.toHaveBeenCalled();
    expect(toasts.list.some((m) => /Could not check the Hidden lock/.test(m))).toBe(true);
    api.lock.mockResolvedValueOnce({ ok: true, data: { lock: lockInfo(false) } });
    await showThroughLock('eye');
    expect(hidden.showHidden).toHaveBeenCalledWith('eye');
  });

  it('treats a thrown read as a failure', async () => {
    api.lock.mockRejectedValueOnce(new Error('network'));
    const { showThroughLock } = await import('../src/lib/lock');
    await showThroughLock('eye');
    expect(hidden.showHidden).not.toHaveBeenCalled();
  });
});

describe('a second tap while the device is asked', () => {
  it('gets a toast and no second prompt', async () => {
    api.lock.mockResolvedValue({ ok: true, data: { lock: lockInfo(true) } });
    const prompt = deferred<null>();
    get.mockReturnValueOnce(prompt.promise);
    const { showThroughLock } = await import('../src/lib/lock');
    const first = showThroughLock('eye');
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    await showThroughLock('eye');
    expect(toasts.list.some((m) => /^Waiting for/.test(m))).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    prompt.resolve(null);
    await first;
    expect(hidden.showHidden).not.toHaveBeenCalled();
  });
});
