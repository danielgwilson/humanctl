import { SessionList, type SessionListMachine } from '../../src/blocks/session-list';
import type { CatalogEntry } from '../types';

// The laptop reported two minutes ago and has one session waiting for input.
// The cloud machine’s session list is five hours old.
export const sessionMachines: SessionListMachine[] = [
  {
    host: 'studio-mbp', name: 'Mac', kind: 'laptop', hue: 'indigo', when: 'digest 2m', stale: false, counts: '1 need · 2 working · 5 sessions',
    sessions: [
      { key: 'a1', state: 'need', title: 'Fix the deploy script so it waits for the health check', facts: 'needs input · ~/code/kiln · 4m · 41% · $1.52' },
      { key: 'a2', state: 'work', title: 'Port the recipe importer to the new parser', facts: 'running · ~/code/orchard · now · 63% · $4.10' },
      { key: 'a3', state: 'work', title: 'Write the release notes for 2.4', facts: 'running · ~/code/fieldnotes · 1m · 12% · $0.38' },
      { key: 'a4', state: 'done', title: 'Bump the icons to the new dial', facts: 'complete · ~/code/tidepool · 2h · 28% · $2.05' },
      { key: 'a5', state: 'idle', title: 'Look at why the nightly backup was slow', facts: 'idle · ~/code/kiln · 9h · 77% · $11' },
    ],
  },
  {
    host: 'cloud-7', name: 'cloud-7', kind: 'cloud', hue: 'teal', when: 'digest 5h ago, stale', stale: true, counts: '0 need · 0 working · 2 sessions',
    sessions: [
      { key: 'b1', state: 'block', title: 'Migrate the photo bucket', facts: 'blocked · ~/work/orchard-infra · 5h · 90% · $18' },
      { key: 'b2', state: 'idle', title: 'codex 3f9a21c0', facts: 'idle · ~/work/orchard-infra · 6h' },
    ],
  },
];

const entry: CatalogEntry = {
  item: 'session-list',
  summary: 'The sessions each machine last reported, one group per machine: its name in its color with the laptop or cloud glyph, when the list came (red and "stale" after three hours) and its counts, then a grouped box with a row per session: a dot in the state\'s color (needs input amber, running green, blocked red, complete blue, idle gray), the title on one line, and the state\'s words with repo, age, context fill and spend. Nothing in it is a control.',
  props: [
    { name: 'summary', type: 'string', description: '"8 working across 2 machines", over the groups.' },
    { name: 'machines', type: 'SessionListMachine[]', description: 'host, name, kind, hue, when, stale, counts and sessions {key, state, title, facts}, in the order drawn. The screen sorts and cuts.' },
  ],
  usage: '<SessionList summary="8 working across 2 machines" machines={machines} />',
  states: [
    { id: 'two-machines', title: 'A fresh laptop and a stale cloud box', frame: 'column', render: () => <SessionList summary="2 working across 2 machines" machines={sessionMachines} /> },
    { id: 'no-titles', title: 'A machine that sent no titles', frame: 'column', render: () => (
      <SessionList machines={[{ ...sessionMachines[1]!, stale: false, when: 'digest 1m', sessions: [{ key: 'c1', state: 'need', title: 'claude-code 9e6e2956', facts: 'needs input · ~/code/kiln · 1m · 40% · $3.20' }, { key: 'c2', state: 'work', title: 'codex 1b2c3d4e', facts: 'running · ~/code/kiln · now' }] }]} />
    ) },
    { id: 'long', title: 'A long title and a long machine name', frame: 'column', render: () => (
      <SessionList machines={[{ ...sessionMachines[0]!, name: 'Studio MacBook Pro 16', sessions: [{ key: 'd1', state: 'need', title: 'Onboarding copy for the studio booking flow, every screen from sign-up to the first class reminder', facts: 'needs input · ~/code/studio-booking-flow-redesign · 3m · 88% · $14' }] }]} />
    ) },
    { id: 'empty-machine', title: 'A machine whose list is empty', frame: 'column', render: () => <SessionList machines={[{ ...sessionMachines[0]!, counts: '0 need · 0 working · 0 sessions', sessions: [] }]} /> },
  ],
  reference: [],
};
export default entry;
