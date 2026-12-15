// Edit tags and project from the board's info sheet. Clearing the project restores the original project
// or repository. Archiving removes a board from Taste lists and counts. Find it in search and restore
// it from this sheet.

import { useEffect, useState, type ReactElement } from 'react';
import { BoardMarks as BoardMarksSheet } from '@humanctl/ui/blocks/board-marks';

import { track } from '../lib/analytics';
import { api, type BoardView } from '../lib/api';
import { showToast } from '../lib/toast';
import { reread } from './hidden';

export interface BoardMarks { tags: string[]; projectSet: string | null; archived: boolean }

/** Board metadata is optional in responses from older servers. */
export const marksOf = (b: Pick<BoardView, 'tags' | 'projectSet' | 'archived'>): BoardMarks => ({ tags: b.tags ?? [], projectSet: b.projectSet ?? null, archived: Boolean(b.archived) });

/** "hero icons, #Brand" as the list of words the server folds into tags. */
const words = (s: string): string[] => s.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);

export interface BoardInfoProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string;
  marks: BoardMarks;
  /** The project shown with none set: origin.project, else the repo. */
  fallback: string | null;
  hidden: boolean;
  onSaved: (marks: BoardMarks) => void;
  /** After Archive: the board is off the lists, so its own screen goes back to Taste. */
  onArchived: () => void;
}

export function BoardInfoSheet({ open, onOpenChange, boardId, marks, fallback, hidden, onSaved, onArchived }: BoardInfoProps): ReactElement | null {
  const [tags, setTags] = useState('');
  const [project, setProject] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTags(marks.tags.map((t) => `#${t}`).join(' '));
    setProject(marks.projectSet ?? '');
  }, [open, marks.tags, marks.projectSet]);
  const send = async (req: { tags?: string[]; project?: string | null; archived?: boolean }): Promise<boolean> => {
    setBusy(true);
    const r = await api.boardMeta(boardId, req, hidden);
    setBusy(false);
    if (!r.ok) { showToast(`Not saved: ${r.error}`, 3000); return false; }
    onSaved({ tags: r.data.tags, projectSet: r.data.projectSet, archived: r.data.archived });
    void reread();
    return true;
  };
  const save = async (): Promise<void> => {
    if (await send({ tags: words(tags), project: project.trim() || null })) { track('board_marks_set', { what: 'details' }); onOpenChange(false); }
  };
  const archive = async (on: boolean): Promise<void> => {
    if (!(await send({ archived: on }))) return;
    track('board_marks_set', { what: on ? 'archive' : 'restore' });
    showToast(on ? 'Archived. Search finds it.' : 'Restored', 3000);
    onOpenChange(false);
    if (on) onArchived();
  };
  return (
    <BoardMarksSheet
      open={open}
      onOpenChange={onOpenChange}
      tags={tags}
      onTagsChange={setTags}
      project={project}
      onProjectChange={setProject}
      projectHint={fallback}
      archived={marks.archived}
      busy={busy}
      onSave={() => void save()}
      onArchive={() => void archive(!marks.archived)}
    />
  );
}
