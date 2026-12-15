#!/usr/bin/env node
// The CLI's command on PATH (package.json's bin, so npm link points here). It checks the Node first, in plain JavaScript,
// and says which one the CLI needs instead of crashing on an older Node (exit 2). On Node 24 it keeps the TypeScript
// loader's experimental warning off the screen, as the runbook's wrapper does with --disable-warning, and runs
// src/main.ts.

import process from 'node:process';

import { nodeTooOld } from './node-check.mjs';

const refused = nodeTooOld(process.versions.node);
if (refused) {
  process.stderr.write(`${refused}\n`);
  process.exit(2);
}
const emit = process.emitWarning.bind(process);
process.emitWarning = (warning, ...rest) => {
  const kind = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
  if (kind === 'ExperimentalWarning' || (warning instanceof Error && warning.name === 'ExperimentalWarning')) return;
  emit(warning, ...rest);
};
await import('../src/main.ts');
