// UI driver = a simulated person. The unmodified CLI, worker processes,
// generated files, databases, browser and server are real.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { answer, inspectAnswer, launch, record, settle, signIn, snapshot, strip, typeCondition, visit } from './kit-browser.mjs'
import { checksum, clean, environment, folder, install, run, running, scratch, until } from './kit-fixture.mjs'

const tgz = process.argv[2]
if (!tgz) throw new Error('Usage: node scripts/test-kit.mjs CANDIDATE.tgz')
const root = scratch('browser')
const begun = performance.now()
const elapsed = () => Math.round(performance.now() - begun)
const tests = []
let kit, web, page
const event = (p, name) => p.next(l => JSON.parse(l).event === name).then(JSON.parse)

async function exchange(base, spec) {
  const { job, label, choice, condition, limit, phone } = spec
  const agent = kit.startCommand('demo', job, '--json')
  const ask = await event(agent, 'asked')
  await page.getByText(ask.title, { exact: true }).first().waitFor()
  await snapshot(page, job + '-1-question')
  await typeCondition(page, ask.title, condition, phone)
  // Keep only the open question in the accessibility tree. The same
  // option also exists on the underlying Feed card.
  const exposed = page.getByRole('button', { name: new RegExp('^' + label) })
  await exposed.waitFor()
  assert.equal(await exposed.count(), 1)
  await snapshot(page, job + '-2-condition')
  const button = answer(page, label)
  if (phone) await button.tap()
  else await button.click()
  const result = await event(agent, 'saved')
  const savedAtMs = elapsed()
  await agent.wait()
  const done = await event(agent, 'complete')
  assert.equal(done.key, ask.key)
  assert.equal(result.choice, choice)
  assert.equal(result.note, condition)
  assert.ok(!relative(kit.cwd, result.file).startsWith('..'))
  const source = readFileSync(result.file, 'utf8')
  if (job === 'agenda') {
    assert.match(source, /05–20 min · Go around the group/)
    assert.doesNotMatch(source, /In pairs/)
    assert.match(source, /33–45 min · Questions and answers \(12 minutes\)/)
    const slots = Array.from(source.matchAll(/(\d+)–(\d+) min/g), ([, a, b]) => [Number(a), Number(b)])
    assert.deepEqual(slots, [[0, 5], [5, 20], [20, 33], [33, 45]])
    assert.equal(slots[3][1] - slots[3][0], limit)
    record('agenda.md', source)
  } else {
    const { slug } = await import(pathToFileURL(result.file))
    assert.equal(slug('Fresh Bread'), 'fresh_bread')
    assert.equal(slug('Sunrise / on the beach'), 'sunrise_on_the_bea')
    assert.equal(slug('Å'.repeat(32)), 'a'.repeat(limit))
    for (const text of ['  Résumé ☕ please! ', 'First_second: third fourth', 'only', '!!!', 'Q'.repeat(limit - 1) + ' exact']) {
      assert.ok(slug(text).length <= limit)
      assert.doesNotMatch(slug(text), /-|^_|_$|__/)
    }
    record('slug.mjs', source)
  }
  const decision = await inspectAnswer(kit, ask, choice, condition)
  const link = page.getByRole('link', { name: job === 'agenda' ? 'Open your agenda' : 'Open your formatter' })
  await link.waitFor()
  await snapshot(page, job + '-3-answer')
  assert.equal(await link.getAttribute('href'), '/i/' + done.resultKey.slice(5))
  await link.click()
  await page.getByText(job === 'agenda' ? 'Your workshop agenda is ready' : 'Your URL formatter is ready', { exact: true }).first().waitFor()
  const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]').last()
  await open.getByText(job, { exact: true }).first().waitFor()
  await snapshot(page, job + '-4-result')
  await open.getByText(job, { exact: true }).first().click()
  const frame = page.getByRole('dialog').locator('iframe').first().contentFrame()
  await frame.getByText(job === 'agenda' ? /Questions and answers \(12 minutes\)/ : /export function slug/).first().waitFor()
  await snapshot(page, job + '-5-preview')
  tests.push({ job, ask, decision, limit, savedAtMs, checked: result.check, outputSha256: checksum(result.file) })
  console.log(job, decision.choice, JSON.stringify(decision.note), 'verified file, attachment and answer')
  await visit(page, base)
}

