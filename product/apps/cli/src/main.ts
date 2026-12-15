#!/usr/bin/env node
// Entry point for the Feed CLI.

import { run } from './run.ts';
import { colourOn } from './style.ts';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const code = await run(process.argv.slice(2), {
  env: process.env,
  cwd: process.cwd(),
  out: (l) => { process.stdout.write(`${l}\n`); },
  err: (l) => { process.stderr.write(`${l}\n`); },
  readStdin,
  tty: process.stdout.isTTY === true,
  colour: { out: colourOn(process.stdout, process.env), err: colourOn(process.stderr, process.env) },
  ...(process.stderr.isTTY ? { live: { write: (s: string) => process.stderr.write(s) } } : {}),
});
process.exitCode = code;
