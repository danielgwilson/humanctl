// A question can be stored as a post with a choices block or as an imported ask.
// The server flags changes to the former with `ask: true`. The CLI presents both
// as type ask in feed follow, inbox and hooks. Keep the key intact so replies can
// still reach the original post.

import type { Change } from '@humanctl/api';

export function askAsToday(c: Change): Change {
  if (!c.item?.ask) return c;
  return { ...c, item: { type: 'ask', host: c.item.host, workspace: c.item.workspace, id: c.item.id, ...(c.item.session ? { session: c.item.session } : {}) } };
}
