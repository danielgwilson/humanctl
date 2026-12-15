// The app owns the full-screen viewer and the board owns the pins. Publish the current pin model
// on each board render so the viewer layer (lib/viewer.ts, setViewerLayer) reflects every edit.

import { useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import { BoardZoomPins, type BoardZoomPinsProps } from '@humanctl/ui/blocks/board-zoom-pins';

type Model = Omit<BoardZoomPinsProps, 'image'> | null;
let model: Model = null;
const listeners = new Set<() => void>();

export function publishZoomPins(next: Model): void {
  model = next;
  for (const l of listeners) l();
}

function Layer({ img }: { img: RefObject<HTMLImageElement | null> }): ReactElement | null {
  const m = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => model, () => model);
  return m ? <BoardZoomPins image={img} {...m} /> : null;
}

/** The viewer's layer for a board card's picture: one function for the page's life. */
export const zoomPinsLayer = (img: RefObject<HTMLImageElement | null>): ReactElement => <Layer img={img} />;
