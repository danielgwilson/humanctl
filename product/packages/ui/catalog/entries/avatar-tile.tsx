import { AvatarTile, TILE_HUES } from '../../src/ios/avatar-tile';
import type { AgentMark } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';

const MARKS: AgentMark[] = ['claude', 'codex', 'cursor', 'openclaw', 'github', 'spark', 'board'];

const entry: CatalogEntry = {
  item: 'avatar-tile',
  summary: 'The agent\'s tile: a squircle in the agent\'s color with its harness\'s mark in white.',
  props: [
    { name: 'mark', type: '"claude" | "codex" | "cursor" | "openclaw" | "github" | "spark" | "board" | "profile"', description: 'The harness\'s mark, or a Taste row\'s (profile: the taste-row item shows it).' },
    { name: 'hue', type: 'Hue', description: 'The tile\'s color, one of the project hues; hueOf(name) picks one from a name.' },
  ],
  usage: '<AvatarTile mark="claude" hue={hueOf(agentKey)} />',
  states: [
    { id: 'marks', title: 'Every mark', frame: 'inline', render: () => <div className="flex gap-12">{MARKS.map((m, i) => <AvatarTile key={m} mark={m} hue={TILE_HUES[i % TILE_HUES.length] ?? 'gray'} />)}</div> },
    { id: 'hues', title: 'Every hue', frame: 'inline', render: () => <div className="flex gap-12">{[...TILE_HUES, 'gray' as const].map((h) => <AvatarTile key={h} mark="claude" hue={h} />)}</div> },
  ],
  reference: ['phone-956-light/feed-top.png'],
};
export default entry;
