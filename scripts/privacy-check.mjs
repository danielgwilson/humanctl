// Exercise the distributed package with two isolated homes and a second
// loopback listener. Never print links, credentials or the raw request log.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch, record, signIn } from './kit-browser.mjs'
import { checksum, clean, environment, folder, install, running, scratch, until } from './kit-fixture.mjs'

const tgz = process.argv[2]
if (!tgz) throw new Error('Usage: node scripts/privacy-check.mjs CANDIDATE.tgz')
const root = scratch('privacy')
let kit, web
const servers = []
const probes = []
const decoy = 'Sample data for a separate installation'
const content = 'Private hours for the Saturday group'
async function listener(port = 0, redirect) {
  const server = createServer(async (req, res) => {
    const received = { path: req.url, method: req.method, auth: Boolean(req.headers.authorization), bytes: 0 }
    for await (const chunk of req) received.bytes += chunk.length
    probes.push(received)
    if (redirect) res.writeHead(307, { location: redirect })
    else res.writeHead(404)
    res.end()
  })
  servers.push(server)
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

async function refuse(args, extra, expected) {
  const p = running(kit.cli, args, { cwd: kit.cwd, env: { ...kit.env, ...extra } })
  try {
    await p.wait(expected)
    return p.errors()
  } finally { await p.stop() }
}

// Read the actual digest on a separate loopback port. A response filtered
// by the receiving server would miss leaks in what the CLI transmitted.
async function checkSharing() {
  const prompt = 'Bring the portable sign to the east entrance'
  const assistant = 'Should the shop stay open until sunset?'
  const location = '/private/fictional-place/clubhouse'
  const transcript = join(folder(kit.home, '.claude/projects/-private-club'), 'sample-file-with-a-private-name.jsonl')
  const lines = [
    { type: 'user', cwd: location, timestamp: new Date(Date.now() - 120000), message: { role: 'user', content: prompt } },
    { type: 'assistant', cwd: location, timestamp: new Date(Date.now() - 60000),
      message: { role: 'assistant', model: 'model-v1', content: [{ type: 'text', text: assistant }] } },
  ].map(line => JSON.stringify(line))
  writeFileSync(transcript, lines.join('\n') + '\n')
  const bodies = []
  const receiver = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    bodies.push({ method: req.method, path: req.url, raw })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, host: 'club', ts: new Date().toISOString(), sessions: 1, titles: raw.includes(prompt) }))
  })
  servers.push(receiver)
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  const server = 'http://127.0.0.1:' + receiver.address().port
  const cfg = join(root, 'sharing.json')
  const save = (overrides = {}) => writeFileSync(cfg, JSON.stringify({ server, host: 'club', token: 'synthetic-timer', ...overrides }))
  save()
  const issue = async (args, extra = {}, status = 0) => {
    const run = running(kit.cli, ['sessions', ...args, '--json'], { cwd: kit.cwd, env: { ...kit.env, HUMANCTL_CONFIG: cfg, ...extra } })
    try {
      await run.wait(status)
      if (status === 0) return JSON.parse(run.lines[0])
    } finally { await run.stop() }
  }
  const installed = await issue(['install'])
  assert.equal(installed.destination, server)
  assert.equal(installed.titles, false)
  assert.equal(installed.ran.length, 0)
  const unit = readFileSync(installed.installed[0], 'utf8')
  assert.ok(unit.includes('--no-titles') && !unit.includes('synthetic-timer'))
  const pin = /HUMANCTL_SESSIONS_PIN(?:=|<\/key><string>)([a-f0-9]{64})/.exec(unit)?.[1]
  assert.ok(pin)
  const service = { HUMANCTL_SESSIONS_PIN: pin }
  assert.equal(bodies.length, 0)
  await issue(['push'])
  await issue(['push', '--no-titles'], service)
  await issue(['push', '--titles'])
  await issue(['push', '--titles'], service, 2)
  save({ token: 'replacement' })
  await issue(['push'], service, 2)
  save({ server: 'http://127.0.0.1:9' })
  await issue(['push'], service, 2)
  save()
  await issue(['uninstall'])
  assert.equal(bodies.length, 3)
  for (const [i, { method, path, raw }] of bodies.entries()) {
    assert.equal(method, 'PUT')
    assert.equal(path, '/api/machines/club/digest')
    const digest = JSON.parse(raw)
    assert.equal(digest.sessions.length, 1)
    for (const str of [assistant, kit.home, 'clubhouse', 'fictional-place', 'sample-file-with-a-private-name']) assert.ok(!raw.includes(str))
    assert.equal(digest.titles, i === 2)
    assert.equal(raw.includes(prompt), i === 2)
    assert.equal(digest.sessions[0].repo, '')
    if (i !== 2) assert.equal(digest.sessions[0].stateReason, '')
  }
  record('sessions-wire.json', { requests: bodies.length, promptIncluded: bodies.map(b => b.raw.includes(prompt)),
    sentFolder: false, changedTargetRejected: true, changedCredentialRejected: true, serviceManagerStarted: false })
  console.log('Checked transmitted summaries. Only explicit --titles sent an excerpt. No paths. Scheduled command pinned.')
}

