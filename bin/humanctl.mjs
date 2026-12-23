#!/usr/bin/env node
// The Feed is always the default. File workspaces stay on disk until a
// caller explicitly addresses them, regardless of the working directory.
const [cmd, sub] = process.argv.slice(2)
if (!cmd || ['--help', '-h'].includes(cmd)) {
  console.log(`humanctl

  humanctl start [--name NAME]  Start a private feed on this computer
  humanctl update --check       Check npm for a newer version and see upgrade steps
  humanctl open                 Print a fresh browser link
  humanctl open --phone         Pair through the HTTPS address given to start --site
  humanctl unpair               Revoke the phone and pending pairing link
  humanctl demo agenda          Ask for a decision, write and post a meeting plan
  humanctl demo slugs           Build and test a URL formatter
  humanctl demo board           Compare ideas side by side or swipe on a phone

  humanctl ask create --help    Ask a question with choices
  humanctl post --help          Share work for review
  humanctl feed list            See what arrived
  humanctl posts get KEY        Read a post and its replies using a key from feed list
  humanctl skill install        Teach an agent how to use humanctl
  humanctl help                 All feed, board and agent commands
  humanctl-server --help        Self-hosting, tokens and backups
  humanctl files --help         File workspaces from 0.20

Install, start and demo counts go to PostHog via humanctl.com.
Set HUMANCTL_TELEMETRY_DISABLED=1 to disable. See https://humanctl.com/docs/faq#telemetry

Upgrading from 0.20? Prefix previous commands with "humanctl files",
for example "humanctl files ask list". Existing files stay on disk.`)
} else if (cmd === 'files') {
  process.argv.splice(2, 1)
  await import('./files.js')
} else if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error('The feed needs Node 24 or newer. File workspaces still work with Node 22 via humanctl files.')
  process.exitCode = 2
} else if (cmd === 'update') {
  const { check } = await import('../../bin/update.mjs')
  await check(process.argv.slice(3))
} else if (cmd === 'start' || cmd === 'open' || cmd === 'unpair') {
  await import('./humanctl-server.mjs')
} else if (cmd === 'demo') {
  const { completed } = await import('../../examples/demo.mjs')
  if (completed) {
    const { count } = await import('../../bin/telemetry.mjs')
    await count('demo_completed')
  }
} else if (['note', 'btw', 'span', 'pulse', 'app', 'watch'].includes(cmd) || (cmd === 'ask' && sub === 'answer')) {
  console.error(`For a 0.20 workspace use "humanctl files ${cmd} …". In the Feed use "humanctl post" to share work and answer in the browser.`)
  process.exitCode = 2
} else {
  if (cmd === 'status') process.argv.splice(2, 1, 'feed', 'status')
  await import('../runtime/bin/cli.mjs')
}
