// Shared test harness. Never use the command on the operator's PATH, or their
// home, agent, token, npm config, browser profile, Git configuration or port.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

export const checksum = file => createHash('sha256').update(readFileSync(file)).digest('hex')
export function folder(parent, name) {
  const dir = join(parent, name)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
export const scratch = label => mkdtempSync(join(tmpdir(), 'humanctl-' + label + '-'))
export const clean = dir => rmSync(dir, { recursive: true, force: true })
export function environment(home, bin) {
  return {
    HOME: home, TMPDIR: home, LANG: 'C.UTF-8', NO_COLOR: '1',
    PATH: [bin, dirname(process.execPath), '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':'),
    npm_config_fund: 'false', npm_config_audit: 'false', npm_config_update_notifier: 'false',
    HUMANCTL_TELEMETRY_DISABLED: '1', HUMANCTL_NO_SERVICE_MANAGER: '1', GIT_CONFIG_NOSYSTEM: '1',
  }
}

export function run(bin, args, opts) {
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 90_000, ...opts })
  if (r.error) throw r.error
  if (r.status !== 0) {
    // No stdout: links, credentials and files can appear there.
    const error = r.stderr.replace(/hct_[0-9a-f]{48}|[0-9a-f]{64}/g, '[redacted]').slice(-650)
    throw new Error(`${bin} ${args[0]} failed (${r.status ?? r.signal}): ${error}`)
  }
  return r.stdout.trim()
}

export async function until(fn, message, limit = 12000) {
  const end = performance.now() + limit
  do {
    const result = await fn()
    if (result) return result
    await delay(75)
  } while (performance.now() < end)
  throw new Error('Timed out waiting for ' + message)
}

export function running(bin, args, opts) {
  const child = spawn(bin, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
  const exited = once(child, 'close')
  let stderr = ''
  const lines = []
  child.stderr.on('data', chunk => { stderr += chunk })
  const read = createInterface({ input: child.stdout })
  read.on('line', line => { lines.push(line) })
  const stopped = () => child.exitCode !== null || child.signalCode !== null
  return {
    child, lines,
    errors: () => stderr,
    async next(test = () => true) {
      return until(() => {
        const line = lines.find(test)
        if (!line && stopped()) throw new Error(`${args[0]} stopped before producing the expected output (exit ${child.exitCode}).`)
        return line
      }, args[0])
    },
    async wait(status = 0) {
      await until(stopped, args[0] + ' to finish', 30000)
      assert.equal((await exited)[0], status, args[0] + ' exit')
    },
    async stop() {
      if (!stopped()) child.kill('SIGTERM')
      const timer = setTimeout(() => { if (!stopped()) child.kill('SIGKILL') }, 5000)
      try { await exited } finally { clearTimeout(timer) }
    },
  }
}

export function install(tgz, root, options = {}) {
  const cwd = folder(root, 'project')
  const home = folder(root, 'home')
  const installDir = folder(root, 'install')
  const bin = join(installDir, 'node_modules/.bin')
  const env = environment(home, bin)
  const beforeInstall = performance.now()
  run('npm', ['install', '--no-audit', '--no-fund', resolve(tgz)], { cwd: installDir, env, timeout: 180000 })
  const ms = Math.round(performance.now() - beforeInstall)
  const cli = join(bin, 'humanctl')
  const server = join(bin, 'humanctl-server')
  const opts = { cwd, env: { ...env, ...options.env } }
  const command = (...args) => run(cli, args, opts)
  const json = (...args) => JSON.parse(command(...args, '--json'))
  const processes = []
  const startCommand = (...args) => {
    const p = running(cli, args, opts)
    processes.push(p)
    return p
  }
  async function start(...flags) {
    const proc = startCommand('start', '--json', ...flags)
    const boot = JSON.parse(await proc.next())
    assert.match(boot.listening, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.ok(boot.open.startsWith(boot.listening + '/open#'))
    assert.equal(boot.analytics, false)
    return { ...boot, ...proc }
  }
  return { ms, home, cwd, env: opts.env, opts, cli, server, bin, installDir, command, json, startCommand, start,
    async stop() { for (const p of processes.reverse()) await p.stop() },
  }
}
