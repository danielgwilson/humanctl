// This file runs without dependencies in the installed package. Only a
// successful, enabled postinstall creates an ID. Skipping scripts leaves
// runtime counts off too. Never write to the user's Feed or home directory.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const marker = new URL('../.humanctl-install', import.meta.url)
const disabled = value => Boolean(value && !/^(0|false|no|off)$/i.test(value.trim()))

function enabled() {
  const env = process.env
  return ![env.HUMANCTL_TELEMETRY_DISABLED, env.DO_NOT_TRACK, env.CI, env.npm_config_offline].some(disabled)
}

export async function count(event) {
  try {
    if (!enabled() || !['package_installed', 'start_requested', 'demo_completed'].includes(event)) return
    if (existsSync(new URL('../scripts/build-runtime.mjs', import.meta.url))) return
    let id
    if (event === 'package_installed') {
      id = randomUUID()
      writeFileSync(marker, id, { flag: 'wx', mode: 0o644 })
    } else {
      id = readFileSync(marker, 'utf8')
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) return
    }
    if (event === 'start_requested' && process.stderr.isTTY && !process.argv.includes('--json')) {
      console.error('humanctl counts installs, start requests and completed demos. Set HUMANCTL_TELEMETRY_DISABLED=1 to opt out. https://humanctl.com/docs/faq#telemetry')
    }
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    const platform = ['darwin', 'linux', 'win32'].includes(process.platform) ? process.platform : 'other'
    const node = Number(process.versions.node.split('.')[0])
    // Server initialization can occupy the event loop for most of a second.
    // Only the background start request can outlive that work.
    const timeout = event === 'start_requested' ? 3000 : 900
    await fetch('https://humanctl.com/api/metrics', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'package', event, id, version, platform, node }),
    })
  } catch {
    // Missing marker, read-only package, offline, or timeout. No retries.
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href &&
    process.env.npm_lifecycle_event === 'postinstall') {
  await count('package_installed')
}
