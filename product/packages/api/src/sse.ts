// A reader for text/event-stream bodies (the server's waits), for clients
// that use fetch: Node and the CLI. A browser uses EventSource instead.

export interface SseMessage { event: string; data: string; id: string | null }

/**
 * `onBytes` runs on every chunk the server sends, its `: ping` comment lines included (they yield no message), so a
 * caller's watchdog can tell a quiet line from a dead one.
 */
export async function* readSse(body: ReadableStream<Uint8Array>, onBytes?: () => void): AsyncGenerator<SseMessage> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  let event = 'message'; let data: string[] = []; let id: string | null = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      onBytes?.();
      buf += value;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        if (line === '') {
          if (data.length) yield { event, data: data.join('\n'), id };
          event = 'message'; data = []; id = null;
        } else if (line.startsWith(':')) continue;
        else {
          const i = line.indexOf(':');
          const field = i < 0 ? line : line.slice(0, i);
          const v = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
          if (field === 'event') event = v;
          else if (field === 'data') data.push(v);
          else if (field === 'id') id = v;
        }
      }
    }
  } finally {
    // The caller stopped reading (a wait ended): close the line rather than leave it open.
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
