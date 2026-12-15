import { useEffect, useState, type ReactElement } from 'react';
import { CountRoll } from '../../src/ios/count-roll';
import type { CatalogEntry } from '../types';

/** The count after an answer: 31 / 155 becomes 32 / 155 once it is drawn, so the digit rolls. */
function Tick({ from, to }: { from: string; to: string }): ReactElement {
  const [text, setText] = useState(from);
  useEffect(() => {
    const f = requestAnimationFrame(() => setText(to));
    return () => cancelAnimationFrame(f);
  }, [to]);
  return <span className="type-body text-label-secondary tabular-nums"><CountRoll text={text} /></span>;
}

const entry: CatalogEntry = {
  item: 'count-roll',
  summary: 'The board count\'s changed digit rolls: the new one in from the side it moved to, the old one out the other way, 240 ms. Not after a key, not under Reduce Motion, not in one more pass.',
  props: [
    { name: 'text', type: 'string', description: 'The count: "32 / 155".' },
    { name: 'roll', type: 'boolean', description: 'Off for a count that is not the board\'s (one more pass).' },
  ],
  usage: '<NavBar variant="board" title={title} count={`${done} / ${total}`} countRoll={!pass} />',
  states: [
    { id: 'up', title: 'One more answered: 31 to 32', frame: 'inline', render: () => <Tick from="31 / 155" to="32 / 155" /> },
    { id: 'carry', title: 'Two digits change: 39 to 40', frame: 'inline', render: () => <Tick from="39 / 155" to="40 / 155" /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => <Tick from="31 / 155" to="32 / 155" />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
