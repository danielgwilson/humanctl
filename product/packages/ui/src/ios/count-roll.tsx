// Roll only the changed digit of the board count over 240 ms, then restore plain text with one timeout.
// Skip the roll within 600 ms of a key press, with Reduce Motion, or if the surrounding text changed.
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { cn } from '../lib/cn';

let keyAt = 0;
if (typeof window !== 'undefined') window.addEventListener('keydown', () => { keyAt = Date.now(); }, true);

interface Roll { id: number; prefix: string; suffix: string; digits: Array<{ ch: string; old?: string }>; up: boolean }

export interface CountRollProps {
  text: string;
  /** Off for a count that is not the board's (one more pass's "pass 2 / 9"). */
  roll?: boolean;
}

export function CountRoll({ text, roll = true }: CountRollProps): ReactElement {
  const prev = useRef<string | null>(null);
  const [r, setR] = useState<Roll | null>(null);
  useLayoutEffect(() => {
    const was = prev.current;
    prev.current = text;
    const a = was === null ? null : /^(\D*)(\d+)(.*)$/.exec(was);
    const b = /^(\D*)(\d+)(.*)$/.exec(text);
    if (!roll || !a || !b || a[2] === b[2] || a[1] !== b[1] || a[3] !== b[3] || Date.now() - keyAt < 600) { setR(null); return undefined; }
    let pad = a[2]!;
    while (pad.length < b[2]!.length) pad = ` ${pad}`;
    setR({ id: Date.now(), prefix: b[1]!, suffix: b[3]!, up: Number(b[2]) > Number(a[2]), digits: [...b[2]!].map((ch, i) => (pad[i] === ch ? { ch } : { ch, old: (pad[i] ?? '').trim() })) });
    const t = setTimeout(() => setR(null), 280);
    return () => clearTimeout(t);
  }, [text, roll]);
  if (!r) return <>{text}</>;
  return (
    <>
      {r.prefix}
      {r.digits.map((d, i) => (d.old === undefined ? d.ch : (
        <span key={`${r.id}-${i}`} data-slot="count-roll" className={cn('count-roll', r.up ? 'is-up' : 'is-down')} data-old={d.old}>
          <span>{d.ch}</span>
        </span>
      )))}
      {r.suffix}
    </>
  );
}