try {
  kit = install(tgz, root)
  const old = folder(kit.home, '.humanctl')
  assert.deepEqual(readdirSync(old), [])
  const thirdParty = await listener()
  const previous = { token: 'unused', name: decoy, server: thirdParty }
  const files = [join(old, 'cli.json'), join(old, 'hub.json'), join(old, 'notes.jsonl'),
    join(folder(kit.cwd, '.humanctl'), 'manifest.json'), join(folder(kit.home, '.codex'), 'config.toml'),
    join(folder(kit.home, '.claude'), 'settings.json'), join(kit.home, '.claude.json')]
  for (const file of files) writeFileSync(file, JSON.stringify(previous))
  const before = files.map(checksum)
  const lock = JSON.parse(readFileSync(join(kit.installDir, 'package-lock.json')))
  const entries = Object.entries(lock.packages).filter(([key]) => key.startsWith('node_modules/'))
  const deps = entries.filter(([key]) => key !== 'node_modules/humanctl')
  const sources = new Set(deps.map(([, p]) => new URL(p.resolved).origin))
  assert.deepEqual([...sources], ['https://registry.npmjs.org'])
  assert.ok(deps.every(([, p]) => /^sha512-/.test(p.integrity)))
  record('installed-dependencies.json', deps.filter(([key]) => existsSync(join(kit.installDir, key))).map(([key, p]) =>
    ({ name: key.split('node_modules/').at(-1), version: p.version, integrity: p.integrity })))
  const unmanaged = join(root, 'other.json')
  writeFileSync(unmanaged, JSON.stringify(previous))
  const untouched = checksum(unmanaged)
  for (const [key, value] of Object.entries({ HUMANCTL_CONFIG: unmanaged, HUMANCTL_SERVER: thirdParty, HUMANCTL_TOKEN: 'unused', HUMANCTL_DATA_DIR: old })) {
    assert.ok((await refuse(['start', '--port', '0'], { [key]: value }, 1)).includes(key))
  }
  assert.equal(checksum(unmanaged), untouched)
  assert.ok(!existsSync(join(old, 'public')))
  const previousAddress = thirdParty + '/unrelated'
  assert.match(await refuse(['feed', 'list'], { HUMANCTL_HUB_URL: previousAddress }, 1), /HUMANCTL_HUB_URL/)
  Object.assign(kit.env, { HUMANCTL_NEXT_CONFIG: unmanaged, HUMANCTL_POSTHOG_KEY: 'unused' })
  const s = await kit.start('--name', 'Morgan', '--machine', 'pine', '--port', '0')
  const base = s.listening
  const settings = join(old, 'public/cli.json')
  const stored = JSON.parse(readFileSync(settings))
  assert.ok(stored.token && stored.localProof && stored.localId)
  assert.equal(stored.server, base)
  assert.equal(stored.host, 'pine')
  assert.equal(statSync(settings).mode & 0o777, 0o600)
  assert.equal(statSync(join(old, 'public')).mode & 0o777, 0o700)
  assert.equal(kit.json('config').server, base)
  assert.ok(!kit.command('config').includes(stored.token))
  assert.deepEqual(kit.json('feed', 'list').items, [])
  assert.deepEqual(kit.json('boards', 'list').boards, [])
  assert.equal((await fetch(base + '/api/me', { headers: { 'x-humanctl-email': 'someone@example.org', 'x-humanctl-proxy-secret': 'unused' } })).status, 401)
  assert.equal((await fetch(base + '/api/feed', { headers: { origin: thirdParty } })).status, 403)
  assert.equal((await fetch(base + '/api/feed', { headers: { 'x-forwarded-proto': 'https' } })).status, 421)
  assert.equal((await fetch(base + '/api/feed', { headers: { origin: 'null' } })).ok, false)
  assert.deepEqual(probes, [])
  console.log('Fresh preferences, private permissions, old settings ignored and anonymous requests rejected.')

  await checkSharing()
  // A self-contained interactive preview must work. None of the embedded
  // third-party resources may reach even another service on this computer.
  const attachment = join(kit.cwd, 'example.html')
  writeFileSync(attachment, `<!doctype html><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Saturday group</title><style>button {display:block; margin: 8rem auto; padding:1rem}</style>
    <link rel="stylesheet" href="${thirdParty}/styles.css">
    <img alt="" src="${thirdParty}/photo.png">
    <script src="${thirdParty}/preview.js"></script>
    <button onclick="this.textContent='Confirmed'">Confirm time</button>
    <script>fetch("${thirdParty}/api").catch(() => {});</script>`)
  const result = kit.json('post', 'Opening hours', '--id', 'hours', '--project', 'Neighborhood club',
    '--summary', content, '--body', 'Only 10 to 11.', '--attach', attachment)
  const thread = kit.json('posts', 'get', result.key)
  assert.equal(thread.summary, content)
  assert.equal(thread.body, 'Only 10 to 11.')
  assert.equal(thread.origin.project, 'Neighborhood club')
  assert.equal(thread.origin.cwd, null)
  assert.equal(thread.host, 'pine')
  const address = '/api/files/' + [thread.host, thread.workspace, thread.media[0].id].join('/')
  for (const path of [address, '/api/me', '/api/boards', '/api/stream']) {
    const res = await fetch(base + path, { signal: AbortSignal.timeout(3000) })
    assert.equal(res.status, 401)
  }
  web = await launch()
  const page = await web.openPage(base)
  await signIn(page, s.open)
  assert.ok(!page.url().includes('#'))
  const response = await page.request.get(base + address)
  assert.equal(response.status(), 200)
  assert.match(response.headers()['cache-control'], /must-revalidate/)
  assert.match(response.headers()['content-security-policy'], /default-src 'none'/)
  await page.goto(base + '/i/' + result.key.slice(5))
  await page.locator('[data-slot="push-screen"][aria-hidden="false"]').last().getByText('example', { exact: true }).first().click()
  const frame = page.getByRole('dialog').locator('iframe').first().contentFrame()
  const button = frame.getByRole('button', { name: 'Confirm time' })
  await button.waitFor()
  assert.equal(await button.evaluate(() => {
    try { return parent.document.title } catch { return 'isolated' }
  }), 'isolated')
  // Older Chrome emulators offset touch-generated clicks in sandboxed
  // subframes. Test actual touch separately from pointer activation.
  const input = process.env.HUMANCTL_PREVIEW_TOUCH ? 'touch' : 'pointer'
  if (input === 'touch') await button.tap()
  else await button.click()
  await frame.getByRole('button', { name: 'Confirmed' }).waitFor()
  await delay(250)
  assert.deepEqual(probes, [])
  const traffic = await web.check('preview-network')
  assert.equal(traffic.externalOrigins.length, 0)
  await web.close()
  web = undefined
  for (const output of [JSON.stringify(thread), JSON.stringify(kit.json('feed', 'list')), s.errors()]) {
    for (const privateValue of [decoy, kit.home, kit.cwd, stored.token, stored.localProof, s.open.split('#')[1]]) {
      assert.ok(!output.includes(privateValue), 'unexpected private data in output')
    }
  }
  assert.deepEqual(files.map(checksum), before)
  assert.equal(checksum(unmanaged), untouched)
  console.log('Preview interactive in an isolated frame. Outside image, script, style and API requests blocked.')

  const other = environment(folder(root, 'elsewhere'), kit.bin)
  const wrong = running(kit.cli, ['feed', 'list'], { cwd: kit.cwd, env: other })
  await wrong.wait(2)
  assert.ok(!wrong.errors().includes(content))
  // An existing wait holds the credential it started with. If the user
  // clears settings and restarts elsewhere, its reconnect must stay safe.
  const open = kit.json('ask', 'create', '--id', 'where', '--title', 'Meeting room',
    '--prompt', 'Which room?', '--option', 'a|East', '--option', 'b|West')
  const waiting = kit.startCommand('ask', 'get', open.ask.key, '--wait', '--timeout', '20')
  await until(() => waiting.errors().includes('waiting'), 'worker to connect')
  await delay(300)
  writeFileSync(settings, '{}')
  await s.stop()
  // Reuse the port, respond with a redirect. Never send a bearer token or
  // work to that new listener, or follow its redirect with either.
  await listener(Number(new URL(base).port), thirdParty + '/redirected')
  await waiting.wait(1)
  assert.match(waiting.errors(), /settings changed/)
  assert.deepEqual(probes, [])
  writeFileSync(settings, JSON.stringify(stored))
  for (const args of [['feed', 'list'], ['post', 'Updated hours', '--body', content], ['config', '--check']]) {
    const start = probes.length
    const error = await refuse(args, {}, 1)
    assert.ok(!error.includes(stored.token))
    assert.ok(probes.length > start, 'expected an anonymous local identity check')
  }
  assert.ok(probes.every(p => p.method === 'GET' && p.path === '/local/proof' && !p.auth && !p.bytes))
  const count = probes.length
  await refuse(['feed', 'list', '--server', thirdParty], {}, 2)
  await refuse(['feed', 'list'], { HUMANCTL_SERVER: thirdParty }, 2)
  assert.equal(probes.length, count)
  console.log('Reassigned port got anonymous proof requests only. No token, payload or redirected request.')
  record('privacy-check.json', { sha256: checksum(tgz), installOrigins: [...sources], oldFilesUnchanged: files.length + 1,
    disallowedPreviewOrigins: traffic.externalOrigins, previewWorked: true, input, stalePort: probes, clearedDuringWait: 'stopped before connecting', destinationOverridesGotSavedToken: false })
} finally {
  await web?.close()
  await kit?.stop()
  for (const server of servers) { server.closeAllConnections(); server.close() }
  clean(root)
}
