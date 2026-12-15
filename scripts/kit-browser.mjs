import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, webkit } from 'playwright-core'
import { folder, until } from './kit-fixture.mjs'

const engine = process.env.HUMANCTL_WEBKIT ? 'webkit' : 'chromium'
const evidence = process.env.HUMANCTL_EVIDENCE && folder(resolve(process.env.HUMANCTL_EVIDENCE), engine)
export function record(file, value) {
  if (evidence) writeFileSync(join(evidence, file), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
}

// Let same-origin API calls finish before the driver replaces the document.
// WebKit reports an access-control error for a fetch torn down at dispatch,
// even on a plain page. Keep collecting and failing on every page error.
const pending = new WeakMap()
export async function settle(page) {
  const state = pending.get(page)
  if (state) {
    state.touched = performance.now()
    try { await until(() => !state.calls.size && performance.now() - state.touched > 200, 'requests to settle before navigation') }
    catch (err) {
      console.error('Pending requests', [...state.calls].map(r => r.method() + ' ' + new URL(r.url()).pathname))
      throw err
    }
  }
}

export async function visit(page, url) {
  await settle(page)
  await page.goto(url, { waitUntil: 'commit' })
  // Calls owned by a discarded document can be canceled without a finish
  // event. Track only the new document from the navigation commit onward.
  pending.get(page)?.calls.clear()
  await page.waitForLoadState('load')
}

// A blank browser, no persistent profile. The test itself stops and reports
// unexpected network destinations before handing requests to the network.
export async function launch() {
  const browser = engine === 'webkit'
    ? await webkit.launch({ executablePath: process.env.HUMANCTL_WEBKIT })
    : await chromium.launch(process.env.HUMANCTL_CHROME ? { executablePath: process.env.HUMANCTL_CHROME } : { channel: 'chrome' })
  const allowed = new Set()
  const paths = new Set()
  const errors = []
  const outside = new Set()
  async function openPage(base, { phone = true, tls = false, dark = false } = {}) {
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 850 },
      ignoreHTTPSErrors: tls, hasTouch: phone, isMobile: phone,
      colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce',
    })
    allowed.add(base)
    context.on('serviceworker', () => errors.push('unexpected service worker'))
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== base) {
        outside.add(url.origin)
        return route.abort()
      }
      const path = url.pathname.replace(/^(\/(?:api\/)?(?:link|files|posts|boards|voice|i|taste))\/.+$/, '$1/...')
      paths.add(request.method() + ' ' + path)
      return route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const state = { calls: new Set(), touched: performance.now() }
    pending.set(page, state)
    page.on('load', () => { state.touched = performance.now() })
    page.on('request', r => {
      const path = new URL(r.url()).pathname
      if (path.startsWith('/api/') && path !== '/api/stream' && ['fetch', 'xhr'].includes(r.resourceType())) state.calls.add(r)
    })
    const finish = r => { if (state.calls.delete(r)) state.touched = performance.now() }
    page.on('requestfinished', finish)
    page.on('requestfailed', finish)
    page.on('pageerror', e => errors.push(e.message.slice(0, 180)))
    page.on('websocket', ws => outside.add(new URL(ws.url()).origin))
    return page
  }
  async function check(file) {
    const report = { engine, browser: browser.version(), localOrigins: allowed.size, requestedPaths: [...paths].sort(), externalOrigins: [...outside], pageErrors: errors }
    record(file + '.json', report)
    assert.deepEqual(report.externalOrigins, [])
    assert.deepEqual(errors, [])
    return report
  }
  return { browser, openPage, check, close: () => browser.close() }
}

export async function signIn(page, link) {
  await page.goto(link, { waitUntil: 'commit' })
  await page.waitForURL(new URL(link).origin + '/')
  await page.locator('html[data-humanctl-profile]').waitFor({ state: 'attached' })
}

export async function snapshot(page, name) {
  if (!evidence) return
  await page.evaluate(() => document.fonts.ready)
  await delay(420)
  await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' })
}

export const strip = page => page.locator('[data-slot="answer-strip"]:visible').last()
export const answer = (page, text) => strip(page).getByRole('button', { name: text })
export async function typeCondition(page, title, text, phone) {
  const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: title }).first()
  const button = row.getByText('Add condition', { exact: true })
  if (phone) await button.tap()
  else await button.click()
  // A targeted fill would move focus for the app and hide accidental digit shortcuts.
  const field = strip(page).locator('textarea')
  await field.waitFor()
  assert.ok(await field.evaluate(el => document.activeElement === el), 'Add condition must focus the reply field')
  await page.keyboard.type(text)
  assert.equal(await field.inputValue(), text)
}

export async function inspectAnswer(kit, ask, choice, note) {
  const post = kit.json('ask', 'get', ask.key)
  const saved = post.response.answer
  assert.equal(saved.choiceId, choice)
  assert.equal(saved.note, note)
  const wait = kit.json('ask', 'get', ask.key, '--wait', '--timeout', '2')
  assert.equal(wait.kind, 'answered')
  assert.equal(wait.choice, choice)
  assert.equal(wait.note, note)
  return { choice: wait.choice, note: wait.note, answeredAt: saved.answeredAt }
}
