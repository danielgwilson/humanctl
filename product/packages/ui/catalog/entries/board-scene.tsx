// A whole board screen made of the registry parts, for the board entries' states.
import { useState, type ReactElement, type ReactNode } from 'react';
import { BoardCard, type BoardDrag } from '../../src/blocks/board-card';
import { BoardControls } from '../../src/blocks/board-controls';
import { BoardDetails } from '../../src/blocks/board-details';
import { BoardShell } from '../../src/blocks/board-shell';
import { NavBar, NavBarTextButton } from '../../src/ios/nav-bar';
import { ProgressBar } from '../../src/ios/progress-bar';
import { TabBar } from '../../src/ios/tab-bar';
import { IconButton } from '../../src/primitives/icon-button';
import type { BoardAnswer, BoardCardData, BoardDir } from '../../src/lib/board-types';
import { noop } from './kit';

export interface BoardSceneProps {
  title: string;
  at: number;
  total: number;
  cards: BoardCardData[];
  answers: BoardAnswer[];
  last?: { text: string; tone?: BoardAnswer['tone'] };
  details?: boolean;
  pose?: { x: number; y: number };
  /** A landscape picture on top: the column grows. */
  land?: boolean;
  /** A stint of the run across boards: its section under the progress line. */
  section?: string;
  /** Over the top of the stage: the prediction after an answer. */
  slip?: ReactNode;
}

export function BoardScene({ title, at, total, cards, answers, last, details = false, pose, land = false, section, slip }: BoardSceneProps): ReactElement {
  const [drag, setDrag] = useState<BoardDrag | undefined>(undefined);
  // On laptops, open the details panel alongside the card.
  const [open, setOpen] = useState(details || window.matchMedia('(min-width: 1000px)').matches);
  const [note, setNote] = useState('');
  const [request, setRequest] = useState<{ dir: BoardDir; id: number } | undefined>(undefined);
  const top = cards[0];
  return (
    <BoardShell
      contained
      land={land}
      {...(section ? { section } : {})}
      {...(slip ? { slip } : {})}
      panelOpen={open}
      rail={<TabBar contained current="taste" onSelect={noop} tabs={[{ id: 'feed', label: 'Feed', glyph: 'feed' }, { id: 'taste', label: 'Taste', glyph: 'taste' }]} />}
      bar={
        <NavBar
          variant="board"
          title={title}
          count={`${at} / ${total}`}
          back={{ label: 'Taste', onClick: noop }}
          actions={
            <>
              <IconButton variant="bar" glyph="mic" label="Talk" onClick={noop} />
              <NavBarTextButton label="Results" onClick={noop} />
            </>
          }
        />
      }
      progress={<ProgressBar variant="board" done={at} total={total} label={`${at} of ${total}`} />}
      stage={<BoardCard cards={cards} answers={answers} onAnswer={noop} onOpenDetails={() => setOpen(true)} onOpenPicture={noop} onDragChange={setDrag} request={request} pose={pose} />}
      controls={<BoardControls answers={answers} onAnswer={(d) => setRequest({ dir: d, id: Date.now() })} onRewind={noop} onSkip={noop} last={last} drag={drag} />}
      details={top ? <BoardDetails open={open} onOpenChange={setOpen} card={top} answers={answers} onAnswer={noop} comment={{ value: note, onChange: setNote, onSend: noop }} onOpenPicture={noop} /> : null}
    />
  );
}
