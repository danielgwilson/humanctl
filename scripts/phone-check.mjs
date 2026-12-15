// A real temporary TLS reverse proxy and an installed package. Simulate
// scanning the terminal code and tapping in a phone-sized browser on this host.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import decodeQR from 'qr/decode.js'
import { answer, inspectAnswer, launch, record, signIn, snapshot, typeCondition } from './kit-browser.mjs'
import { checksum, clean, install, run, running, scratch } from './kit-fixture.mjs'

const tgz = process.argv[2]
if (!tgz) throw new Error('Usage: node scripts/phone-check.mjs CANDIDATE.tgz')
const root = scratch('tls')
let kit, web, proxy
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  server.close()
  await once(server, 'close')
  return port
}

function startProxy(port, dest) {
  const { env } = kit
  const opts = { env, cwd: root }
  run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', 'key.pem', '-out', 'cert.pem'], opts)
  const config = readFileSync('docs/hosting.md', 'utf8').split('```nginx\n')[1].split('```')[0].replace('http://127.0.0.1:4747', dest)
  writeFileSync(join(root, 'test.conf'), `
pid "${root}/nginx.pid";
error_log stderr error;
events {}
http {
  access_log off;
  ${['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'].map(name => `${name}_temp_path "${root}/${name}";`).join('\n')}
  server {
    listen 127.0.0.1:${port} ssl;
    server_name localhost;
    ssl_certificate "${root}/cert.pem";
    ssl_certificate_key "${root}/key.pem";
    ${config}
  }
}`)
  const nginx = process.env.HUMANCTL_NGINX || '/usr/sbin/nginx'
  const flags = ['-p', root, '-c', join(root, 'test.conf'), '-g', 'daemon off; master_process off;']
  run(nginx, ['-t', ...flags], opts)
  return running(nginx, flags, opts)
}

// Run in a Linux pseudo-terminal. Reconstruct pixels from the emitted
// half-block characters. Do not print the payload or keep the image.
function scan() {
  const text = run('script', ['-qec', 'humanctl open --phone', '/dev/null'], { ...kit.opts,
    env: { ...kit.env, NO_COLOR: '', TERM: 'xterm-256color' } }).replace(/\x1b\[[\d;]*m/g, '')
  const rows = text.split(/\r?\n/).filter(line => /^[█▄▀ ]{20,}$/.test(line))
  assert.ok(rows.length > 10, 'terminal QR code missing')
  const side = rows[0].length
  assert.equal(rows.length, Math.ceil(side / 2))
  const size = side * 6
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    const row = rows[Math.floor(y / 12)]
    for (let x = 0; x < size; x++) {
      const cell = row[Math.floor(x / 6)]
      const white = cell === '█' || cell === (y % 12 < 6 ? '▀' : '▄')
      const i = 4 * (size * y + x)
      if (white) data.fill(255, i, i + 3)
      data[i + 3] = 255
    }
  }
  const decoded = decodeQR({ width: size, height: size, data })
  assert.ok(text.includes(decoded), 'scan must match printed link')
  return decoded
}

