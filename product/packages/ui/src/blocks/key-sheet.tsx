// Press ? for a panel in the bottom left corner. Feed shortcuts occupy the first column and global and
// board shortcuts the second. Keyboard opening is immediate. Tapping scales the panel into view.
import type { ReactElement } from 'react';
import { cn } from '../lib/cn';
import { KeyCap } from '../ios/key-cap';

export interface KeyRow {
  /** What the keys do: "Next, previous post". */
  what: string;
  /** Each cap in order: ["J", "K"], ["⌘", "K"]. */
  keys: string[];
}

export interface KeyGroup {
  title: string;
  rows: KeyRow[];
}

export interface KeySheetProps {
  open: boolean;
  /** A key opened it: it appears with no animation. */
  byKey: boolean;
  /** Two columns, each a list of groups. */
  columns: KeyGroup[][];
  /** Inside a frame (the catalog) the panel sits in its parent instead of the window. */
  contained?: boolean;
}

export function KeySheet({ open, byKey, columns, contained = false }: KeySheetProps): ReactElement {
  return (
    <div
      data-slot="key-sheet"
      role="region"
      aria-label="Keyboard shortcuts"
      aria-hidden={!open}
      className={cn('key-sheet squircle', contained ? 'absolute' : 'fixed', open && 'is-open', byKey && 'by-key')}
    >
      {columns.map((col, i) => (
        <div key={i}>
          {col.map((g) => (
            <section key={g.title} className="key-sheet-group">
              <h3 className="mb-6 type-footnote-emphasized text-label-secondary">{g.title}</h3>
              <dl>
                {g.rows.map((r) => (
                  <div key={r.what} className="key-sheet-row type-subheadline">
                    <dt className="min-w-0">{r.what}</dt>
                    <dd className="flex flex-none gap-4">
                      {r.keys.map((k) => <KeyCap key={k}>{k}</KeyCap>)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}
