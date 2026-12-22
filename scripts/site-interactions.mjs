import assert from 'node:assert/strict'

// The browser sees the public hostname. Serve every request from the test
// build and intercept counts so CI cannot send anything to the real site.
export async function siteInteractions(browser, base) {
  const events = []
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await context.route('**/*', async route => {
    const req = route.request()
    const { origin, pathname, search } = new URL(req.url())
    if (origin !== 'https://humanctl.com') return route.abort()
    if (pathname === '/api/metrics') {
      assert.equal(req.headers().referer, undefined)
      events.push(req.postDataJSON())
      return route.fulfill({ status: 204 })
    }
    const response = await route.fetch({ url: base + pathname + search, maxRedirects: 0 })
    return route.fulfill({ response })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('https://humanctl.com/?q=private#private')
  const headline = page.locator('h1 button')
  const read = () => headline.getAttribute('aria-label')
  const original = 'Your human is the bottleneck.'
  await page.getByRole('button', { name: 'Pause headlines' }).waitFor()
  assert.equal(await read(), original)
  await page.evaluate(() => document.fonts.ready)
  const top = async () => (await page.getByText(/Your agents bring their work/).first().boundingBox()).y
  const y = await top()
  await page.waitForTimeout(7100)
  assert.equal(await read(), original)
  await page.getByRole('heading', { name: 'Your agents are waiting on you.' }).waitFor()
  assert.deepEqual(events.map(e => e.event), ['$pageview'])
  await headline.tap()
  assert.equal(await read(), 'Conserve your human tokens.')
  await headline.tap()
  assert.equal(await read(), 'Attention is (still) all you need.')
  await page.getByRole('button', { name: 'Pause headlines' }).tap()
  await page.getByRole('button', { name: 'Play headlines' }).waitFor()
  for (let i = 0; i < 5; i++) {
    await headline.tap()
    await page.waitForTimeout(650)
    assert.equal(await headline.locator('canvas, [aria-hidden]').count(), 0)
    assert.equal(await top(), y)
  }
  const held = await read()
  await page.waitForTimeout(8200)
  assert.equal(await read(), held)
  await page.getByRole('button', { name: 'Play headlines' }).tap()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Pause headlines' }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Next headline' }).focus()
  await page.keyboard.press('Tab')
  assert.ok(await headline.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle === 'solid'))
  await page.keyboard.press('Enter')
  assert.notEqual(await read(), held)
  assert.equal(await headline.evaluate(el => el.getAnimations({ subtree: true }).length), 0)
  await page.getByRole('radio', { name: 'Agent', exact: true }).tap()
  assert.equal(await read(), 'Ask once. Keep working.')
  await page.getByRole('radio', { name: 'Human', exact: true }).tap()
  assert.equal(await read(), original)
  const phone = page.getByRole('region', { name: /Interactive preview/ })
  await phone.getByRole('button', { name: /Add condition/ }).tap()
  await phone.getByRole('button', { name: /^Ship tonight/ }).tap()
  await phone.getByText(/first 5 testers tonight/).waitFor()
  await page.getByRole('link', { name: 'Try it locally' }).first().tap()
  await page.waitForURL('https://humanctl.com/docs/quickstart')
  await page.waitForFunction(() => document.querySelectorAll('.d-code').length > 1)
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } }))
  await page.getByRole('button', { name: 'Copy the code' }).first().tap()
  await page.getByRole('button', { name: 'Copied', exact: true }).first().waitFor()
  await page.waitForTimeout(250)
  assert.deepEqual(events.filter(e => e.event === '$pageview').map(e => e.path), ['/', '/docs/quickstart'])
  for (const event of ['demo_answered_with_condition', 'demo_reply_shown', 'quickstart_clicked', 'install_copied']) {
    assert.equal(events.filter(e => e.event === event).length, 1, event)
  }
  assert.equal(new Set(events.map(e => e.id)).size, 1)
  assert.ok(!JSON.stringify(events).includes('private'))
  const before = events.length
  await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }))
  await page.goto('https://humanctl.com/')
  await headline.tap()
  await page.waitForTimeout(300)
  assert.equal(events.length, before)
  assert.deepEqual(errors, [])
  await context.close()

  const payload = { source: 'site', id: crypto.randomUUID(), event: '$pageview', path: '/' }
  const post = (data, headers = {}) => fetch(base + '/api/metrics', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
  }).then(r => r.status)
  assert.equal(await post(payload), 503) // Test process has no project token.
  assert.equal(await post(payload, { dnt: '1' }), 204)
  assert.equal(await post({ ...payload, text: 'private' }), 400)
  assert.equal(await post({ ...payload, path: '/docs?secret=test' }), 400)
  assert.equal(await post({ ...payload, event: 'unlisted' }), 400)
  console.log('Headline timing, pause, tap, keyboard, reduced motion, private URL filtering and site events passed.')
}