try {
  kit = install(tgz, root, { env: { HUMANCTL_POSTHOG_KEY: 'phc_' + 'a'.repeat(32) } })
  const registryInstallMs = kit.ms
  // A decoy old profile should not be used, modified or imported.
  const dot = folder(kit.home, '.humanctl')
  const older = ['cli.json', 'hub.json', 'notes.jsonl'].map(f => join(dot, f))
  for (const f of older) writeFileSync(f, JSON.stringify({ server: 'https://unrelated.example.test', name: 'UNRELATED_CONTENT', token: 'old' }))
  const oldHashes = older.map(checksum)
  const s = await kit.start('--name', 'Robin', '--machine', 'studio', '--port', '0')
  const base = s.listening
  console.log('Fresh start. Install', kit.ms, 'ms, ready by', elapsed(), 'ms.')
  assert.equal(s.name, 'Robin')
  assert.equal(s.machine, 'studio')
  assert.equal(s.data, join(dot, 'public/server'))
  for (const file of ['cli.json', 'local.json', 'browser.json']) assert.equal(statSync(join(dot, 'public', file)).mode & 0o777, 0o600)
  const scope = kit.json('feed', 'list')
  assert.deepEqual(scope.items, [])
  assert.equal(scope.scope.host, 'studio')
  assert.equal(scope.url, base)
  assert.equal(kit.json('boards', 'list').boards.length, 0)
  assert.equal(kit.json('doctor').ok, true)
  assert.equal((await fetch(base + '/api/feed')).status, 401)
  assert.equal((await fetch(base + '/api/me')).status, 401)
  web = await launch()
  page = await web.openPage(base)
  await signIn(page, s.open)
  await page.getByText('Nothing here yet').first().waitFor()
  const emptyAtMs = elapsed()
  await snapshot(page, 'empty')
  const settings = await page.evaluate(() => fetch('/api/analytics').then(r => r.json()))
  assert.equal(settings.enabled, false)
  assert.equal(settings.key, null)
  const profile = await page.locator('html').getAttribute('data-humanctl-profile')
  const unpaired = await web.openPage(base)
  await unpaired.goto(s.open)
  await unpaired.getByText(/expired or was already used/).waitFor()
  assert.equal((await unpaired.request.get(base + '/api/me')).status(), 401)
  await unpaired.context().close()
  await exchange(base, { job: 'agenda', label: 'Group discussion', choice: 'circle', condition: '12 minutes for questions', limit: 12, phone: true })
  await settle(page)
  await page.context().close()
  page = await web.openPage(base, { phone: false })
  await signIn(page, kit.json('open').open)
  await exchange(base, { job: 'slugs', label: 'Underscores', choice: 'underscore', condition: 'max 18 characters', limit: 18, phone: false })
  await extraChecks(base)
  // Leave an agent listening across a restart. Use the skill's free-text
  // example, where the answer belongs in a note even with zero replies.
  const sign = join(kit.cwd, 'sign.json')
  writeFileSync(sign, JSON.stringify({ title: 'First session', blocks: [{ type: 'question', text: 'What name goes on the sign?' }] }))
  const receipt = kit.json('post', sign, '--id', 'sign-1')
  const listening = kit.startCommand('wait', '--post', 'sign-1', '--timeout', '90', '--json')
  await until(() => listening.errors().includes('waiting on post'), 'agent waiting before restart')
  await settle(page)
  await page.context().close()
  await s.stop()
  const again = await kit.start()
  assert.equal(again.listening, base)
  assert.equal(again.machine, 'studio')
  assert.equal(again.name, 'Robin')
  page = await web.openPage(base)
  await signIn(page, again.open)
  assert.equal(await page.locator('html').getAttribute('data-humanctl-profile'), profile)
  for (const { ask, decision } of tests) {
    assert.deepEqual(await inspectAnswer(kit, ask, decision.choice, decision.note), decision)
    await visit(page, base + '/i/' + ask.key.slice(5))
    await page.getByText(decision.note, { exact: false }).first().waitFor()
    await snapshot(page, ask.id.split('-')[0] + '-6-restarted')
  }
  await visit(page, base + '/i/' + receipt.key.slice(5))
  await strip(page).locator('textarea').fill('Riley')
  await answer(page, 'Send reply').tap()
  await listening.wait()
  const heard = JSON.parse(listening.lines[0])
  assert.equal(heard.kind, 'answered')
  assert.equal(heard.choice, null)
  assert.equal(heard.note, 'Riley')
  const readBack = kit.json('posts', 'get', receipt.key)
  assert.equal(readBack.answer.note, 'Riley')
  assert.equal(readBack.replies.length, 0)
  record('listening-restart.json', { reconnected: true, choice: heard.choice, note: heard.note, replies: 0 })
  console.log('Live worker reconnected after restart and received the written answer with zero thread replies.')
  checkAgentSetup()
  await afterRestart(base, profile, again)
  assert.deepEqual(older.map(checksum), oldHashes)
  assert.ok(!readdirSync(kit.cwd).some(f => f === '.humanctl'))
  const network = await web.check('browser-network')
  const result = { simulatedPerson: true, tgz: checksum(tgz), registryInstallMs, emptyAtMs, tests, restart: true, totalMs: elapsed(), browser: network.browser, outsideRequests: network.externalOrigins }
  console.log('Verified startup, decisions, attachments, restart, isolation.', result.totalMs, 'ms')
  record('test-kit.json', result)
} catch (err) {
  if (page && !page.isClosed()) {
    await snapshot(page, 'failed').catch(() => {})
    console.error((await page.locator('body').innerText({ timeout: 1500 }).catch(() => '')).slice(-950))
  }
  throw err
} finally {
  await web?.close()
  await kit?.stop()
  clean(root)
}

