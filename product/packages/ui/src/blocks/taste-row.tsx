// Taste profile and Up next share a row layout below the voting calendar. Each has a tile, title, summary
// with a bold figure or one line per detail, and a chevron. Tap to open the destination.
import type { ReactElement } from 'react';
import { AvatarTile, type TileHue, type TileMark } from '../ios/avatar-tile';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';

export interface TasteRowProps {
  title: string;
  /** "Next board: about **62%** of predictions should match · getting better": the words before, the figure, after. */
  line: { before: string; bold?: string; after?: string };
  /** More lines under it, each cut to one line: Up next's "14 cards · then 242 on 3 more boards". */
  more?: string[];
  mark: TileMark;
  hue: TileHue;
  /** A click from Enter or Space sets `byKey`, so the next screen fades into place. */
  onOpen: (byKey: boolean) => void;
}

export function TasteRow({ title, line, more = [], mark, hue, onOpen }: TasteRowProps): ReactElement {
  return (
    <div data-slot="taste-row" className="squircle relative mx-gutter mt-8 overflow-hidden rounded-control bg-bg-grouped">
      <Pressable type="button" onClick={(e) => onOpen(e.detail === 0)} className="taste-row w-full text-left">
        <AvatarTile mark={mark} hue={hue} />
        <span className="min-w-0">
          <span className="taste-row-title type-body">{title}</span>
          <span className={more.length ? 'taste-row-one mt-2 type-subheadline text-label-secondary tabular-nums' : 'taste-row-line mt-2 type-subheadline text-label-secondary tabular-nums'}>
            {line.before}
            {line.bold ? <b className="font-semibold text-label-primary">{line.bold}</b> : null}
            {line.after ?? ''}
          </span>
          {more.map((m) => <span key={m} className="taste-row-one type-subheadline text-label-secondary tabular-nums">{m}</span>)}
        </span>
        <Glyph name="chev" className="size-glyph-mini text-label-tertiary" />
      </Pressable>
    </div>
  );
}
