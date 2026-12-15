// Search for posts, boards and actions as you type in a panel above the feed. Keep the page readable behind it.
// Up and Down move the selection, Enter runs it, Tab stays in the field and Escape closes the panel and restores
// focus. Keyboard opening is immediate. A tap scales the panel into view.
import { useEffect, useRef, type ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import type { GlyphName } from '../icons/glyphs';
import { TabGlyph, type TabGlyphName } from '../icons/tab-glyph';
import { cn } from '../lib/cn';
import { AvatarTile, type TileHue, type TileMark } from '../ios/avatar-tile';
import { KeyCap } from '../ios/key-cap';
import { Pressable } from '../primitives/pressable';

export type PaletteIcon =
  | { kind: 'glyph'; name: GlyphName }
  | { kind: 'tab'; name: TabGlyphName }
  /** A character in the glyph's square: "?" for the key list. */
  | { kind: 'text'; text: string }
  /** A post's or a board's tile. */
  | { kind: 'tile'; mark: TileMark; hue: TileHue }
  /** The unread dot (Mark unread). */
  | { kind: 'dot' };

export interface PaletteRow {
  /** Rows of one group follow each other; a header names each group: Actions, Posts, Narrow the feed, Boards. */
  group: string;
  label: string;
  /** A second line: the post's title for an action on it, "agent in project · machine · when" for a post. */
  sub?: string;
  icon: PaletteIcon;
  /** At the right: keys ("⌘", ",") or words ("Needs you", "6"). */
  hint?: { keys: string[] } | { text: string };
}

export interface PaletteProps {
  open: boolean;
  /** A key opened it: it appears with no animation. */
  byKey: boolean;
  query: string;
  onQuery: (q: string) => void;
  rows: PaletteRow[];
  /** The highlighted row. */
  selected: number;
  onSelect: (index: number) => void;
  onRun: (index: number) => void;
  onClose: () => void;
  /** Inside a frame (the catalog) the panel sits in its parent instead of the window. */
  contained?: boolean;
}

const ID = 'palette-row';

function Icon({ icon }: { icon: PaletteIcon }): ReactElement {
  if (icon.kind === 'tile') return <span className="palette-tile"><AvatarTile mark={icon.mark} hue={icon.hue} /></span>;
  return (
    <span className="palette-glyph squircle">
      {icon.kind === 'glyph' ? <Glyph name={icon.name} /> : null}
      {icon.kind === 'tab' ? <TabGlyph name={icon.name} selected={false} /> : null}
      {icon.kind === 'text' ? <b className="type-subheadline-emphasized">{icon.text}</b> : null}
      {icon.kind === 'dot' ? <i className="palette-dot" /> : null}
    </span>
  );
}

export function Palette({ open, byKey, query, onQuery, rows, selected, onSelect, onRun, onClose, contained = false }: PaletteProps): ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // With Reduce Motion the panel may become visible a frame or two late. Retry focus for up to four frames
  // so typing goes to the field.
  useEffect(() => {
    if (!open) return undefined;
    const f = field.current;
    f?.focus({ preventScroll: true });
    let n = 4;
    let raf = 0;
    const again = (): void => {
      raf = requestAnimationFrame(() => {
        if (!f || document.activeElement === f) return;
        f.focus({ preventScroll: true });
        n -= 1;
        if (n > 0) again();
      });
    };
    if (document.activeElement !== f) again();
    return () => cancelAnimationFrame(raf);
  }, [open]);
  // A new query starts at the top of the list.
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);

  const move = (to: number): void => {
    if (!rows.length) return;
    const i = (to + rows.length) % rows.length;
    onSelect(i);
    const el = document.getElementById(`${ID}-${i}`);
    el?.scrollIntoView({ block: 'nearest' });
    if (i === 0 && list.current) list.current.scrollTop = 0;
  };

  let group = '';
  return (
    <div
      data-slot="palette"
      role="dialog"
      aria-label="Jump to a post, a board or an action"
      aria-hidden={!open}
      className={cn('palette squircle', contained ? 'absolute' : 'fixed', open && 'is-open', byKey && 'by-key')}
    >
      <div className="palette-field">
        <Glyph name="search" />
        <input
          ref={field}
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Jump to a post, a board or an action"
          aria-label="Jump to"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={rows.length ? `${ID}-${selected}` : undefined}
          tabIndex={open ? 0 : -1}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(selected + (e.key === 'ArrowDown' ? 1 : -1)); }
            else if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing && rows.length) onRun(selected); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
            // The focus stays in the field while the palette is open.
            else if (e.key === 'Tab') e.preventDefault();
          }}
          className="type-body text-label-primary placeholder:text-label-secondary"
        />
        <span className="palette-esc"><KeyCap>esc</KeyCap></span>
      </div>
      <div ref={list} id="palette-list" role="listbox" aria-label="Results" className="palette-list hairline-t">
        {rows.length ? rows.map((r, i) => {
          const head = r.group !== group ? r.group : null;
          group = r.group;
          return [
            head ? <div key={`h-${head}`} role="presentation" className="palette-head type-footnote-emphasized text-label-secondary">{head}</div> : null,
            <Pressable
              key={`${r.group}-${i}`}
              type="button"
              role="option"
              id={`${ID}-${i}`}
              tabIndex={-1}
              aria-selected={i === selected}
              onPointerMove={() => { if (i !== selected) onSelect(i); }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onRun(i)}
              className="palette-row"
            >
              <Icon icon={r.icon} />
              <span className="min-w-0">
                <span className="block truncate type-body">{r.label}</span>
                {r.sub ? <span className="block truncate type-footnote text-label-secondary tabular-nums">{r.sub}</span> : null}
              </span>
              <span className="palette-hint type-footnote text-label-secondary tabular-nums">
                {r.hint && 'keys' in r.hint ? r.hint.keys.map((k) => <KeyCap key={k}>{k}</KeyCap>) : null}
                {r.hint && 'text' in r.hint ? r.hint.text : null}
              </span>
            </Pressable>,
          ];
        }) : (
          <p className="palette-none type-subheadline text-label-secondary">Nothing matches. Try a project, a machine or a word from a title.</p>
        )}
      </div>
    </div>
  );
}
