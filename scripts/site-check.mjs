// Exercise a production build on a random loopback port with synthetic settings.
import { siteInteractions } from './site-interactions.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const scratch = mkdtempSync(join(tmpdir(), 'humanctl-site-'))
const evidence = process.env.HUMANCTL_EVIDENCE
if (evidence) mkdirSync(evidence, { recursive: true, mode: 0o700 })
const marker = 'PRIVATE-FIXTURE-' + process.pid
mkdirSync(join(scratch, '.humanctl'))
writeFileSync(join(scratch, '.humanctl/manifest.json'), JSON.stringify({ name: marker }))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const base = 'http://127.0.0.1:' + socket.address().port
await new Promise(done => socket.close(done))
const child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', new URL(base).port], {
  env: { HOME: scratch, PATH: dirname(process.execPath) + ':/usr/bin:/bin', NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', HUMANCTL_FILE_UI: '1', HUMANCTL_WORKSPACE_ROOT: scratch },
  stdio: ['ignore', 'ignore', 'inherit'],
})
let browser
const urls = new Set()
const external = new Set()
const errors = []
const routes = new Set()
const anchors = new Map()
const destinations = []
try {
  for (let n = 0; n < 100; n++) {
    const online = await fetch(base).then(r => r.ok).catch(() => false)
    if (online) break
    if (n === 99 || child.exitCode !== null) throw new Error('Site did not start.')
    await delay(100)
  }
  for (const route of ['/app', '/.humanctl/manifest.json', '/api/feed', '/open', '/product', '/api/analytics']) {
    const r = await fetch(base + route)
    assert.equal(r.status, 404, route)
    assert.equal((await r.text()).includes(marker), false)
  }
  for (const route of ['/llms.txt', '/llms-full.txt', '/docs/search.json']) {
    const r = await fetch(base + route)
    assert.ok(r.ok, route)
    const body = await r.text()
    assert.ok(!body.includes(marker))
    assert.doesNotMatch(body, /not on npm yet|next npm release|0\.1\.0|POSTHOG_KEY/i)
    assert.match(body, /humanctl start/)
  }
  const shareCards = []
  browser = await chromium.launch(process.env.HUMANCTL_CHROME ? { executablePath: process.env.HUMANCTL_CHROME } : { channel: 'chrome' })
  for (const [name, width, height, colorScheme] of [['laptop', 1440, 940, 'light'], ['phone', 390, 844, 'dark'], ['small', 320, 712, 'light']]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 800, isMobile: width < 800, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' })
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== base) {
        external.add(url.origin)
        return route.abort()
      }
      urls.add(url.pathname)
      await route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    page.on('pageerror', e => errors.push(e.message.slice(0, 200)))
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname) })
    page.on('websocket', ws => errors.push('websocket to ' + new URL(ws.url()).origin))
    const todo = new Set(['/', '/docs', '/docs/quickstart', '/changelog'])
    for (const path of todo) {
      const r = await page.goto(base + path, { waitUntil: 'load' })
      assert.equal(r.status(), 200, path)
      await page.evaluate(() => document.fonts.ready)
      const data = await page.evaluate(() => ({
        body: document.body.innerText,
        width: document.documentElement.scrollWidth,
        ids: Array.from(document.querySelectorAll('[id]'), n => n.id),
        links: Array.from(document.links, n => n.href),
      }))
      assert.equal(data.body.includes(marker), false)
      if (data.width > width + 1) errors.push(name + ' ' + path + ' width ' + data.width)
      routes.add(path)
      anchors.set(path, data.ids)
      for (const link of data.links) {
        const l = new URL(link)
        if (l.origin !== base) continue
        if (l.hash) destinations.push([path, l.pathname, decodeURIComponent(l.hash.slice(1))])
        if (l.pathname === '/app') errors.push('link to old workspace on ' + path)
        if (name === 'laptop' && /^\/(?:docs(?:\/[a-z-]+)?|changelog)?$/.test(l.pathname)) todo.add(l.pathname)
      }
      if (evidence && ['/', '/docs', '/docs/quickstart', '/changelog'].includes(path)) {
        await page.screenshot({ path: join(evidence, 'site-' + name + '-' + (path.slice(1).replace('/', '-') || 'home') + '.png') })
      }
      if (path === '/') {
        if (name === 'laptop') {
          for (const [key, file] of [['property="og:image"', 'opengraph-image'], ['name="twitter:image"', 'twitter-image']]) {
            const url = new URL(await page.locator('meta[' + key + ']').first().getAttribute('content'))
            assert.equal(url.origin, 'https://humanctl.com')
            const alt = await page.locator('meta[' + key.replace('image', 'image:alt') + ']').first().getAttribute('content')
            assert.match(alt, /jazz posters/)
            const image = await fetch(base + url.pathname + url.search)
            assert.equal(image.status, 200)
            const bytes = Buffer.from(await image.arrayBuffer())
            assert.ok(bytes.equals(readFileSync('src/app/(site)/' + file + '.png')))
            assert.equal(bytes.readUInt32BE(16), 1200)
            assert.equal(bytes.readUInt32BE(20), 630)
            const chunks = new Set()
            for (let i = 8; i + 12 <= bytes.length; i += bytes.readUInt32BE(i) + 12) chunks.add(bytes.toString('ascii', i + 4, i + 8))
            assert.deepEqual([...chunks], ['IHDR', 'IDAT', 'IEND'])
            shareCards.push({ path: url.pathname, alt, size: '1200x630', chunks: [...chunks] })
          }
        }
        assert.equal(await page.getByRole('link', { name: 'Try it locally' }).first().getAttribute('href'), '/docs/quickstart')
        const phone = page.getByRole('region', { name: /Interactive preview/ })
        await page.getByRole('radio', { name: 'Agent', exact: true }).click()
        await page.getByText('Wait for the choice and any conditions.').first().waitFor()
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width + 1, name + ' Agent width')
        await page.getByRole('radio', { name: 'Human', exact: true }).click()
        await phone.getByRole('button', { name: 'Add condition' }).click()
        await phone.getByText('Only the first 5 testers').waitFor()
        if (evidence) await page.screenshot({ path: join(evidence, 'site-' + name + '-condition.png') })
        await phone.getByRole('button', { name: /^Ship tonight/ }).click()
        await phone.getByText(/first 5 testers tonight/).waitFor()
        assert.equal(await phone.getByRole('link', { name: /Add your own condition/ }).getAttribute('href'), '/docs/quickstart')
        await page.getByRole('button', { name: 'Play again' }).waitFor()
        await page.getByRole('button', { name: 'Play again' }).click()
        await phone.getByRole('button', { name: /^Wait for Monday/ }).click()
        await phone.getByText(/I will send build 214 on Monday/).waitFor()
        await page.getByRole('button', { name: 'Play again' }).waitFor()
        if (evidence) await page.screenshot({ path: join(evidence, 'site-' + name + '-answered.png') })
        await page.locator('footer').last().scrollIntoViewIfNeeded()
        const after = await page.evaluate(() => document.documentElement.scrollWidth)
        if (after > width + 1) errors.push(name + ' ' + path + ' settled width ' + after)
      }
      if (path === '/docs/quickstart') assert.match(data.body, /12 minutes for questions/)
    }
    await context.close()
  }
  for (const [from, path, id] of destinations) {
    if (!anchors.get(path)?.includes(id)) errors.push('missing ' + path + '#' + id + ' from ' + from)
  }
  assert.ok(routes.size >= 15, 'crawl missed docs')
  const result = { shareCards, pages: [...routes].sort(), requestedPaths: [...urls].sort(), externalOrigins: [...external], issues: [...new Set(errors)] }
  if (evidence) writeFileSync(join(evidence, 'website.json'), JSON.stringify(result, null, 2) + '\n')
  assert.deepEqual(result.externalOrigins, [])
  assert.deepEqual(result.issues, [])
  await siteInteractions(browser, base)
  console.log(`Website passed. ${routes.size} pages, ${urls.size} request paths, three viewport sizes, no external requests, production file UI unavailable.`)
} finally {
  await browser?.close()
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM')
    await once(child, 'exit')
  }
  rmSync(scratch, { recursive: true, force: true })
}
