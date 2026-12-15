// Hidden on the Taste tab (lib/hub-hidden-page.ts:350-361 hidBoardBlock, CSS :78-93; the panel
// lib/hub-hidden-panel-page.ts:182-210 hidPanelHtml, CSS :35-60). A second grouped box under the boards holds one
// locked "Hidden" row: a gray tile with the eye struck through, a lock that turns into an eye, a chevron that
// turns down. A tap shows hidden things; open, the box lists the hidden boards, and under it the panel lists
// what is hidden by source and one by one, each with Unhide, then whatever the screen adds (the lock).
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Glyph } from '../icons/glyph';
import { AvatarTile } from '../ios/avatar-tile';
import { Pressable } from '../primitives/pressable';
import type { BoardListRow } from './board-list';

export interface HiddenListEntry {
  /** Stable across draws: the rule's key, the item's key, the board's id. */
  key: string;
  /** "Everything from Codex in fundraise on mbp", a post's first line, a board's title. */
  title: string;
  /** "3 posts · 1 board", "Ask · fundraise", "Board". */
  detail: string;
}

export interface HiddenListProps {
  /** Hidden things show: the row reads open and the boards and the panel are drawn. */
  open: boolean;
  /** The hidden boards, drawn as the Taste list draws a board. */
  boards: BoardListRow[];
  onToggle: () => void;
  onOpenBoard: (id: string) => void;
  /** "Hidden by source": one entry per rule. */
  sources?: HiddenListEntry[];
  /** "Hidden one by one": posts, then boards. */
  ones?: HiddenListEntry[];
  onUnhide?: (group: 'source' | 'one', key: string) => void;
  /** Drawn after the lists while open: the lock group. */
  children?: ReactNode;
}

function Group({ label, entries, group, onUnhide }: { label: string; entries: HiddenListEntry[]; group: 'source' | 'one'; onUnhide?: HiddenListProps['onUnhide'] }): ReactElement {
  return (
    <>
      <p className="mx-32 mt-20 type-footnote-emphasized text-label-secondary">{label}</p>
      <div className="squircle relative mx-gutter mt-8 overflow-hidden rounded-control bg-bg-grouped">
        {entries.map((e) => (
          <div key={e.key} className="hidden-entry">
            <span className="min-w-0 flex-1">
              <span className="hidden-entry-title type-body">{e.title}</span>
              <span className="mt-px block type-subheadline text-label-secondary tabular-nums">{e.detail}</span>
            </span>
            <Pressable type="button" aria-label={`Unhide ${e.title}`} onClick={() => onUnhide?.(group, e.key)} className="min-h-tap-target flex-none px-12 type-body text-tint-text transition-press active:opacity-(--number-press-opacity) pointer-hover:opacity-(--number-hover-dim)">
              Unhide
            </Pressable>
          </div>
        ))}
      </div>
    </>
  );
}

export function HiddenList({ open, boards, onToggle, onOpenBoard, sources = [], ones = [], onUnhide, children }: HiddenListProps): ReactElement {
  return (
    <div data-slot="hidden-list" data-open={open ? '' : undefined}>
      <div className="squircle relative mx-gutter mt-24 overflow-hidden rounded-control bg-bg-grouped">
        <Pressable type="button" aria-expanded={open} onClick={onToggle} className="board-list-row hidden-row w-full text-left">
          <span className="squircle grid size-avatar place-items-center rounded-avatar bg-project-gray text-label-on-color">
            <Glyph name="eyeOff" className="size-glyph-row" />
          </span>
          <span className="board-list-title type-body">Hidden</span>
          <span className="hidden-switch" aria-hidden="true">
            <Glyph name="lock" className="hidden-switch-off size-glyph-small text-label-secondary" />
            <Glyph name="eye" className="hidden-switch-on size-glyph-small text-hidden-mark" />
          </span>
          <Glyph name="chev" className="hidden-chev size-glyph-mini text-label-tertiary" />
        </Pressable>
        {open
          ? boards.map((b) => {
            const p = b.progress && b.progress.total > 0 ? Math.max(0, Math.min(1, b.progress.done / b.progress.total)) : 0;
            return (
              <Pressable key={b.id} type="button" onClick={() => onOpenBoard(b.id)} className="board-list-row w-full text-left">
                <AvatarTile mark="board" hue={b.hue} />
                <span className="min-w-0">
                  <span className="board-list-title type-body">{b.title}</span>
                  <span className="board-list-facts mt-2 type-subheadline text-label-secondary tabular-nums">
                    {b.change ? <b className="font-semibold text-tint-text">{`${b.change} · `}</b> : null}
                    {b.facts}
                  </span>
                  {b.progress ? <span role="img" aria-label={b.progress.label} className="board-list-bar mt-board-row-bar" style={{ '--p': p } as CSSProperties} /> : null}
                </span>
                <Glyph name="chev" className="size-glyph-mini text-label-tertiary" />
              </Pressable>
            );
          })
          : null}
      </div>
      {open ? (
        <div data-slot="hidden-panel">
          {sources.length ? <Group label="Hidden by source" entries={sources} group="source" onUnhide={onUnhide} /> : null}
          {ones.length ? <Group label="Hidden one by one" entries={ones} group="one" onUnhide={onUnhide} /> : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}
