// Runs after publication, with no write or publishing credentials. For a retry,
// run only the verify-published job or this script on the release checkout.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { clean, environment, folder, run, running, scratch } from './kit-fixture.mjs'

const registry = 'https://registry.npmjs.org/'
const repository = 'https://github.com/danielgwilson/humanctl'
const predicateType = 'https://slsa.dev/provenance/v1'
const json = path => JSON.parse(readFileSync(path, 'utf8'))

// An accepted publish can take several minutes to appear on the registry.
export async function waitForLatest(version, readLatest, pause = delay) {
  for (let attempt = 0; attempt <= 45; attempt++) {
    if (attempt) await pause(20_000)
    const manifest = readLatest()
    if (manifest.version === version && manifest.dist?.attestations?.provenance) return manifest
    if (attempt % 3 === 0) console.log('Waiting for npm latest and provenance for humanctl@' + version)
  }
  throw new Error('npm latest and provenance did not reach humanctl@' + version)
}

export function verifyArchive(bytes, reviewed, manifest, installed) {
  const { version, dist } = manifest
  const file = 'humanctl-' + version + '.tgz'
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  assert.equal(sha256 + '  ' + file, reviewed.trimEnd(), 'Unexpected release checksum or filename')
  const digest = createHash('sha512').update(bytes).digest()
  const tarball = registry + 'humanctl/-/' + file
  assert.equal(dist.tarball, tarball)
  assert.equal(dist.integrity, 'sha512-' + digest.toString('base64'))
  assert.equal(installed.version, version)
  assert.equal(installed.resolved, tarball)
  assert.equal(installed.integrity, dist.integrity)
  return digest.toString('hex')
}

// npm audit signatures verifies signatures and exposes the verified bundles
// with --include-attestations. Bind that result to this workflow and checkout.
export function verifySource(audit, version, commit, sha512) {
  const pkg = audit.verified.find(p => p.location === 'node_modules/humanctl'
    && p.name === 'humanctl' && p.version === version && p.registry === registry)
  const provenance = pkg?.attestationBundles?.find(a => a.predicateType === predicateType)
  assert.ok(provenance, 'Missing verified npm provenance for humanctl')
  const statement = JSON.parse(Buffer.from(provenance.bundle.dsseEnvelope.payload, 'base64'))
  assert.equal(statement.predicateType, predicateType)
  assert.ok(statement.subject.some(s => s.name === 'pkg:npm/humanctl@' + version && s.digest.sha512 === sha512),
    'Provenance does not cover the downloaded archive')
  const build = statement.predicate.buildDefinition
  const ref = 'refs/tags/v' + version
  assert.deepEqual(build.externalParameters.workflow, { repository, ref, path: '.github/workflows/publish.yml' })
  assert.ok(build.resolvedDependencies.some(d => d.uri === 'git+' + repository + '@' + ref && d.digest.gitCommit === commit),
    'Provenance does not match the release commit')
}

async function smoke(root, version, home) {
  const { launch, signIn, settle, snapshot } = await import('./kit-browser.mjs')
  const bin = join(root, 'node_modules/.bin')
  const cli = join(bin, 'humanctl')
  const opts = { cwd: folder(root, 'workspace'), env: environment(home, bin) }
  assert.equal(JSON.parse(run(cli, ['--version'], opts)).version, version)
  const server = running(cli, ['start', '--json', '--port', '0', '--name', 'Robin', '--machine', 'studio'], opts)
  let web
  try {
    const boot = JSON.parse(await server.next())
    assert.match(boot.listening, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.ok(boot.open.startsWith(boot.listening + '/open#'))
    const title = 'Workshop agenda available'
    run(cli, ['post', title, '--id', 'workshop'], opts)
    web = await launch()
    const page = await web.openPage(boot.listening)
    await signIn(page, boot.open)
    await page.getByText(title, { exact: true }).first().waitFor()
    await settle(page)
    await snapshot(page, 'registry-install')
    await web.check('registry-install')
  } finally {
    await Promise.all([web?.close(), server.stop()])
  }
}

async function main() {
  const { version } = json('package.json')
  assert.match(version, /^\d+\.\d+\.\d+$/)
  const commit = run('git', ['rev-parse', 'HEAD'])
  if (process.env.GITHUB_ACTIONS) {
    assert.equal(process.env.GITHUB_SHA, commit)
    assert.equal(process.env.GITHUB_REF, 'refs/tags/v' + version)
  }
  const reviewed = readFileSync('release/' + version + '.sha256', 'utf8')
  const root = scratch('published')
  try {
    const home = folder(root, 'home')
    const env = { ...environment(home), PATH: process.env.PATH, npm_config_registry: registry, npm_config_ignore_scripts: 'true' }
    const npm = (...args) => run('npm', args, { cwd: root, env })
    const spec = 'humanctl@' + version
    writeFileSync(join(root, 'package.json'), '{"private":true}')
    const latest = () => JSON.parse(npm('view', '--prefer-online', '--json', 'humanctl@latest'))
    const manifest = await waitForLatest(version, latest)
    npm('pack', '--ignore-scripts', spec)
    const bytes = readFileSync(join(root, 'humanctl-' + version + '.tgz'))
    npm('install', '--ignore-scripts', '--no-audit', '--no-fund', spec)
    const installed = json(join(root, 'package-lock.json')).packages['node_modules/humanctl']
    const sha512 = verifyArchive(bytes, reviewed, manifest, installed)
    const audit = JSON.parse(npm('audit', 'signatures', '--json', '--include-attestations'))
    verifySource(audit, version, commit, sha512)
    console.log('Verified npm archive, signatures and source', spec, commit, reviewed.trimEnd())
    await smoke(root, version, home)
    assert.equal(latest().version, version)
    console.log('Verified installed CLI, server and Feed in a fresh browser for', spec)
  } finally {
    clean(root)
  }
}

if (import.meta.main) await main()
