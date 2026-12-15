// Display two square board tiles per row on a phone and four on a laptop. Use a cover when available,
// then a two-by-two picture grid with gray empty cells, then the board icon at 44% width. Beneath each
// tile show the title on up to two lines, followed by vote count and publication date. Tap to open the board.
import { type ReactElement } from 'react';
import { AvatarTile } from '../ios/avatar-tile';
import { Pressable } from '../primitives/pressable';
import type { Hue } from '../lib/post-types';

export interface BoardTile {
  id: string;
  title: string;
  /** The words under the title, each kept whole when the line wraps: ["36 of 60 voted", "Nov 30"]. */
  line: string[];
  /** The board's project color, for a board with no picture. */
  hue: Hue;
  /** The cover's address: the whole tile, in place of the four. */
  cover?: string;
  /** Up to four pictures' addresses, two by two. */
  pictures: string[];
}

export interface BoardTilesProps {
  tiles: BoardTile[];
  onOpen: (id: string) => void;
  /** A heading over the tiles: a group's name. */
  label?: string;
}

function Face({ t }: { t: BoardTile }): ReactElement {
  if (t.cover) return <img src={t.cover} alt="" loading="lazy" decoding="async" draggable={false} className="board-tile-cover" />;
  if (t.pictures.length) {
    return (
      <span className="board-tile-quad">
        {[0, 1, 2, 3].map((i) => (t.pictures[i] ? <img key={i} src={t.pictures[i]} alt="" loading="lazy" decoding="async" draggable={false} /> : <i key={i} />))}
      </span>
    );
  }
  return (
    <span className="board-tile-icon">
      <AvatarTile mark="board" hue={t.hue} />
    </span>
  );
}

export function BoardTiles({ tiles, onOpen, label }: BoardTilesProps): ReactElement {
  return (
    <>
      {label ? <p className="board-tiles-label">{label}</p> : null}
      <div data-slot="board-tiles" className="mx-gutter mt-8 grid grid-cols-2 gap-x-14 gap-y-board-tiles-row wide:grid-cols-4 wide:gap-x-10 wide:gap-y-14">
        {tiles.map((t) => (
          <Pressable key={t.id} type="button" onClick={() => onOpen(t.id)} className="board-tile min-w-0 text-left">
            <span className="board-tile-face squircle">
              <Face t={t} />
            </span>
            <span className="board-tile-title mt-6 type-footnote-emphasized">{t.title}</span>
            <span className="board-tile-line type-caption text-label-secondary tabular-nums">
              <span className="board-tile-words">{t.line.map((w) => <span key={w} className="board-tile-word">{w}</span>)}</span>
            </span>
          </Pressable>
        ))}
      </div>
    </>
  );
}