function checkAgentSetup() {
  // No implicit changes, then exercise optional setup on preexisting synthetic settings.
  for (const name of ['.codex', '.agents', '.claude', '.local']) assert.equal(existsSync(join(kit.home, name)), false)
  const settings = [
    ['codex', join(folder(kit.home, '.codex'), 'hooks.json')],
    ['claude', join(folder(kit.home, '.claude'), 'settings.json')],
  ]
  const prior = { label: 'Keep this', hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo existing' }] }] } }
  for (const [, file] of settings) writeFileSync(file, JSON.stringify(prior))
  const installed = realpathSync(join(kit.installDir, 'node_modules', 'humanctl'))
  const skill = kit.json('skill', 'install')
  assert.equal(skill.ok, true)
  assert.equal(skill.targets.length, 3)
  for (const target of skill.targets) {
    assert.equal(target.state, 'linked')
    assert.equal(realpathSync(target.path), join(installed, '.agents/skills/humanctl'))
    assert.match(readFileSync(join(target.path, 'SKILL.md'), 'utf8'), /posts get/)
  }
  const wrapper = kit.json('install-wrapper')
  assert.equal(wrapper.checkout, installed)
  const pinned = { cwd: kit.cwd, env: { ...kit.env, PATH: join(kit.home, '.local/bin') } }
  const fromWrapper = JSON.parse(run('humanctl', ['posts', 'get', 'sign-1', '--json'], pinned))
  assert.equal(fromWrapper.answer.note, 'Riley')
  for (let attempt = 0; attempt < 2; attempt++) assert.equal(kit.json('hooks', 'install').ok, true)
  for (const [kind, file] of settings) {
    const doc = JSON.parse(readFileSync(file, 'utf8'))
    const entries = doc.hooks.SessionStart
    assert.equal(entries.length, 2)
    assert.deepEqual(entries[0], prior.hooks.SessionStart[0])
    assert.equal(readFileSync(file + '.bak-humanctl', 'utf8'), JSON.stringify(prior))
    const command = entries[1].hooks[0].command
    const bin = join(installed, 'dist/bin/humanctl.mjs')
    const quoted = /^[\w./@+-]+$/.test(bin) ? bin : "'" + bin.replaceAll("'", "'\\''") + "'"
    assert.equal(command, quoted + ' inbox --json --hook ' + kind)
    const result = JSON.parse(run(bin, ['inbox', '--json', '--hook', kind], kit.opts))
    assert.equal(result.hookSpecificOutput.hookEventName, 'SessionStart')
    assert.match(result.hookSpecificOutput.additionalContext, /Riley/)
  }
  assert.equal(kit.json('hooks', 'uninstall').ok, true)
  for (const [, file] of settings) assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), prior)
  record('agent-setup.json', { optedInOnly: true, skillLinks: 3, wrapperWithoutNodeOnPath: true, hooks: ['codex', 'claude'], settingsRestored: true })
  console.log('Skills, pinned CLI, both SessionStart commands and preservation of existing settings passed.')
}

