import { useState, type ReactElement } from 'react';
import { BoardGroups, BoardList, type BoardGroup, type BoardListRow } from '../../src/blocks/board-list';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// The reference capture's Taste list (taste.png): its first four boards.
export const tasteBoards: BoardListRow[] = [
  { id: 'tidepool-icons', title: 'App icon directions', facts: '50 cards · 28 to go · last vote 5:10 PM', progress: { done: 22, total: 50, label: '22 of 50 voted' }, hue: 'blue' },
  { id: 'orchard-photos', title: 'Recipe photo styles', facts: '300 cards · 190 to go · last vote 4:08 PM', progress: { done: 110, total: 300, label: '110 of 300 voted' }, hue: 'orange' },
  { id: 'fieldnotes-diagrams', title: 'Diagram styles', facts: '24 cards · Not started', progress: { done: 0, total: 24, label: '0 of 24 voted' }, hue: 'pink' },
  { id: 'kiln-homepage', title: 'Studio homepage', change: '4 new cards', facts: '24 cards · 14 to go · last vote yesterday', progress: { done: 10, total: 24, label: '10 of 24 voted' }, hue: 'purple' },
];

// Expand a project row to see its boards.
const projectGroups: BoardGroup[] = [
  { id: 'roadmap', title: 'roadmap-taste', facts: '3 boards · 40 to go', hue: 'indigo', boards: [
    { id: 'rm-bets', title: 'Roadmap: Q1 bets', facts: '24 cards · 14 to go · last vote 5:10 PM', progress: { done: 10, total: 24, label: '10 of 24 voted' }, hue: 'indigo' },
    { id: 'rm-cut', title: 'Roadmap: what to cut', facts: '16 cards · Not started', progress: { done: 0, total: 16, label: '0 of 16 voted' }, hue: 'indigo' },
    { id: 'rm-order', title: 'Roadmap: what ships first', facts: '12 cards · 10 to go · last vote yesterday', progress: { done: 2, total: 12, label: '2 of 12 voted' }, hue: 'indigo' },
  ] },
  { id: 'tidepool', title: 'tidepool', facts: '1 board · 28 to go', hue: 'blue', boards: [tasteBoards[0]!] },
  { id: 'orchard', title: 'orchard', facts: '1 board · 190 to go', hue: 'orange', boards: [tasteBoards[1]!] },
];
// Expand a group to see the related rounds and parts of one project.
const partsRow: BoardListRow = {
  id: 'kiln-homepage', title: 'Studio homepage', change: '4 new cards', facts: '3 parts · 14 to go · last vote yesterday', progress: { done: 30, total: 64, label: '30 of 64 voted' }, hue: 'purple',
  parts: [
    { id: 'kiln-homepage', title: 'Part 1', facts: 'Round 2 done · 16 more · last vote Dec 2', progress: { done: 24, total: 24, label: '24 of 24 voted' }, hue: 'purple' },
    { id: 'kiln-homepage-r2', title: 'Part 2', change: '4 new cards', facts: '24 cards · 14 to go · last vote yesterday', progress: { done: 10, total: 24, label: '10 of 24 voted' }, hue: 'purple' },
    { id: 'kiln-homepage-type', title: 'Type and spacing', facts: '16 cards · Not started', progress: { done: 0, total: 16, label: '0 of 16 voted' }, hue: 'purple' },
  ],
};
const withParts = [tasteBoards[0]!, partsRow, tasteBoards[2]!];

function Groups({ start = [] }: { start?: string[] }): ReactElement {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(start));
  return <BoardGroups label="Projects" groups={projectGroups} open={open} onOpen={noop} onToggle={(id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} />;
}

// Group by status, with counts above To vote and In progress and an expandable Done row.
const doneGroup: BoardGroup[] = [
  { id: 'st:done', title: 'Done (7)', facts: 'Finished boards', hue: 'teal', boards: [{ id: 'dn-1', title: 'Nav bar directions', facts: '18 cards · Done · last vote Dec 3', progress: { done: 18, total: 18, label: '18 of 18 voted' }, hue: 'teal' }] },
];
function Status({ doneOpen = false }: { doneOpen?: boolean }): ReactElement {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(doneOpen ? ['st:done'] : []));
  return (
    <>
      <BoardList label="To vote (1)" boards={[tasteBoards[2]!]} onOpen={noop} />
      <BoardList label="In progress (3)" boards={[tasteBoards[0]!, tasteBoards[1]!, tasteBoards[3]!]} onOpen={noop} />
      <BoardGroups groups={doneGroup} open={open} onOpen={noop} onToggle={(id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} />
    </>
  );
}

