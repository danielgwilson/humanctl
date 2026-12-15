import { BoardMarks } from '../../src/blocks/board-marks';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const base = { open: true, onOpenChange: noop, onTagsChange: noop, onProjectChange: noop, onSave: noop, onArchive: noop } as const;

const entry: CatalogEntry = {
  item: 'board-marks',
  summary: "A board's tags, project and archive mark in a sheet from the board's bar: two fields, Save, and Archive or Restore. Taste rows show none of it.",
  props: [
    { name: 'open', type: 'boolean', description: 'Shown.' },
    { name: 'onOpenChange', type: '(open) => void', description: 'Closed by swipe, Escape or the button.' },
    { name: 'tags', type: 'string', description: 'The tags field as written: "#hero #icons".' },
    { name: 'onTagsChange', type: '(tags) => void', description: 'Every change.' },
    { name: 'project', type: 'string', description: 'The selected project. An empty value restores the original repository.' },
    { name: 'onProjectChange', type: '(project) => void', description: 'Every change.' },
    { name: 'projectHint', type: 'string | null', description: 'Shown in the empty project field: where the board came from.' },
    { name: 'archived', type: 'boolean', description: 'True on an archived board: the second button reads Restore board.' },
    { name: 'busy', type: 'boolean', description: 'A save is in flight: the fields stop taking text.' },
    { name: 'onSave', type: '() => void', description: 'Save, or Cmd+Enter in a field.' },
    { name: 'onArchive', type: '() => void', description: 'Archive board, or Restore board when archived.' },
  ],
  usage: '<BoardMarks open={open} onOpenChange={setOpen} tags={tags} onTagsChange={setTags} project={project} onProjectChange={setProject} projectHint={repo} archived={false} onSave={save} onArchive={archive} />',
  states: [
    { id: 'filled', title: 'Tags and a project set', frame: 'screen', render: () => <BoardMarks {...base} tags="#hero #icons" project="Brand book" projectHint="org/repo" archived={false} /> },
    { id: 'empty', title: 'Nothing set: the repo shows in the project field', frame: 'screen', render: () => <BoardMarks {...base} tags="" project="" projectHint="org/repo" archived={false} /> },
    { id: 'archived', title: 'An archived board: Restore', frame: 'screen', render: () => <BoardMarks {...base} tags="#hero" project="" projectHint={null} archived /> },
    { id: 'focus', title: 'Keyboard focus on Save', frame: 'screen', render: () => <BoardMarks {...base} tags="#hero #icons" project="Brand book" projectHint="org/repo" archived={false} />, force: { selector: '[data-slot="board-marks"] button:not([aria-label]):first-of-type', pseudo: ['focus-visible'] } },
    { id: 'panel', title: 'In the panel beside the card', frame: 'screen', devices: ['laptop'], render: () => <BoardMarks {...base} tags="#hero #icons" project="Brand book" projectHint="org/repo" archived={false} /> },
  ],
  reference: ['phone-956-light/deck-details.png', 'laptop-797-light/deck-four.png'],
};
export default entry;
