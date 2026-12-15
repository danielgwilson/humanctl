// Create one installable tarball. Tests, the npm dry run and the tag job
// consume these bytes. Nothing in this script publishes a package.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { checksum, clean, environment, folder, run, scratch } from './kit-fixture.mjs'

const { version, name } = JSON.parse(readFileSync('package.json'))
const output = folder(process.cwd(), 'output')
const filename = name + '-' + version + '.tgz'
const dest = join(output, filename)
// npm can parse "output/name.tgz" as a GitHub repo. Keep the explicit
// relative path in both the offline rehearsal and the real tag job.
const archive = './output/' + filename
const flags = ['--ignore-scripts', '--provenance', '--access', 'public']
const publishLines = readFileSync('.github/workflows/publish.yml', 'utf8')
  .split('\n').map(line => line.trim()).filter(line => line.startsWith('npm publish '))
assert.deepEqual(publishLines, [
  'npm publish "' + archive.replace(version, '$version') + '" ' + flags.join(' '),
], 'the publish job must use the same explicit local archive as the dry run')
const root = scratch('pack-release')
try {
  const privateEnv = environment(root)
  // npm's portable tar still preserves mode bits from the source files.
  // Normalize a private copy of exactly the pack list. The hygiene check
  // compares the resulting bytes to the originals and checks the list again.
  const inventory = JSON.parse(run('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'],
    { cwd: process.cwd(), env: privateEnv }))[0].files
  const stage = folder(root, 'stage')
  for (const { path } of inventory) {
    assert.ok(!isAbsolute(path) && !path.split('/').includes('..') && lstatSync(path).isFile())
    const file = join(stage, path)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    copyFileSync(path, file)
    chmodSync(file, /^dist\/(?:runtime\/)?bin\//.test(path) ? 0o755 : 0o644)
  }
  const result = JSON.parse(run('npm', ['pack', '--ignore-scripts', '--pack-destination', output, '--json'],
    { cwd: stage, env: privateEnv }))
  assert.equal(result[0].filename, filename)
  const hash = checksum(dest)
  if (process.argv.includes('--verify')) {
    const expected = readFileSync('release/' + version + '.sha256', 'utf8').trim()
    assert.equal(hash + '  ' + filename, expected, 'the tarball differs from the reviewed candidate')
  }
  execFileSync(process.execPath, ['scripts/package-hygiene-check.js', dest], { stdio: 'inherit' })
  const dry = JSON.parse(run('npm', ['publish', archive, ...flags, '--dry-run', '--offline', '--json'],
    { cwd: process.cwd(), env: privateEnv }))
  assert.equal(dry.id, name + '@' + version)
  assert.equal(dry.integrity, 'sha512-' + createHash('sha512').update(readFileSync(dest)).digest('base64'))
  assert.equal(checksum(dest), hash)
  console.log('Offline npm dry run passed. Use ' + archive)
  console.log(hash + '  ' + filename)
} finally { clean(root) }
