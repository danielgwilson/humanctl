// Maintainer commands only. npm updates the manifests without committing or tagging.
// The separate record step takes the digest from an independent package review.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import semver from 'semver'
import { checksum, run } from './kit-fixture.mjs'

const git = (...args) => run('git', args)
const npm = (...args) => execFileSync('npm', args, { stdio: 'inherit' })
const read = file => readFileSync(file, 'utf8')
const json = file => JSON.parse(read(file))
const api = 'product/packages/api'
const source = api + '/src/version.ts'
const schema = api + '/openapi.json'
const changelog = 'src/app/(site)/changelog/page.tsx'

function checkout(version) {
  const branch = git('branch', '--show-current')
  assert.ok(branch && branch !== 'main', 'Use a release branch')
  assert.ok(!git('status', '--porcelain'), 'Commit your reviewed changes on a clean branch first')
  const base = git('rev-parse', 'refs/remotes/origin/main')
  const refs = git('ls-remote', '--refs', 'origin', 'refs/heads/main', 'refs/tags/v' + version)
  assert.equal(refs, base + '\trefs/heads/main', 'Remote main changed or that tag already exists')
  assert.equal(git('merge-base', 'HEAD', base), base, 'Bring the release branch up to date with main')
  const previous = JSON.parse(git('show', base + ':package.json')).version
  assert.ok(semver.gt(version, previous), 'The version must be newer than main')
  assert.ok(read('release/' + version + '.md').trim(), 'Write the release notes')
  assert.match(read(changelog), new RegExp('(?<![.0-9])' + RegExp.escape(version) + '(?![.0-9])'),
    'Add the version to the changelog')
  return { previous, head: git('rev-parse', 'HEAD') }
}

function assertVersions(version) {
  const pkg = json('package.json')
  assert.equal(pkg.name, 'humanctl')
  const lock = json('package-lock.json')
  for (const actual of [pkg.version, lock.version, lock.packages[''].version, json(schema).info.version]) {
    assert.equal(actual, version, 'The package, lockfile and OpenAPI versions must agree')
  }
}

function edits(current, next) {
  const parts = [
    [source, "export const CLI_VERSION = '" + current + "';"],
    ['README.md', './humanctl-' + current + '.tgz'],
    ['docs/upgrading.md', 'npm install -g humanctl@' + current],
    ['docs/upgrading.md', 'npm install humanctl@' + current],
  ]
  const changes = new Map()
  for (const [file, before] of parts) {
    const value = changes.get(file) ?? read(file)
    assert.equal(value.split(before).length, 2, 'Expected one current version in ' + file + ' for ' + before)
    changes.set(file, value.replace(before, before.replace(current, next)))
  }
  return changes
}

function main([action, version, reviewed, ...rest]) {
  assert.ok(!rest.length && ((action === 'prepare' && reviewed === undefined)
    || (action === 'record' && /^[0-9a-f]{64}$/.test(reviewed))),
  'Usage: node scripts/prepare-release.mjs prepare VERSION | record VERSION SHA256')
  assert.ok(version && semver.valid(version) === version && !semver.prerelease(version), 'Supply a stable x.y.z version')
  const digest = 'release/' + version + '.sha256'
  assert.ok(!existsSync(digest), 'A checksum already exists. Run npm run publish:check -- --verify instead.')
  const { previous, head } = checkout(version)
  const current = action === 'prepare' ? previous : version
  assertVersions(current)
  const files = edits(current, version)
  if (action === 'prepare') {
    npm('version', version, '--no-git-tag-version', '--ignore-scripts')
    for (const [file, body] of files) writeFileSync(file, body)
    npm('--prefix', 'product', 'run', 'openapi', '-w', '@humanctl/api')
    assertVersions(version)
    console.log('Review the diff, then follow the package checks in docs/releasing.md.')
    return
  }

  const archive = 'humanctl-' + version + '.tgz'
  const path = 'output/' + archive
  if (existsSync(path)) {
    assert.ok(lstatSync(path).isFile())
    assert.equal(checksum(path), reviewed, 'Existing archive differs from the reviewed package')
  }
  npm('run', 'build:lib')
  npm('run', 'publish:check')
  assert.equal(checkout(version).head, head, 'The checkout changed during the rebuild')
  assert.equal(checksum(path), reviewed, 'Rebuilt archive differs from the reviewed package')
  writeFileSync(digest, reviewed + '  ' + archive + '\n', { flag: 'wx' })
  console.log('Recorded ' + digest + '. Run npm run publish:check -- --verify.')
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
