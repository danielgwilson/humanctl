import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { checksum, clean, environment, folder, run, scratch } from './kit-fixture.mjs'

const script = join(import.meta.dirname, 'prepare-release.mjs')
const target = '1.0.1'
const digest = 'release/' + target + '.sha256'
const archive = 'output/humanctl-' + target + '.tgz'
const schema = 'product/packages/api/openapi.json'
const notes = 'release/' + target + '.md'
const changelog = 'src/app/(site)/changelog/page.tsx'

function fixture(t) {
  const root = scratch('prepare')
  t.after(() => clean(root))
  const cwd = folder(root, 'checkout')
  const env = { ...environment(folder(root, 'home')), PATH: process.env.PATH, npm_config_offline: 'true' }
  const git = (...args) => run('git', args, { cwd, env })
  const save = (file, body) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), typeof body === 'string' ? body : JSON.stringify(body, null, 2))
  }
  const commit = () => {
    git('add', '.')
    git('commit', '-qm', 'Reviewed synthetic files')
  }
  const command = (...args) => {
    const result = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8', timeout: 30_000 })
    assert.ifError(result.error)
    return result
  }
  const read = file => readFileSync(join(cwd, file), 'utf8')
  const exists = file => existsSync(join(cwd, file))
  const pkg = { name: 'humanctl', version: '1.0.0' }
  save('package.json', { ...pkg, scripts: {
    version: 'exit 1',
    'build:lib': 'node -e "process.exit(0)"',
    'publish:check': 'node pack.cjs',
  } })
  save('package-lock.json', { ...pkg, lockfileVersion: 3, packages: { '': pkg } })
  save('.gitignore', 'output/\n')
  save('pack.cjs', "const fs=require('node:fs'); fs.mkdirSync('output',{recursive:true}); fs.writeFileSync('" + archive + "', 'reviewed bytes')")
  save('product/package.json', { private: true, workspaces: ['packages/*'] })
  save('product/packages/api/package.json', { name: '@humanctl/api', scripts: { openapi: 'node emit.cjs' } })
  save('product/packages/api/src/version.ts', "export const CLI_VERSION = '1.0.0';\n")
  save('product/packages/api/emit.cjs', 'const fs=require("node:fs"); const version=fs.readFileSync("src/version.ts","utf8").split("\\x27")[1]; fs.writeFileSync("openapi.json",JSON.stringify({info:{version}}))')
  save(schema, { info: { version: pkg.version } })
  save('README.md', './humanctl-1.0.0.tgz')
  save('docs/upgrading.md', 'npm install -g humanctl@1.0.0\nnpm install humanctl@1.0.0\nnpm install humanctl@0.8.0\n')
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Release Fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  commit()
  git('remote', 'add', 'origin', '.')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  git('switch', '-q', '-c', 'candidate')
  save(notes, 'Keep edits after reopening.')
  save(changelog, '1.0.1 keeps edits after reopening.')
  commit()
  return { cwd, git, save, read, exists, commit, command }
}

test('prepare updates only current versions and record seals a matching rebuild once', t => {
  const { cwd, command, git, save, read, exists, commit } = fixture(t)
  const original = git('rev-parse', 'HEAD')
  const prepared = command('prepare', target)
  assert.equal(prepared.status, 0, prepared.stderr)
  assert.equal(git('rev-parse', 'HEAD'), original)
  assert.equal(git('tag'), '')
  assert.equal(git('diff', '--cached', '--name-only'), '')
  assert.equal(JSON.parse(read('package.json')).version, target)
  assert.equal(JSON.parse(read('package-lock.json')).packages[''].version, target)
  assert.equal(JSON.parse(read(schema)).info.version, target)
  assert.equal(read('README.md'), './humanctl-1.0.1.tgz')
  assert.equal(read('docs/upgrading.md'), 'npm install -g humanctl@1.0.1\nnpm install humanctl@1.0.1\nnpm install humanctl@0.8.0\n')
  commit()
  assert.match(command('record', target, '0'.repeat(64)).stderr, /Rebuilt archive differs/)
  assert.ok(!exists(digest))
  const approved = checksum(join(cwd, archive))
  const recorded = command('record', target, approved)
  assert.equal(recorded.status, 0, recorded.stderr)
  assert.equal(read(digest), approved + '  humanctl-1.0.1.tgz\n')
  save(digest, 'do not replace')
  assert.match(command('record', target, approved).stderr, /already exists/)
  assert.equal(read(digest), 'do not replace')
})

test('rejects unreviewed changes, old versions, main, a stale base or a reserved tag', t => {
  const { command, git, save, read, commit } = fixture(t)
  const attempt = (reason, version = target) => assert.match(command('prepare', version).stderr, reason)
  for (const version of ['v1.0.1', '1.0.1-beta', '1.0.1+build', '1.0.01']) attempt(/stable/, version)
  attempt(/newer/, '1.0.0')
  git('switch', '-q', 'main')
  attempt(/release branch/)
  git('switch', '-q', 'candidate')
  save(notes, '')
  attempt(/clean branch/)
  commit()
  attempt(/release notes/)
  save(notes, 'Reviewed')
  save(changelog, '1.0.10 makes new cards')
  commit()
  attempt(/changelog/)
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  attempt(/Remote main/)
  git('update-ref', 'refs/remotes/origin/main', 'main')
  git('tag', 'v' + target)
  attempt(/already exists/)
  assert.equal(JSON.parse(read('package.json')).version, '1.0.0')
})
