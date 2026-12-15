// Exercise the published 0.20.0 package and this candidate on a disposable
// copy. With no second archive, fetch the exact older release from npm.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { checksum, clean, environment, folder, install, run, scratch } from './kit-fixture.mjs'

const [candidate, older] = process.argv.slice(2)
if (!candidate) throw new Error('Usage: node scripts/upgrade-check.mjs CANDIDATE.tgz [humanctl-0.20.0.tgz]')
const root = scratch('upgrade')
const expected = 'q7I9+vzP5cJLFN992ZXl80bD1zWEU984Qj+APdsWj+LybYHTIj8qm6f/pICbfyEVtO4JCHrm5pETJjaqaw66TQ=='
function hashes(dir) {
  const dest = folder(dir, '.humanctl')
  return Object.fromEntries(readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile()).map(e => {
      const full = join(e.parentPath, e.name)
      return [full.slice(dest.length + 1), checksum(full)]
    }))
}
let kit
try {
  const env = environment(folder(root, 'old-home'))
  const oldDir = folder(root, 'old')
  const archive = older ? resolve(older) : join(oldDir, 'humanctl-0.20.0.tgz')
  if (!older) run('npm', ['pack', '--ignore-scripts', 'humanctl@0.20.0'], { cwd: oldDir, env })
  assert.equal(createHash('sha512').update(readFileSync(archive)).digest('base64'), expected)
  run('npm', ['install', '--no-audit', '--no-fund', archive], { cwd: oldDir, env })
  const previous = join(oldDir, 'node_modules/.bin/humanctl')
  const original = folder(root, 'original')
  const old = (...args) => run(previous, args, { cwd: original, env })
  old('init', '.')
  writeFileSync(join(original, 'outline.md'), '# Existing plan\nPrivate fixture 927.\n')
  old('artifact', 'put', 'outline.md', '--id', 'outline')
  old('watch', 'create', '--id', 'check', '--title', 'Check in', '--condition-summary', 'Check the outline')
  old('ask', 'create', '--id', 'schedule', '--title', 'Old schedule', '--prompt', 'Approve this outline?',
    '--artifact', 'outline', '--watch', 'check', '--option', 'keep|Keep it', '--option', 'change|Revise it')
  old('ask', 'answer', 'schedule', '--choice', 'change', '--note', 'Keep the appendix private')
  const before = hashes(original)
  assert.ok(Object.keys(before).length >= 8)
  kit = install(candidate, folder(root, 'candidate'))
  cpSync(original, kit.cwd, { recursive: true })
  const copy = kit.cwd
  assert.deepEqual(hashes(copy), before)
  const files = (...args) => kit.json('files', ...args)
  const oldAnswer = JSON.parse(old('ask', 'get', 'schedule', '--json'))
  assert.equal(oldAnswer.response.answer.note, 'Keep the appendix private')
  assert.deepEqual(files('ask', 'get', 'schedule'), oldAnswer)
  for (const [kind, id] of [['artifact', 'outline'], ['watch', 'check']]) {
    const originalItem = JSON.parse(old(kind, 'get', id, '--json'))
    const item = files(kind, 'get', id)
    if (kind === 'artifact') {
      assert.equal(item.contentPath, join(copy, '.humanctl/artifacts/outline/content.md'))
      originalItem.contentPath = item.contentPath
    }
    assert.deepEqual(item, originalItem)
    assert.deepEqual(item, JSON.parse(run(previous, [kind, 'get', id, '--json'], { cwd: copy, env })))
  }
  if (process.env.HUMANCTL_NODE22) {
    const output = args => run(process.env.HUMANCTL_NODE22, [kit.cli, ...args, '--json'], kit.opts)
    assert.equal(run(process.env.HUMANCTL_NODE22, ['-p', 'process.versions.node.split(".")[0]'], kit.opts), '22')
    assert.deepEqual(JSON.parse(output(['files', 'ask', 'get', 'schedule'])), oldAnswer)
  }
  const first = await kit.start('--port', '0', '--name', 'Sky', '--machine', 'newcomer')
  assert.deepEqual(kit.json('feed', 'list').items, [])
  const posted = kit.json('ask', 'create', '--id', 'schedule', '--project', 'Cookbook Club',
    '--title', 'New schedule', '--prompt', 'Friday or Saturday?', '--option', 'fri|Friday', '--option', 'sat|Saturday',
    '--recommended', 'fri', '--reason', 'Library available')
  assert.equal(posted.ask.origin.project, 'Cookbook Club')
  assert.equal(kit.json('ask', 'get', 'schedule').title, 'New schedule')
  assert.equal(kit.json('feed', 'list').items.length, 1)
  assert.deepEqual(files('ask', 'get', 'schedule'), oldAnswer)
  assert.deepEqual(hashes(copy), before)
  await first.stop()
  await kit.start()
  assert.equal(kit.json('ask', 'get', posted.ask.key).title, 'New schedule')
  assert.deepEqual(hashes(copy), before)
  files('ask', 'update', 'schedule', '--summary', 'Revised in file mode')
  const after = JSON.parse(run(previous, ['ask', 'get', 'schedule', '--json'], { cwd: copy, env }))
  assert.equal(after.summary, 'Revised in file mode')
  assert.deepEqual(after.response.answer, oldAnswer.response.answer)
  assert.deepEqual(hashes(original), before)
  assert.equal(kit.json('ask', 'get', posted.ask.key).title, 'New schedule')
  console.log(JSON.stringify({
    prior: '0.20.0', integrity: 'sha512-' + expected, candidate: checksum(candidate),
    originalAndCopyFilesUnchangedByFeed: Object.keys(before).length, sameFolderAndQuestionId: true,
    priorReadsFileEdit: true, feedSurvivesRestart: true, node22FileRead: Boolean(process.env.HUMANCTL_NODE22),
  }))
} finally {
  await kit?.stop()
  clean(root)
}
