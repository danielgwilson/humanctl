// Open this sheet from the board header to edit tags and project, save changes, or archive and restore the board.
// These controls appear only in the sheet.
import type { ReactElement } from 'react';
import { Sheet } from '../ios/sheet';
import { Button } from '../primitives/button';
import { TextField } from '../primitives/text-field';

export interface BoardMarksProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tags field as written: "#hero #icons". */
  tags: string;
  onTagsChange: (tags: string) => void;
  /** The selected project. An empty string restores the source repository. */
  project: string;
  onProjectChange: (project: string) => void;
  /** Shown in the empty project field: where the board came from, when it has an origin. */
  projectHint: string | null;
  /** True on an archived board: the second button reads Restore. */
  archived: boolean;
  /** A save is in flight: the fields stop taking text. */
  busy?: boolean;
  onSave: () => void;
  onArchive: () => void;
}

const LABEL = 'type-subheadline-emphasized text-label-secondary';

export function BoardMarks({ open, onOpenChange, tags, onTagsChange, project, onProjectChange, projectHint, archived, busy = false, onSave, onArchive }: BoardMarksProps): ReactElement {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Board settings">
      <div data-slot="board-marks" className="flex flex-col gap-12 pt-8">
        <label className={LABEL} htmlFor="board-marks-tags">Tags</label>
        <TextField id="board-marks-tags" variant="note" value={tags} onChange={onTagsChange} placeholder="#hero #icons" label="Tags" disabled={busy} onSubmit={onSave} />
        <label className={LABEL} htmlFor="board-marks-project">Project</label>
        <TextField id="board-marks-project" variant="note" value={project} onChange={onProjectChange} placeholder={projectHint ? `${projectHint} (from where it was made)` : 'Project'} label="Project" disabled={busy} onSubmit={onSave} />
        <Button variant="fill" onClick={onSave}>Save</Button>
        <Button variant="gray" onClick={onArchive}>{archived ? 'Restore board' : 'Archive board'}</Button>
      </div>
    </Sheet>
  );
}