async function extraChecks(base) {
  // The server receives nothing from a key released on a changed question.
  const change = label => kit.json('ask', 'create', '--id', 'meeting-place', '--title', 'Which meeting place?',
    '--prompt', 'Choose an entrance', '--option', 'a|' + label, '--option', 'b|South', '--recommended', 'a', '--reason', 'Near the bus')
  const ask = change('North').ask
  await typeCondition(page, ask.title, 'Only after lunch', false)
  const field = strip(page).locator('textarea')
  const refreshed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/feed' && r.ok())
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await (await refreshed).finished()
  await settle(page)
  assert.equal(await field.inputValue(), 'Only after lunch')
  const worker = kit.startCommand('ask', 'get', ask.key, '--wait', '--json', '--timeout', '45')
  const writes = []
  page.on('request', r => { if (r.url().endsWith('/meeting-place/answer')) writes.push(r.postDataJSON()) })
  await answer(page, 'North').focus()
  await page.keyboard.down('Space')
  change('West')
  await answer(page, 'West').waitFor()
  await page.keyboard.up('Space')
  await delay(350)
  assert.equal(writes.length, 0)
  assert.equal(kit.json('ask', 'get', ask.key).status, 'open')
  // Keep the words available without silently attaching them to the new question.
  assert.equal(await field.inputValue(), '')
  await strip(page).getByRole('button', { name: 'Restore earlier text' }).click()
  assert.equal(await field.inputValue(), 'Only after lunch')
  assert.ok(await field.evaluate(el => document.activeElement === el))
  assert.equal(writes.length, 0)
  // Also hold a real answer in transit, then update the label behind its ID.
  const pending = Promise.withResolvers()
  await page.route('**/meeting-place/answer', r => pending.resolve(r), { times: 1 })
  await answer(page, 'West').click()
  const route = await Promise.race([pending.promise, delay(5000, null, { ref: false })])
  assert.ok(route, 'the attempted answer should reach the browser transport')
  assert.ok(route.request().headers()['x-humanctl-question'])
  assert.equal(route.request().postDataJSON().note, 'Only after lunch')
  change('East')
  const refused = await route.fetch()
  assert.equal(refused.status(), 409)
  await route.fulfill({ response: refused })
  await answer(page, 'East').waitFor()
  assert.equal(kit.json('ask', 'get', ask.key).status, 'open')
  assert.equal(worker.lines.length, 0)
  assert.equal(await field.inputValue(), '')
  await field.fill('Only before noon')
  await answer(page, 'South').click()
  await worker.wait()
  const heard = JSON.parse(worker.lines[0])
  assert.equal(heard.choice, 'b')
  assert.equal(heard.note, 'Only before noon')
  await inspectAnswer(kit, ask, 'b', 'Only before noon')
  assert.equal(writes.length, 2)
  const keyResult = { heldKeyWrites: 0, explicitRestore: true, staleResponse: refused.status(), actualChoice: heard.choice, actualCondition: heard.note }
  record('changed-question.json', keyResult)
  console.log('Changed question', keyResult)

  // Reopen the same ID in this tab. Two people try to answer the new
  // question. A losing request must never look like a second decision.
  await answer(page, 'South').waitFor({ state: 'hidden' })
  change('Garden')
  await answer(page, 'Garden').waitFor()
  const rival = await web.openPage(base)
  await signIn(rival, kit.json('open').open)
  await visit(rival, base + '/i/' + ask.key.slice(5))
  await strip(rival).locator('textarea').fill('After four')
  const second = Promise.withResolvers()
  await rival.route('**/meeting-place/answer', r => second.resolve(r), { times: 1 })
  await answer(rival, 'South').tap()
  const delayed = await Promise.race([second.promise, delay(5000, null, { ref: false })])
  assert.ok(delayed, 'the second browser should try to answer')
  await strip(page).locator('textarea').fill('Only in the morning')
  const accepted = page.waitForResponse(r => r.url().endsWith('/meeting-place/answer'))
  await answer(page, 'Garden').click()
  assert.equal((await accepted).status(), 200)
  const late = await delayed.fetch()
  assert.equal(late.status(), 409)
  await delayed.fulfill({ response: late })
  await inspectAnswer(kit, ask, 'a', 'Only in the morning')
  const inbox = kit.json('inbox', '--all')
  const delivered = inbox.items.filter(r => r.item.id === ask.id && r.kind === 'ask.answer')
    .map(r => [r.choice, r.text])
  assert.deepEqual(delivered, [['b', 'Only before noon'], ['a', 'Only in the morning']])
  assert.doesNotMatch(JSON.stringify(inbox), /After four/)
  record('reopened.json', { withoutReload: true, accepted: 200, conflict: late.status(), delivered })
  await settle(rival)
  await rival.context().close()
  console.log('Reopened without reloading. Only the two accepted decisions reached the inbox.')
  await boardChecks(base)
  await visit(page, base)
  // A words-only answer is meaningful. This particular agent cannot choose
  // a separator without permission, so it has to clarify before writing.
  const saved = () => readdirSync(kit.cwd).filter(f => f.startsWith('humanctl-slugs-')).length
  const count = saved()
  const clarify = kit.startCommand('demo', 'slugs', '--json')
  const first = await event(clarify, 'asked')
  await typeCondition(page, first.title, 'max 13 characters', false)
  await answer(page, 'Send reply').click()
  await event(clarify, 'clarify')
  const retry = JSON.parse(await clarify.next(l => JSON.parse(l).event === 'asked' && JSON.parse(l).id.endsWith('-retry')))
  assert.equal(saved(), count)
  await page.getByRole('link', { name: 'Answer the follow-up' }).click()
  await strip(page).locator('textarea').fill('max 13 characters')
  await answer(page, 'Hyphens').click()
  await clarify.wait()
  assert.equal(saved(), count + 1)
  await inspectAnswer(kit, retry, 'dash', 'max 13 characters')
  console.log('Text alone caused a clarification. No work until the explicit answer.')
}

