// A resync compares imported rows with the source only while the import remains the latest writer.
// Count and report app changes separately so edits after import do not look like import failures.
// Follow olderImportOverApp in project-boards.ts for board documents. For posts, track edits per field
// so the checker still compares any fields the app left untouched.

import { itemKey, type ItemRef } from '../project.ts';
import { obj, type J, type Statements } from '../sql.ts';

/** Board document event types and the table each writes, as project-boards.ts applies them. */
const DOC_TABLE: Record<string, string> = { 'board.voter': 'board_voters', 'vote.set': 'votes', 'board_note.set': 'board_notes', 'pin.set': 'pins', 'board.log': 'board_log' };
const ITEM_TYPES = ['post.put', 'note.put', 'ask.put', 'reaction.set'];

export const fromImport = (source: unknown): boolean => typeof source === 'string' && source.startsWith('import:');

export interface AppWrites {
  /** `${table}\t${boardId}\t${key}` with the key checkBoardDocs folds by. */
  boardDocs: Set<string>;
  /** Item keys of posts, notes and asks, and `${itemKey}\n${emoji}\n${by}` of reactions. */
  items: Set<string>;
  /** Per item key, the payload fields the new app's writes set (title, summary, body, agent, status, ...). */
  fields: Map<string, Set<string>>;
}

/** Every board document and feed item whose write on the row came from the new app, not from an import. */
export function appWrites(q: Statements, ownerId: string): AppWrites {
  // Per key: does a row exist, did the app write it, and when (the projector's view of the row).
  const row = new Map<string, { exists: boolean; byApp: boolean; at: number }>();
  const fields = new Map<string, Set<string>>();
  const types = [...Object.keys(DOC_TABLE), ...ITEM_TYPES];
  const rows = q.all(`SELECT type, source, created_at, payload FROM events WHERE owner_id = ? AND type IN (${types.map(() => '?').join(', ')}) ORDER BY seq`, ownerId, ...types);
  for (const e of rows) {
    let p: J;
    try { p = JSON.parse(String(e.payload)) as J; } catch { continue; }
    const type = String(e.type);
    const imported = fromImport(e.source);
    const at = Date.parse(String(e.created_at));
    const table = DOC_TABLE[type];
    let key: string;
    if (table) {
      const k = table === 'board_log' ? p.logId : table === 'board_voters' ? p.voterId : `${String(p.voterId)}/${String(p.cardId)}`;
      key = `doc\t${table}\t${String(p.boardId)}\t${String(k)}`;
      const prev = row.get(key);
      if (table !== 'board_log' && imported && prev?.exists && prev.byApp && prev.at > at) continue;
      row.set(key, { exists: p.op !== 'delete', byApp: !imported, at });
    } else {
      const item = obj(p.item) as ItemRef | undefined;
      if (!item) continue;
      const k = itemKey(item);
      key = type === 'reaction.set' ? `item\t${k}\n${String(p.emoji)}\n${String(p.by)}` : `item\t${k}`;
      row.set(key, { exists: true, byApp: !imported, at });
      if (!imported && type !== 'reaction.set') {
        const f = fields.get(k) ?? new Set<string>();
        for (const name of Object.keys(p)) if (name !== 'item' && p[name] !== undefined && p[name] !== null) f.add(name);
        fields.set(k, f);
      }
    }
  }
  const out: AppWrites = { boardDocs: new Set(), items: new Set(), fields };
  for (const [key, r] of row) {
    if (!r.byApp) continue;
    if (key.startsWith('doc\t')) out.boardDocs.add(key.slice(4));
    else out.items.add(key.slice(5));
  }
  return out;
}
