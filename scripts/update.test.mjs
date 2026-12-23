// Exercise the installed launcher layout in a temporary home. Intercept
// fetch before loading any package code. No live Feed or registry is used.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { clean, environment, folder, scratch } from './kit-fixture.mjs'

function fixture(t) {
  const cwd = scratch('update')
  t.after(() => clean(cwd))
  for (const name of ['humanctl.mjs', 'humanctl-server.mjs']) {
    cpSync('bin/' + name, join(folder(cwd, 'dist/bin'), name))
  }
  for (const name of ['update.mjs', 'telemetry.mjs']) cpSync('bin/' + name, join(folder(cwd, 'bin'), name))
  cpSync('node_modules/semver', join(cwd, 'node_modules/semver'), { recursive: true })
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: '1.9.0' }))
  const runtime = folder(cwd, 'dist/runtime/bin')
  for (const name of ['server.mjs', 'cli.mjs']) writeFileSync(join(runtime, name), 'console.log("ready")')
  const env = environment(cwd)
  delete env.HUMANCTL_TELEMETRY_DISABLED
  delete env.npm_config_update_notifier
  writeFileSync(join(cwd, 'mock.mjs'), `
    import { appendFileSync } from 'node:fs'
    const tty = !process.env.PIPE
    Object.defineProperty(process.stdout, 'isTTY', { value: tty })
    Object.defineProperty(process.stderr, 'isTTY', { value: tty })
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    const deadlines = new WeakMap()
    AbortSignal.timeout = ms => {
      const signal = timeout(ms)
      deadlines.set(signal, ms)
      return signal
    }
    globalThis.fetch = async (url, opts) => {
      appendFileSync('requests', JSON.stringify([url, { ...opts, signal: deadlines.get(opts.signal) }]) + '\\n')
      const latest = process.env.LATEST ?? '1.10.0'
      if (latest === 'offline') throw new Error('private connection details')
      if (latest === 'large') return new Response(' '.repeat(20000) + JSON.stringify({latest:'2.0.0'}))
      if (latest === 'error') return new Response('private response', {status:503})
      return Response.json({latest})
    }
  `)
  const requests = join(cwd, 'requests')
  return {
    run(args, extra = {}, expected = 0) {
      const child = spawnSync(process.execPath, ['--import', './mock.mjs', 'dist/bin/humanctl.mjs', ...args],
        { env: { ...env, ...extra }, encoding: 'utf8', cwd, timeout: 10000 })
      assert.equal(child.status, expected, child.stderr)
      return child
    },
    install() {
      // The update check needs marker presence only. No analytics ID.
      writeFileSync(join(cwd, '.humanctl-install'), '')
    },
    calls: () => existsSync(requests) ? readFileSync(requests, 'utf8').trim().split('\n').map(s => JSON.parse(s)) : [],
    cache: join(cwd, '.cache/humanctl/last-update-check'),
    cwd,
  }
}

test('explicit checks compare stable versions and explain how to update the server', t => {
  const f = fixture(t)
  const result = f.run(['update', '--check'], { NO_UPDATE_NOTIFIER: '1', HUMANCTL_TELEMETRY_DISABLED: '1' })
  assert.match(result.stdout, /npm install -g humanctl@1\.10\.0/)
  assert.match(result.stdout, /npm install humanctl@1\.10\.0/)
  assert.match(result.stdout, /managed server/)
  assert.deepEqual(f.calls(), [[
    'https://registry.npmjs.org/-/package/humanctl/dist-tags',
    { redirect: 'error', credentials: 'omit', signal: 3000 },
  ]])
  for (const latest of ['1.9.0', '1.10.0', '1.8.9']) {
    const check = f.run(['update', '--json'], { LATEST: latest })
    assert.deepEqual(JSON.parse(check.stdout), { installed: '1.9.0', latest, updateAvailable: latest === '1.10.0' })
    assert.equal(check.stderr, '')
  }
  assert.equal(existsSync(f.cache), false)
})

test('explicit checks reject unexpected input without installing or leaking response text', t => {
  const f = fixture(t)
  assert.match(f.run(['update', '--help']).stdout, /never install/)
  f.run(['update', '--install'], {}, 2)
  f.run(['update'], { npm_config_offline: 'true' }, 1)
  assert.equal(f.calls().length, 0)
  for (const latest of ['1.10.0-rc.2', 'v1.10.0', '1.10.0\nhello', 'large', 'offline', 'error']) {
    const child = f.run(['update', '--check', '--json'], { LATEST: latest }, 1)
    assert.deepEqual(JSON.parse(child.stdout), {
      installed: '1.9.0', latest: null, updateAvailable: null, error: 'Could not check npm. Try again later.',
    })
    assert.equal(child.stderr, '')
  }
})

test('only interactive starts with an enabled install check in the background', t => {
  const f = fixture(t)
  f.run(['start'])
  f.install()
  for (const key of ['CI', 'PIPE', 'NO_UPDATE_NOTIFIER', 'HUMANCTL_TELEMETRY_DISABLED', 'DO_NOT_TRACK', 'npm_config_offline']) {
    f.run(['start'], { [key]: '1' })
  }
  f.run(['start'], { npm_config_update_notifier: 'false' })
  for (const args of [['start', '--help'], ['start', '--json'], ['open'], ['feed', 'list'], ['--version']]) f.run(args)
  assert.equal(f.calls().length, 0)
  assert.equal(existsSync(f.cache), false)

  const started = f.run(['start'])
  assert.equal(started.stdout, 'ready\n')
  assert.match(started.stderr, /1\.10\.0 is available .*humanctl update --check/)
  assert.equal(statSync(f.cache).size, 0)
  assert.equal(f.run(['start']).stderr, '')
  assert.equal(f.calls().length, 1)
  utimesSync(f.cache, 0, 0)
  assert.equal(f.run(['start'], { LATEST: '1.9.0' }).stderr, '')
  assert.equal(f.calls().length, 2)
})

test('a failed background request or unavailable cache never breaks startup', t => {
  const f = fixture(t)
  f.install()
  for (const latest of ['offline', '1.10.0']) {
    const started = f.run(['start'], { LATEST: latest })
    assert.equal(started.stdout, 'ready\n')
    assert.equal(started.stderr, '')
  }
  assert.equal(f.calls().length, 1)
  const blocked = fixture(t)
  blocked.install()
  writeFileSync(join(blocked.cwd, '.cache'), '')
  assert.equal(blocked.run(['start']).stdout, 'ready\n')
  assert.equal(blocked.calls().length, 0)
})
