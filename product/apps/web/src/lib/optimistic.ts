// Serialize writes by key. Marks, reactions and Archive update immediately. A quick Undo waits for
// the original write to reach the server. Only the latest response updates the display.

import { writing } from './ticket';

const writes = new Map<string, Promise<void>>();
const latest = new Map<string, number>();

/** Runs write after this key's earlier ones. last: no later write of the key was made while this one ran. */
export async function optimistic<T>(key: string, write: () => Promise<T>): Promise<{ r: T; last: boolean }> {
  const mine = (latest.get(key) ?? 0) + 1;
  latest.set(key, mine);
  const settle = writing();
  const queued = (writes.get(key) ?? Promise.resolve()).then(write);
  writes.set(key, queued.then(() => undefined, () => undefined));
  try {
    const r = await queued;
    return { r, last: latest.get(key) === mine };
  } finally {
    settle();
  }
}
