// Drive the same lifecycle file that npm executes. Replace fetch before
// loading it so even a regression cannot send test data to the live site.
import assert from 'node:assert/strict'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { clean, environment, folder, run, scratch } from './kit-fixture.mjs'

function fixture(t) {
  const cwd = scratch('telemetry')
  t.after(() => clean(cwd))
  const bin = join(folder(cwd, 'bin'), 'telemetry.mjs')
  cpSync('bin/telemetry.mjs', bin)
  cpSync('package.json', join(cwd, 'package.json'))
  const hook = join(cwd, 'mock.mjs')
  writeFileSync(hook, `
    import { appendFileSync } from 'node:fs'
    const timeouts = new WeakMap()
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    AbortSignal.timeout = ms => {
      const signal = timeout(ms)
      timeouts.set(signal, ms)
      return signal
    }
    globalThis.fetch = (url, options) => {
      appendFileSync('calls', JSON.stringify({url, body: JSON.parse(options.body), redirect: options.redirect, timeout: timeouts.get(options.signal)}) + '\\n')
      throw Error('test offline')
    }
  `)
  const env = environment(cwd)
  delete env.HUMANCTL_TELEMETRY_DISABLED
  function execute(args, extra) {
    return run(process.execPath, ['--import', pathToFileURL(hook).href, ...args], { cwd, env: { ...env, ...extra } })
  }
  const calls = join(cwd, 'calls')
  return {
    install: extra => execute([bin], { npm_lifecycle_event: 'postinstall', ...extra }),
    command: (action, extra) => execute(['--input-type=module', '-e',
      `import { count } from './bin/telemetry.mjs'; await count(${JSON.stringify(action)})`], extra),
    events: () => existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [],
    demo: (...args) => execute(['dist/bin/humanctl.mjs', 'demo', ...args]),
    marker: join(cwd, '.humanctl-install'),
    cwd,
  }
}

test('one install, start intent and completed demo share only a random package ID, even offline', t => {
  const f = fixture(t)
  f.command('start_requested') // scripts skipped
  assert.equal(f.install(), '')
  f.install() // npm rebuild in the same copy
  f.command('start_requested')
  f.command('demo_completed')
  f.command('free text')
  f.command('demo_completed', { DO_NOT_TRACK: '1' })
  f.command('start_requested', { HUMANCTL_TELEMETRY_DISABLED: 'true' })
  const calls = f.events()
  assert.deepEqual(calls.map(c => c.body.event), ['package_installed', 'start_requested', 'demo_completed'])
  assert.deepEqual(calls.map(c => c.timeout), [900, 3000, 900])
  assert.equal(new Set(calls.map(c => c.body.id)).size, 1)
  for (const { url, body, redirect } of calls) {
    assert.equal(url, 'https://humanctl.com/api/metrics')
    assert.equal(redirect, 'error')
    assert.deepEqual(Object.keys(body).sort(), ['event', 'id', 'node', 'platform', 'source', 'version'])
    assert.match(body.id, /^[a-f0-9-]{36}$/)
    assert.equal(body.source, 'package')
    assert.equal(body.version, JSON.parse(readFileSync('package.json')).version)
  }
})

for (const key of ['HUMANCTL_TELEMETRY_DISABLED', 'DO_NOT_TRACK', 'CI', 'npm_config_offline']) {
  test(key + ' during install leaves this copy silent on later runs', t => {
    const f = fixture(t)
    f.install({ [key]: '1' })
    assert.equal(existsSync(f.marker), false)
    f.command('start_requested')
    assert.deepEqual(f.events(), [])
  })
}

test('a contributor checkout does not report installation', t => {
  const f = fixture(t)
  writeFileSync(join(folder(f.cwd, 'scripts'), 'build-runtime.mjs'), '')
  f.install()
  assert.equal(existsSync(f.marker), false)
  assert.deepEqual(f.events(), [])
})

test('only a successful demo counts, independent of the JSON flag position', t => {
  const f = fixture(t)
  f.install()
  cpSync('bin/humanctl.mjs', join(folder(f.cwd, 'dist/bin'), 'humanctl.mjs'))
  cpSync('examples', join(f.cwd, 'examples'), { recursive: true })
  const cli = join(folder(f.cwd, 'dist/runtime/bin'), 'cli.mjs')
  writeFileSync(cli, 'console.log(JSON.stringify({ cards: 3 }))')
  f.demo('board', '--json')
  f.demo('--json', 'board')
  f.demo('--help')
  writeFileSync(cli, 'process.exitCode = 1')
  assert.throws(() => f.demo('board'), /failed/)
  assert.deepEqual(f.events().map(c => c.body.event), ['package_installed', 'demo_completed', 'demo_completed'])
})
