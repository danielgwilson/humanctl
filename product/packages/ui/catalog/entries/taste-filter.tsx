import { TasteFilterSheet, type TasteFilterSection } from '../../src/blocks/taste-filter';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const sections = (on: string[] = []): TasteFilterSection[] => [
  { id: 'status', title: 'Status', values: [{ id: 'vote', label: 'To vote', count: 4 }, { id: 'progress', label: 'In progress', count: 6 }, { id: 'done', label: 'Done', count: 7 }] },
  { id: 'project', title: 'Project', values: [{ id: 'roadmap-taste', label: 'roadmap-taste', count: 9 }, { id: 'tidepool', label: 'tidepool', count: 5 }, { id: 'orchard', label: 'orchard', count: 3 }] },
  { id: 'machine', title: 'Machine', values: [{ id: 'studio', label: 'studio', count: 11 }, { id: 'mbp', label: 'MacBook Pro', count: 6 }] },
  { id: 'agent', title: 'Agent', values: [{ id: 'claude', label: 'claude', count: 12 }, { id: 'codex', label: 'codex', count: 5 }] },
].map((s) => ({ ...s, values: s.values.map((v) => ({ ...v, on: on.includes(`${s.id}:${v.id}`) })) }));

const entry: CatalogEntry = {
  item: 'taste-filter',
  summary: 'The Taste list\'s Filter sheet, opened from the Filter icon in the header, listing status, project, machine and agent with a count for each value. A tap on a value narrows the list, a tap on it again puts it down.',
  props: [
    { name: 'sections', type: 'TasteFilterSection[]', description: 'TasteFilterSheet: { id, title, values: { id, label, count, on }[] }.' },
    { name: 'onPick', type: '(section: string, value: string) => void', description: 'TasteFilterSheet: a value was tapped.' },
    { name: 'onClear', type: '() => void', description: 'TasteFilterSheet: Clear filters; the button shows only when this is given.' },
    { name: 'summary', type: 'string', description: 'TasteFilterSheet: "12 of 40 boards" under the title.' },
  ],
  usage: '<TasteFilterSheet open={open} onOpenChange={setOpen} sections={sections} onPick={pick} summary="12 of 40 boards" />',
  states: [
    { id: 'sheet', title: 'The Filter sheet, nothing on', frame: 'screen', render: () => <TasteFilterSheet open onOpenChange={noop} sections={sections()} onPick={noop} summary="40 boards" /> },
    { id: 'sheet-on', title: 'Project and agent on, with Clear filters', frame: 'screen', render: () => <TasteFilterSheet open onOpenChange={noop} sections={sections(['project:tidepool', 'agent:claude'])} onPick={noop} onClear={noop} summary="3 of 40 boards" /> },
    { id: 'sheet-focus', title: 'Keyboard focus on a value', frame: 'screen', render: () => <TasteFilterSheet open onOpenChange={noop} sections={sections()} onPick={noop} summary="40 boards" />, force: { selector: '[data-slot="sheet"] section:first-of-type button:first-of-type', pseudo: ['focus-visible'] } },
    { id: 'sheet-reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <TasteFilterSheet open onOpenChange={noop} sections={sections()} onPick={noop} summary="40 boards" />, reducedMotion: true },
    { id: 'sheet-panel', title: 'Panel beside the content', frame: 'screen', devices: ['laptop'], render: () => <TasteFilterSheet open onOpenChange={noop} sections={sections(['status:progress'])} onPick={noop} onClear={noop} summary="6 of 40 boards" /> },
  ],
  reference: ['phone-956-light/taste.png'],
};
export default entry;
