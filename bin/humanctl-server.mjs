#!/usr/bin/env node
if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error('humanctl-server needs Node 24 or newer.')
  process.exitCode = 2
} else if (['start', 'open', 'unpair'].includes(process.argv[2]) && process.argv.slice(3).some(arg => ['-h', '--help'].includes(arg))) {
  console.log(`humanctl start [--name NAME] [--machine SLUG] [--port NUMBER] [--site HTTPS_ORIGIN] [--json]

  Start a private Feed on 127.0.0.1. Choose a name and a lowercase machine
  ID on the first run. The default port is 4747. Use --port 0 to find a free
  port. Restart with humanctl start to use the same settings and work.
  Interactive starts check npm for updates at most daily. Set
  NO_UPDATE_NOTIFIER=1 to skip that check. Run humanctl update to check now.

  For a phone, use ngrok or your own HTTPS proxy. Pass your dedicated
  origin with --site on every start. The proxy can see the contents of
  requests. Follow https://humanctl.com/docs/self-hosting.

humanctl open [--phone] [--json]

  Print a private one-use link for this computer, or a phone link and QR
  code with --phone. Each link expires in ten minutes. Keep links private.

humanctl unpair

  Remove the paired browser and any pending phone link. A paired phone
  stays signed in for up to 30 days. Starting with a different --site
  retires the old pairing.`)
} else if (!process.argv[2] || ['-h', '--help', 'help'].includes(process.argv[2])) {
  console.log(`humanctl-server

  start [--name NAME] [--machine SLUG] [--port NUMBER] [--site HTTPS_ORIGIN] [--json]
  open [--phone] [--json]
  unpair
  init --owner-email EMAIL --owner-name NAME [--owner-voter SLUG] [--data DIR]
  serve [--data DIR] [--port NUMBER] [--host ADDRESS] [--trust-network]
        [--allow-host HOST] [--canonical-host HOST] [--ingest-port NUMBER] [--ingest-bind ADDRESS]
  token issue --host NAME [--scopes LIST] [--label TEXT] [--data DIR]
  token list | scopes PREFIX --scopes LIST | revoke PREFIX [--data DIR]
  backup [--out DIR] [--data DIR]
  restore --from SNAPSHOT --data EMPTY_DIR
  lock status | list | off | remove N [--data DIR]

For a browser on this computer use "humanctl start". Self-hosted browser access
requires an authenticating proxy and HUMANCTL_PROXY_SECRET. Agent access uses tokens.`)
} else {
  // Suppress only Node 24's recurring SQLite notice. Keep all other warnings.
  const emit = process.emitWarning.bind(process)
  process.emitWarning = (warning, ...rest) => {
    if (String(warning).includes('SQLite is an experimental feature') && (rest[0] === 'ExperimentalWarning' || rest[0]?.type === 'ExperimentalWarning')) return
    emit(warning, ...rest)
  }
  if (process.argv[2] === 'start') {
    const { count } = await import('../../bin/telemetry.mjs')
    void count('start_requested')
  }
  await import('../runtime/bin/server.mjs')
  if (process.argv[2] === 'start' && process.stdout.isTTY && process.stderr.isTTY && !process.argv.includes('--json')) {
    // A slow registry or unavailable cache must never delay starting the Feed.
    void import('../../bin/update.mjs').then(({ notify }) => notify()).catch(() => {})
  }
}
