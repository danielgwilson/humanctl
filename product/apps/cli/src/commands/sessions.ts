// Optional reporting across all projects. A private address says nothing
// about permission to share text. Only --titles opts in to excerpts.

import { CLI_NAME } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, reportError, type Io } from '../io.ts';
import { inferHarness } from '../origin.ts';
import { buildDigest } from '../sessions/digest.ts';
import { sessionPin, sessionsServiceCommand } from './sessions-service.ts';

const EVERY_MIN_S = 15;

const count = (v: string | undefined, flag: string): number | undefined => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--${flag} takes a positive number, not ${JSON.stringify(v)}`);
  return n;
};

export async function sessionsCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub === 'install' || sub === 'uninstall' || sub === 'status') {
    parse(rest, {});
    return sessionsServiceCommand(sub, io);
  }
  if (sub === 'clear') {
    parse(rest, {});
    const { client, cfg } = clientFor(io);
    const cleared = await client.clearDigest(await hostOf(client, cfg));
    json(io, { ...cleared, url: cfg.server });
    return EXIT.ok;
  }
  if (sub !== 'push') throw new UsageError('sessions takes push, clear, install, uninstall or status');
  const { values: f } = parse(rest, {
    every: { type: 'string' }, limit: { type: 'string' }, 'max-age-h': { type: 'string' },
    titles: { type: 'boolean' }, 'no-titles': { type: 'boolean' },
  });
  if (f.titles && f['no-titles']) throw new UsageError('give --titles or --no-titles, not both');
  const every = f.every === undefined ? 0 : Math.max(EVERY_MIN_S, count(f.every, 'every') ?? 0);
  const limit = count(f.limit, 'limit');
  const maxAgeH = count(f['max-age-h'], 'max-age-h');
  const { client, cfg } = clientFor(io);
  const pin = io.env.HUMANCTL_SESSIONS_PIN;
  if (pin !== undefined && (f.titles || io.env.HUMANCTL_SERVER || io.env.HUMANCTL_TOKEN || pin !== sessionPin(cfg))) {
    throw new UsageError('session sharing paused because the saved destination or credentials changed. Check humanctl config, then run humanctl sessions install again to resume.');
  }
  const host = await hostOf(client, cfg);
  const server = cfg.server!;
  const titles = f.titles === true;
  const origin = { harness: inferHarness(io.env) };
  if (io.tty) io.err(`Sharing recent session metadata across projects with ${server}. ${titles ? 'Includes up to 120 characters of each first prompt.' : 'No prompt excerpts or folder names.'}`);

  const once = async (): Promise<boolean> => {
    try {
      const d = buildDigest({ titles, ...(limit !== undefined ? { limit } : {}), ...(maxAgeH !== undefined ? { maxAgeH } : {}), ...(io.env.HOME ? { home: io.env.HOME } : {}) });
      const r = await client.putDigest(host, { ...d, origin });
      json(io, { ok: true, pushed: true, url: server, host: r.host, sessions: r.sessions, titles: r.titles, ts: r.ts });
      return true;
    } catch (e) {
      reportError(io, e);
      return false;
    }
  };

  if (!every) return (await once()) ? EXIT.ok : EXIT.failed;
  // One push at a time: the next starts `every` seconds after the last one ends. SIGINT or SIGTERM stops
  // it with exit 0; the handlers are in place before the first push, so a stop right after it still exits 0.
  return await new Promise<number>((resolve) => {
    let timer: NodeJS.Timeout | null = null;
    let stopped = false;
    const stop = (): void => { stopped = true; if (timer) clearTimeout(timer); process.off('SIGINT', stop); process.off('SIGTERM', stop); resolve(EXIT.ok); };
    const next = (): void => { if (!stopped) timer = setTimeout(() => { void once().then(next); }, every * 1000); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    io.err(`${CLI_NAME}: pushing every ${every}s; ctrl-c to stop`);
    void once().then(next);
  });
}