async function boardChecks(base) {
  const board = kit.json('demo', 'board')
  assert.equal(board.cards, 3)
  await visit(page, base + '/taste/' + board.id)
  const comment = page.getByPlaceholder('Comment on this card')
  const controls = page.locator('[data-slot="board-controls"]:visible').first()
  await controls.getByRole('button', { name: 'Agree', exact: true }).waitFor()
  const settings = page.getByRole('button', { name: 'Settings', exact: true })
  await settings.waitFor()
  if (!await comment.isVisible()) await page.keyboard.press('Enter')
  const note = 'Make the object optional.'
  await comment.fill(note)
  await page.getByRole('button', { name: 'Send reply', exact: true }).click()
  kit.json('boards', 'project', board.id, 'Workshop')
  const feedback = () => kit.json('taste', 'export', '--project', 'Workshop', '--agent', 'Meeting planner').reactions.filter(r => r.boardId === board.id)
  await until(() => JSON.stringify(feedback()).includes(note), 'comment to reach the agent')
  await snapshot(page, 'board-comment')
  const labels = ['Agree', 'Disagree', 'Agree']
  const cards = ['object', 'weather', 'question']
  for (const [n, label] of labels.entries()) {
    await delay(400)
    await controls.getByRole('button', { name: label, exact: true }).click()
    await until(() => feedback().some(r => r.kind === 'vote' && r.cardId === cards[n] && r.value.toLowerCase() === label.toLowerCase()), 'vote ' + n)
  }
  const votes = feedback().filter(r => r.kind === 'vote').map(r => [r.cardId, r.value])
  assert.equal(votes.length, 3)
  assert.equal(kit.json('taste', 'export', '--project', 'Other').reactions.length, 0)
  assert.equal(kit.json('taste', 'export', '--agent', 'Someone else').reactions.length, 0)
  await snapshot(page, 'board-complete')
  record('board.json', { votes, note })
  console.log('Board votes and comment', votes, note)
}

async function afterRestart(base, profile, again) {
  const feedback = kit.json('taste', 'export').reactions
  assert.equal(feedback.filter(r => r.kind === 'vote').length, 3)
  assert.ok(JSON.stringify(feedback).includes('Make the object optional.'))
  await visit(page, base)
  await page.getByText('Your workshop agenda is ready', { exact: true }).first().waitFor()
  await settle(page)
  await again.stop()
  // Keep the same origin and browser storage. Change only the server's home.
  const other = environment(folder(root, 'another-home'), kit.bin)
  const second = running(kit.cli, ['start', '--name', 'Sam', '--machine', 'library', '--port', new URL(base).port, '--json'], { cwd: kit.cwd, env: other })
  try {
    const info = JSON.parse(await second.next())
    assert.equal(info.listening, base)
    const fresh = await page.context().newPage()
    await signIn(fresh, info.open)
    await fresh.getByText('Nothing here yet').first().waitFor()
    const present = await fresh.locator('html').getAttribute('data-humanctl-profile')
    assert.notEqual(profile, present)
    const read = await fresh.request.get(base + '/api/feed')
    assert.deepEqual((await read.json()).items, [])
    assert.deepEqual((await (await fresh.request.get(base + '/api/boards')).json()).boards, [])
    const withOldTab = { 'x-humanctl-client': 'page', 'x-humanctl-profile': profile }
    assert.equal((await page.request.get(base + '/api/feed', { headers: withOldTab })).status(), 401)
    assert.equal((await page.request.post(base + '/api/posts/studio/desk/x/answer', { data: { choiceId: 'a' }, headers: withOldTab })).status(), 401)
    await fresh.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: /^Taste/ }).click()
    await delay(500)
    assert.doesNotMatch(await fresh.locator('body').innerText(), /icebreakers|Make the object|formatter|workshop agenda/)
    await snapshot(fresh, 'second-profile')
    await fresh.close()
    console.log('Reused port and browser. Second profile empty. Old-tab reads and writes rejected.')
  } finally { await second.stop() }
}
