import { useState, type ReactElement } from 'react';
import { springs, tweens } from '../../src/motion';
import { motionTokens } from '../../src/tokens/values';
import type { CatalogEntry } from '../types';

function Presets(): ReactElement {
  const [on, setOn] = useState(false);
  return (
    <div className="cat-motion">
      <button type="button" className="cat-motion-go min-h-tap-target" onClick={() => setOn(!on)}>{on ? 'Back' : 'Play'}</button>
      <div className="cat-motion-row">
        <span>{'transition-push (420 ms, standard)'}</span>
        <i className="cat-motion-dot transition-push-open" style={{ transform: on ? 'translateX(160px)' : 'none' }} />
      </div>
      <div className="cat-motion-row">
        <span>{'transition-press (200 ms, ease out)'}</span>
        <i className="cat-motion-dot transition-press" style={{ transform: on ? 'scale(.97)' : 'none', opacity: on ? 0.72 : 1 }} />
      </div>
      <dl className="cat-motion-list">
        {Object.entries(springs).map(([k, s]) => (
          <div key={k}><dt>{`springs.${k}`}</dt><dd>{`stiffness ${s.stiffness.toFixed(1)}, damping ${s.damping.toFixed(1)}`}</dd></div>
        ))}
        {Object.entries(tweens).map(([k, t]) => (
          <div key={k}><dt>{`tweens.${k}`}</dt><dd>{`${Math.round(t.duration * 1000)} ms, cubic-bezier(${t.ease.join(', ')})`}</dd></div>
        ))}
        {Object.entries(motionTokens.duration).map(([k, v]) => (
          <div key={k}><dt>{`--motion-duration-${k}`}</dt><dd>{`${v} ms`}</dd></div>
        ))}
      </dl>
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'motion',
  summary: 'CSS transitions, keyframes and spring presets for board animations. Only this folder imports the motion package.',
  props: [
    { name: 'springs', type: '{ board, pop, cardReturn }', description: 'Spring presets for the motion package; values from the board engine.' },
    { name: 'tweens', type: '{ push, lift, toLine }', description: 'Timed presets on token durations and curves.' },
    { name: 'flyOut', type: '(speedPxPerMs: number) => TweenPreset', description: 'A committed card leaving: 220 to 420 ms by fling speed.' },
  ],
  usage: "import { animate, springs } from '../motion';\nanimate(x, 0, springs.cardReturn);\n// CSS: className=\"transition-press active:scale-(--number-press-scale)\"",
  states: [
    { id: 'presets', title: 'Presets', frame: 'inline', render: () => <Presets /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => <Presets />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
