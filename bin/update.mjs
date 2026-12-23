// Use npm's dist-tag lookup without running a package manager or passing
// registry credentials, an installation ID, or the installed version.
import { access, lstat, lutimes, mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import semver from 'semver'
import pkg from '../package.json' with { type: 'json' }

const installed = pkg.version
const off = value => /^(0|false|no|off)$/i.test(value?.trim())
const set = value => value && !off(value)
const usage = 'humanctl update [--check] [--json]'

async function lookup() {
  const response = await fetch('https://registry.npmjs.org/-/package/humanctl/dist-tags', {
    redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(3000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Registry unavailable')
  }
  const data = Buffer.alloc(16 * 1024)
  let size = 0
  for await (const chunk of response.body) {
    if (size + chunk.length > data.length) throw new Error('Unexpected registry response')
    data.set(chunk, size)
    size += chunk.length
  }
  const { latest } = JSON.parse(data.toString('utf8', 0, size))
  if (typeof latest !== 'string' || semver.valid(latest) !== latest || semver.prerelease(latest)) {
    throw new Error('Invalid release version')
  }
  return { installed, latest, updateAvailable: semver.gt(latest, installed) }
}

export async function check(args) {
  let flags
  try {
    flags = parseArgs({ args, options: {
      check: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    } }).values
  } catch {
    console.error(usage)
    process.exitCode = 2
    return
  }
  if (flags.help) {
    console.log(`${usage}

  Check the installed package against npm's latest stable release.
  Both forms only check. They never install anything or restart the Feed.
  NO_UPDATE_NOTIFIER=1 turns off the automatic check on interactive start.`)
    return
  }

  const offline = set(process.env.npm_config_offline)
  try {
    if (offline) throw new Error('Offline')
    const result = await lookup()
    if (flags.json) return console.log(JSON.stringify(result))
    console.log(`Installed humanctl ${installed}. Latest stable release ${result.latest}.`)
    if (!result.updateAvailable) return console.log('No newer stable release.')
    console.log(`On the computer running the Feed, finish sending replies and recordings, then stop the server.
Use the same installation and account.

For a global installation, run
  npm install -g humanctl@${result.latest}
  humanctl start

For a folder installation, run in that folder
  npm install humanctl@${result.latest}
  npx --no-install humanctl start

For a managed server, ask the operator to upgrade and restart the service with its existing settings.
Reload open tabs on every device. See https://github.com/danielgwilson/humanctl/blob/main/docs/upgrading.md`)
  } catch {
    const error = offline ? 'npm is in offline mode.' : 'Could not check npm. Try again later.'
    if (flags.json) console.log(JSON.stringify({ installed, latest: null, updateAvailable: null, error }))
    else console.error(`Installed humanctl ${installed}. ${error}`)
    process.exitCode = 1
  }
}

// Like npm's update notifier, remember only the time of the last attempt.
// Record even a failed attempt so an offline user can start the Feed quietly.
async function due() {
  const dir = join(homedir(), '.cache', 'humanctl')
  const file = join(dir, 'last-update-check')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  try {
    await writeFile(file, '', { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    const previous = await lstat(file)
    const now = new Date()
    if (!previous.isFile() || now.getTime() - previous.mtimeMs < 86_400_000) return false
    await lutimes(file, now, now)
  }
  return true
}

export async function notify() {
  const env = process.env
  if ([env.NO_UPDATE_NOTIFIER, env.HUMANCTL_TELEMETRY_DISABLED, env.DO_NOT_TRACK, env.CI, env.npm_config_offline].some(set)
    || off(env.npm_config_update_notifier)) return
  // Installs with scripts skipped or telemetry disabled have no marker.
  await access(new URL('../.humanctl-install', import.meta.url))
  if (!await due()) return
  const { latest, updateAvailable } = await lookup()
  if (updateAvailable) console.error(`humanctl ${latest} is available (installed ${installed}). Run humanctl update --check for upgrade steps.`)
}