const entry: CatalogEntry = {
  item: 'board-list',
  summary: 'The Taste tab\'s boards in one grouped box: the board\'s tile in its project color, the title on up to two lines, one line of facts with what changed first in tint, a bar for the open round, a chevron. A tap opens the board.',
  props: [
    { name: 'boards', type: 'BoardListRow[]', description: 'Each row has an ID, title, facts, changes, progress and hue. Expand a group to see its component boards. The group shows combined facts and progress.' },
    { name: 'onOpen', type: '(id: string) => void', description: 'A row was tapped.' },
    { name: 'from', type: 'Record<string, number>', description: 'Previous progress values. Each bar animates from its saved value when you return to the list.' },
    { name: 'label', type: 'string', description: 'A heading over the box: "Boards" under the voting days.' },
    { name: 'opened', type: 'string[]', description: 'The rows with parts shown open at first.' },
    { name: 'groups', type: 'BoardGroup[]', description: 'BoardGroups: group rows (a project), each { id, title, facts, hue, boards }, opening in place to its boards.' },
    { name: 'open', type: 'ReadonlySet<string>', description: 'BoardGroups: the groups shown open; aria-expanded says so on each group row.' },
    { name: 'onToggle', type: '(id: string) => void', description: 'BoardGroups: a group row was tapped.' },
  ],
  usage: '<BoardList boards={rows} onOpen={(id) => go(`/taste/${id}`)} />',
  states: [
    { id: 'list', title: 'Four boards, one updated', frame: 'column', render: () => <BoardList boards={tasteBoards} onOpen={noop} /> },
    { id: 'long', title: 'A long title and long facts', frame: 'column', render: () => (
      <BoardList
        onOpen={noop}
        boards={[{ id: 'long', title: 'Onboarding copy for the studio booking flow, every screen from sign-up to the first class reminder', change: '12 cards changed', facts: 'Round 2 of 3 · 140 to go · last vote Thursday', progress: { done: 60, total: 200, label: '60 of 200 voted' }, hue: 'teal' }, tasteBoards[2]!]}
      />
    ) },
    { id: 'focus', title: 'Keyboard focus on a row', frame: 'column', render: () => <BoardList boards={tasteBoards} onOpen={noop} />, force: { selector: '[data-slot="board-list"] button', pseudo: ['focus-visible'] } },
    { id: 'glide', title: 'Back from a board: its bar glides from where it was', frame: 'column', render: () => <BoardList boards={tasteBoards} onOpen={noop} from={{ 'tidepool-icons': 0.2 }} /> },
    { id: 'label', title: 'Under the voting days: the Boards heading', frame: 'column', render: () => <BoardList boards={tasteBoards.slice(0, 2)} onOpen={noop} label="Boards" /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <BoardList boards={tasteBoards} onOpen={noop} />, reducedMotion: true },
    { id: 'pressed', title: 'A row pressed', frame: 'column', render: () => <BoardList boards={tasteBoards} onOpen={noop} />, force: { selector: '[data-slot="board-list"] button', pseudo: ['active'] } },
    { id: 'parts', title: 'Rounds and parts: one row for the group', frame: 'column', render: () => <BoardList boards={withParts} onOpen={noop} /> },
    { id: 'parts-open', title: 'The group opened: its boards under it', frame: 'column', render: () => <BoardList boards={withParts} onOpen={noop} opened={['kiln-homepage']} /> },
    { id: 'groups', title: 'Grouped by project: one row per project', frame: 'column', render: () => <Groups /> },
    { id: 'group-open', title: 'A project opened: its boards under it', frame: 'column', render: () => <Groups start={['roadmap']} /> },
    { id: 'status', title: 'Grouped by status: counts in the headings, Done collapsed to one row', frame: 'column', render: () => <Status /> },
    { id: 'status-done-open', title: 'Done opened in place', frame: 'column', render: () => <Status doneOpen /> },
    { id: 'group-focus', title: 'Keyboard focus on a project row', frame: 'column', render: () => <Groups />, force: { selector: '[data-slot="board-list"] button', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/taste.png', 'phone-956-light/taste-list.png', 'laptop-797-light/taste.png'],
};
export default entry;
