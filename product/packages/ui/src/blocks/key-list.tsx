// Every key the page and a board answer to, in two columns of groups, each key drawn as a key cap
// (lib/hub-palette-page.ts:55, :196-206; Settings' Keyboard section, lib/hub-settings-page.ts:194-200).
import type { ReactElement } from 'react';

export interface KeyRow {
  /** What the key does: "Next, previous post". */
  what: string;
  /** Each key cap's words: ["J", "K"], ["⌘", "K"]. */
  keys: string[];
}
export interface KeyGroup { title: string; rows: KeyRow[] }

export interface KeyListProps {
  /** Two columns, each a list of groups. */
  columns: KeyGroup[][];
}

export function KeyList({ columns }: KeyListProps): ReactElement {
  return (
    <div data-slot="key-list" className="key-list">
      {columns.map((groups, i) => (
        <div key={i}>
          {groups.map((g) => (
            <div key={g.title} className="key-group">
              <h3 className="key-group-title type-footnote-emphasized text-label-secondary">{g.title}</h3>
              <dl>
                {g.rows.map((r) => (
                  <div key={r.what} className="key-row type-subheadline">
                    <dt className="min-w-0">{r.what}</dt>
                    <dd className="key-caps">
                      {r.keys.map((k) => <kbd key={k} className="key-cap">{k}</kbd>)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
