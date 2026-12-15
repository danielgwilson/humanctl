// Colour for the human lines report() prints, through chalk. The level is set here, not left to chalk's own guess:
// colour is on only when stdout is a terminal, NO_COLOR is unset or empty, and TERM is not dumb. Otherwise the level
// is 0, even if FORCE_COLOR is set, so a pipe never gets an escape code. JSON lines never pass through this file.

import { Chalk, type ChalkInstance } from 'chalk';

import type { Io } from './io.ts';

/** Whether a stream gets colour: a terminal, NO_COLOR unset or empty (no-color.org), and TERM not dumb. */
export function colourOn(stream: { isTTY?: boolean }, env: NodeJS.ProcessEnv): boolean {
  return Boolean(stream.isTTY) && !env.NO_COLOR && env.TERM !== 'dumb';
}

const off = new Chalk({ level: 0 });
const on = new Chalk({ level: 1 });
const painter = (io: Io, stream: 'out' | 'err'): ChalkInstance => (io.colour?.[stream] ? on : off);

/** One line of a plain report: the label before its first colon in bold, a trailing "(...)" dim. */
export function paintLine(io: Io, line: string): string {
  const c = painter(io, 'out');
  if (c.level === 0) return line;
  return line
    .replace(/^([A-Za-z][\w .-]*):/, (_m, label: string) => `${c.bold(label)}:`)
    .replace(/ (\([^()]*\))$/, (_m, tail: string) => ` ${c.dim(tail)}`);
}