try {
  kit = install(tgz, root)
  const port = await freePort()
  const site = 'https://localhost:' + port
  const s = await kit.start('--site', site, '--port', '0', '--name', 'River', '--machine', 'desk')
  const base = s.listening
  proxy = startProxy(port, base)
  web = await launch()
  const login = () => web.openPage(site, { tls: true })
  const phone = await login()
  const laptop = await web.openPage(base, { phone: false })
  const signedOut = async p => {
    assert.equal((await p.goto(site)).status(), 401)
    await p.getByText(/open --phone/).waitFor()
    assert.doesNotMatch(await p.locator('body').innerText(), /workshop|Pair up|details for tomorrow/i)
  }
  const spent = async link => {
    const p = await login()
    await p.goto(link)
    await p.getByText(/expired or was already used.*open --phone/).waitFor()
    assert.ok(!p.url().includes('#'))
    assert.equal((await p.request.get(site + '/api/me')).status(), 401)
    await p.context().close()
  }
  // The provider warning is simulated, never reached over the internet.
  // Visit the bare origin in the intended browser before generating a QR.
  await phone.route(site + '/', r => r.fulfill({ contentType: 'text/html', body: '<a href="/">Visit</a>' }), { times: 1 })
  await phone.goto(site)
  assert.equal(phone.url(), site + '/')
  await phone.getByRole('link', { name: 'Visit' }).click()
  await phone.getByText(/open --phone/).waitFor()
  await signedOut(phone)
  assert.equal((await phone.request.get(site + '/api/feed')).status(), 401)
  const expired = kit.json('open', '--phone').open
  const ticket = join(kit.home, '.humanctl/public/phone-link.json')
  const value = JSON.parse(readFileSync(ticket))
  assert.ok(value.expires - Date.now() <= 600000 && value.expires > Date.now() + 585000)
  writeFileSync(ticket, JSON.stringify({ ...value, expires: Date.now() - 1 }))
  await spent(expired)
  const replaced = kit.json('open', '--phone').open
  const decoded = scan()
  assert.ok(decoded.startsWith(site + '/open#'))
  const local = kit.json('open').open
  await spent(replaced)
  await signIn(laptop, local)
  await signIn(phone, decoded)
  await spent(decoded)
  const cookie = (await phone.context().cookies()).find(c => c.name === '__Host-humanctl')
  assert.ok(cookie?.secure && cookie.httpOnly && cookie.sameSite === 'Strict' && cookie.path === '/')
  const remaining = cookie.expires - Date.now() / 1000
  assert.ok(remaining < 30 * 86400 + 5 && remaining > 30 * 86400 - 90)
  const pair = join(kit.home, '.humanctl/public/paired.json')
  assert.equal(statSync(pair).mode & 0o777, 0o600)
  assert.ok(!readFileSync(pair, 'utf8').includes(cookie.value))
  assert.equal(await phone.evaluate(() => document.cookie.includes('__Host-humanctl')), false)
  assert.equal((await phone.request.get(site + '/api/me', { headers: { origin: 'https://unrelated.example.test' } })).status(), 403)
  console.log('One-use terminal code decoded offline. Separate pending links, proxy, origin and cookie checks passed.')
  const agent = kit.startCommand('demo', 'agenda', '--json')
  const event = kind => agent.next(line => JSON.parse(line).event === kind).then(JSON.parse)
  const ask = await event('asked')
  await laptop.getByText(ask.title, { exact: true }).first().waitFor()
  const note = 'Reserve 16 minutes for questions'
  await typeCondition(phone, ask.title, note, true)
  await snapshot(phone, 'phone-1-pairing')
  await answer(phone, 'Pair up').tap()
  const result = await event('saved')
  await agent.wait()
  assert.equal(result.choice, 'pairs')
  assert.equal(result.note, note)
  const agenda = readFileSync(result.file, 'utf8')
  assert.match(agenda, /05–20 min · In pairs/)
  assert.match(agenda, /29–45 min · Questions and answers \(16 minutes\)/)
  const decision = await inspectAnswer(kit, ask, 'pairs', note)
  await laptop.getByText('Your workshop agenda is ready', { exact: true }).first().waitFor()
  await snapshot(laptop, 'phone-2-laptop')
  await laptop.context().close()
  await s.stop()
  const restarted = await kit.start('--site', site)
  assert.equal(restarted.listening, base)
  await phone.goto(site + '/i/' + ask.key.slice(5))
  await phone.getByText(note, { exact: false }).first().waitFor()
  assert.deepEqual(await inspectAnswer(kit, ask, 'pairs', note), decision)
  await snapshot(phone, 'phone-3-restart')
  const pending = kit.json('open', '--phone').open
  kit.command('unpair')
  assert.equal((await phone.request.get(site + '/api/feed')).status(), 401)
  kit.command('post', 'Details for tomorrow', '--body', 'Delivery after revocation')
  await delay(1000)
  assert.doesNotMatch(await phone.locator('body').innerText(), /Details for tomorrow/)
  await signedOut(phone)
  await spent(pending)
  const next = await login()
  await signIn(next, kit.json('open', '--phone').open)
  await next.getByText('Details for tomorrow').first().waitFor()
  await signIn(phone, kit.json('open', '--phone').open)
  await signedOut(next)
  assert.equal((await phone.request.get(site + '/api/feed')).status(), 200)

  // An explicit change of HTTPS address must not bring back access from
  // a phone the next time the old address is configured.
  await restarted.stop()
  const changed = await kit.start('--site', 'https://alternate.example.test')
  assert.equal(changed.listening, base)
  assert.equal((await phone.request.get(site + '/api/feed')).status(), 421)
  await changed.stop()
  await kit.start('--site', site)
  assert.equal((await phone.request.get(site + '/api/feed')).status(), 401, 'A changed phone address must retire the old pairing')
  await signedOut(phone)
  await signIn(phone, kit.json('open', '--phone').open)
  assert.equal((await phone.request.get(site + '/api/feed')).status(), 200)
  assert.deepEqual(await inspectAnswer(kit, ask, 'pairs', note), decision)
  kit.command('unpair')
  await signedOut(phone)
  const traffic = await web.check('phone-network')
  record('phone-check.json', { sha256: checksum(tgz), simulated: 'Phone-sized browser, decoded terminal pixels, mock Visit screen, local TLS proxy with a test certificate', browser: traffic.browser,
    choice: decision.choice, condition: decision.note, agentVerified: result.check, restart: true, expiredDenied: true, replacedDenied: true, revokedDenied: true, pendingRevoked: true, changedOriginRevoked: true })
  console.log('Paired phone answered. Planner kept Pair up and 16 minutes for questions. Restart, unpair, revoke and replacement passed.')
} finally {
  await web?.close()
  await proxy?.stop()
  await kit?.stop()
  clean(root)
}
