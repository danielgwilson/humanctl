// Optional Linux check. Follow installed Node processes, including the example
// worker's subprocesses. The install and the browser are checked separately.
// A raw trace could include sensitive paths. Use fixtures only and discard it.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { checksum, clean, folder, install, run, scratch } from './kit-fixture.mjs'

const tgz = process.argv[2]
if (!tgz || process.platform !== 'linux') throw new Error('On Linux with strace, run node scripts/runtime-check.mjs CANDIDATE.tgz')
const root = scratch('runtime')
try {
  const kit = install(tgz, root)
  const probes = ['.claude/projects', '.codex/sessions', '.humanctl/cli.json', '.humanctl/hub.json', '.humanctl/events.jsonl']
  for (const path of probes.slice(0, 2)) writeFileSync(join(folder(kit.home, path), 'example.jsonl'), '{}\n')
  folder(kit.home, '.humanctl')
  for (const path of probes.slice(2)) writeFileSync(join(kit.home, path), '{}\n')
  const fixture = join(root, 'test.mjs')
  const trace = join(root, 'trace')
  writeFileSync(fixture, `
    import assert from 'node:assert/strict'
    import { running, run } from ${JSON.stringify(new URL('kit-fixture.mjs', import.meta.url).href)}
    const cli = process.argv[2]
    const proc = running(cli, ['start', '--name', 'Kim', '--machine', 'desk', '--port', '0', '--json'], {})
    const json = (...args) => JSON.parse(run(cli, [...args, '--json'], {}))
    try {
      const { listening } = JSON.parse(await proc.next())
      const url = new URL(listening)
      assert.equal(url.hostname, '127.0.0.1')
      assert.equal(json('config').server, listening)
      assert.equal(json('doctor').ok, true)
      assert.deepEqual(json('feed', 'list').items, [])
      const r = json('ask', 'create', '--id', 'day', '--title', 'Which day?',
        '--prompt', 'Choose a day for the meetup', '--option', 'sat|Saturday', '--option', 'sun|Sunday')
      assert.equal(json('ask', 'get', r.ask.key).status, 'open')
      const b = json('demo', 'board')
      assert.equal(b.cards, 3)
      assert.equal(json('boards', 'list').boards.length, 1)
      console.log(url.port)
    } finally { await proc.stop() }
  `)
  const port = run('strace', ['-qq', '-s', '256', '-f', '-e',
    'trace=bind,connect,sendto,sendmsg,sendmmsg,open,openat,openat2', '-o', trace,
    process.execPath, fixture, kit.cli], kit.opts)
  assert.match(port, /^\d+$/)
  const lines = readFileSync(trace, 'utf8').split('\n')
  const sockets = lines.filter(l => l.includes('sa_family=AF_INET'))
  const connections = sockets.filter(l => l.includes('connect(')).length
  const bindings = sockets.filter(l => l.includes('bind(')).length
  assert.ok(connections >= 6 && bindings >= 1, 'expected traced CLI connections and server listener')
  for (const line of sockets) {
    assert.ok(line.includes('sin_addr=inet_addr("127.0.0.1")') && line.includes(`sin_port=htons(${line.includes('bind(') ? '0' : port})`) && !line.includes('AF_INET6'),
      'unexpected IP destination in the local app')
  }
  const opens = lines.filter(l => /\bopen(at2?)?\(/.test(l))
  assert.ok(opens.some(l => l.includes('/.humanctl/public/cli.json')))
  for (const p of probes) assert.ok(!opens.some(l => l.includes('/' + p)), 'unexpected file read from another installation')
  const report = { sha256: checksum(tgz), observed: ['start', 'config', 'doctor', 'feed', 'ask', 'demo board', 'boards'],
    ipAddresses: ['127.0.0.1'], distinctPorts: 1, bindings, connections, otherProfilesOpened: false }
  if (process.env.HUMANCTL_EVIDENCE) writeFileSync(join(folder(resolve(process.env.HUMANCTL_EVIDENCE), 'linux'), 'runtime.json'),
    JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  console.log(`Only the local server address and port observed (${bindings} bind, ${connections} connects). No transcript or legacy data files opened.`)
} finally { clean(root) }
