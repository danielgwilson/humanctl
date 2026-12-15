// The board screen's door: the lazy chunk behind Suspense, and what shows when the chunk does not arrive
// (a dropped or timed-out request on a weak signal). Without it the failed import unmounts the whole page.

import { Component, Suspense, type ReactElement, type ReactNode } from 'react';
import { BoardShell } from '@humanctl/ui/blocks/board-shell';
import { BoardCardSkeleton } from '@humanctl/ui/blocks/board-skeleton';
import { Notice } from '@humanctl/ui/ios/notice';

import { LazyBoardScreen } from '../lib/board-chunk';
import type { BoardScreenProps } from './board';

class ChunkGuard extends Component<{ failed: (retry: () => void) => ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  // The failed chunk stays failed for this page (lib/board-chunk.ts): a reload, on the board's own address, asks again.
  private retry = (): void => { window.location.reload(); };
  override render(): ReactNode {
    return this.state.failed ? this.props.failed(this.retry) : this.props.children;
  }
}

export function BoardGate(props: BoardScreenProps): ReactElement {
  const { rail } = props;
  const failed = (retry: () => void): ReactNode => (
    <BoardShell bar={null} progress={null} controls={null} rail={rail} stage={<Notice title="The board did not load" text="The connection dropped before it arrived." action={{ label: 'Try again', onPress: retry }} />} />
  );
  // The chunk loads behind the board's own placeholder, with the rail (screens/board.tsx draws the same one while the board's data loads).
  const wait = <BoardShell bar={null} progress={null} controls={null} rail={rail} stage={<BoardCardSkeleton />} />;
  return <ChunkGuard failed={failed}><Suspense fallback={wait}><LazyBoardScreen {...props} /></Suspense></ChunkGuard>;
}
