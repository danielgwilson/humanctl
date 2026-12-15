// A spinner on stderr for the commands that can run for seconds or minutes (post --attach fetches and uploads, wait),
// drawn by ora. It is off unless stderr is a terminal (io.live is set only then, main.ts) and CI is unset or empty.
// It never writes to stdout, and it clears its line on stop.

import readline from 'node:readline';
import { Writable } from 'node:stream';

import ora from 'ora';

import type { Io } from './io.ts';

export interface Progress {
  /** Changes the words after the spinner frame. */
  say: (text: string) => void;
  /** Erases the line now (before other output); the next say or start draws it again. */
  clear: () => void;
  /** Erases the line and stops. Safe to call twice. */
  stop: () => void;
}

const NONE: Progress = { say: () => undefined, clear: () => undefined, stop: () => undefined };

/** Starts a spinner, or returns one that does nothing when stderr is not a terminal or CI is set. */
export function startProgress(io: Io, text: string): Progress {
  const live = io.live;
  if (!live || io.env.CI) return NONE;
  const began = Date.now();
  let words = text;
  // A real Writable, so readline's cursor and line-clearing codes (which ora uses to redraw and erase) reach the terminal.
  const sink = new Writable({ write: (chunk: Buffer, _enc, done) => { live.write(chunk.toString('utf8')); done(); } });
  const stream = Object.assign(sink, {
    isTTY: true,
    columns: 80,
    cursorTo: (x: number, y?: number) => readline.cursorTo(sink, x, y),
    clearLine: (dir: -1 | 0 | 1) => readline.clearLine(sink, dir),
    moveCursor: (dx: number, dy: number) => readline.moveCursor(sink, dx, dy),
  }) as unknown as NodeJS.WriteStream;
  const spinner = ora({ text, stream, isEnabled: true, discardStdin: false, hideCursor: false, color: false });
  const tick = setInterval(() => { spinner.text = `${words} ${Math.floor((Date.now() - began) / 1000)}s`; }, 1000);
  tick.unref();
  spinner.start();
  return {
    say: (t) => { words = t; spinner.text = t; },
    clear: () => { spinner.clear(); },
    stop: () => { clearInterval(tick); spinner.stop(); },
  };
}
