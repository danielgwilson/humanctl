// Console only. Keep request bodies, query strings and credentials out of the log.
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogAttrs = Record<string, string | number | boolean | undefined | null>;
export interface Log {
  debug(msg: string, attrs?: LogAttrs): void;
  info(msg: string, attrs?: LogAttrs): void;
  warn(msg: string, attrs?: LogAttrs): void;
  error(msg: string, attrs?: LogAttrs): void;
  exception(err: unknown, attrs?: LogAttrs): void;
  flush(): Promise<void>;
}

export interface LogOpts {
  out?: (level: LogLevel, line: string) => void;
}

/** `key=value` pairs, quoted when a value has a space, in the order given. */
export function logfmt(attrs: LogAttrs): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => { const s = String(v); return `${k}=${/[\s"=]/.test(s) ? JSON.stringify(s) : s}`; })
    .join(' ');
}

export function createLog(opts: LogOpts = {}): Log {
  const out = opts.out ?? ((level: LogLevel, line: string) => {
    (level === 'error' || level === 'warn' ? console.error : console.log)(line);
  });
  const write = (level: LogLevel, msg: string, attrs: LogAttrs = {}): void => {
    const rest = logfmt(attrs);
    try { out(level, `server: ${msg}${rest ? ' ' + rest : ''}`); } catch { /* stdout can close first */ }
  };
  return {
    debug: (m, a) => write('debug', m, a),
    info: (m, a) => write('info', m, a),
    warn: (m, a) => write('warn', m, a),
    error: (m, a) => write('error', m, a),
    exception(err, attrs = {}) {
      const e = err instanceof Error ? err : new Error(String(err));
      write('error', `${e.name || 'Error'}: ${e.message}`, attrs);
    },
    flush: () => Promise.resolve(),
  };
}

export function logPath(url: string): string {
  return (url.split('?')[0] ?? '')
    .replace(/^\/link\/.*/, '/link/...')
    .replace(/^\/api\/(link|files|voice|posts|boards|replies)\/.*/, '/api/$1/...')
    .slice(0, 200);
}

/** Record page views, writes, failures and slow answers. */
export function requestLine(method: string, url: string, status: number, ms: number, bytes: number, all = false): { level: LogLevel; attrs: LogAttrs } | null {
  const path = logPath(url);
  const page = method === 'GET' && path !== '/healthz' && !path.startsWith('/api/') && !/\.[a-z0-9]{2,5}$/i.test(path);
  const level: LogLevel = status >= 500 ? 'error' : status >= 400 && status !== 404 ? 'warn' : 'info';
  const keep = all || page || status >= 400 || ms >= 1000 || (method !== 'GET' && method !== 'HEAD');
  if (!keep) return null;
  return { level, attrs: { method, path, status, ms: Math.round(ms), bytes } };
}
