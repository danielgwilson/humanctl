import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { verifyArchive, verifySource, waitForLatest } from './verify-published.mjs'

const version = '1.2.3'
const bytes = Buffer.from('reviewed tarball')
const reviewed = createHash('sha256').update(bytes).digest('hex') + '  humanctl-1.2.3.tgz\n'
const sha512 = createHash('sha512').update(bytes).digest()
const registry = 'https://registry.npmjs.org/'
const tarball = registry + 'humanctl/-/humanctl-1.2.3.tgz'
const integrity = 'sha512-' + sha512.toString('base64')
const predicateType = 'https://slsa.dev/provenance/v1'
const manifest = { version, dist: { integrity, tarball, attestations: { provenance: { predicateType } } } }
const installed = { version, resolved: tarball, integrity }
const commit = 'a'.repeat(40)
const repository = 'https://github.com/danielgwilson/humanctl'
const ref = 'refs/tags/v1.2.3'

function audit(workflow = {}) {
  const statement = {
    predicateType,
    subject: [{ name: 'pkg:npm/humanctl@' + version, digest: { sha512: sha512.toString('hex') } }],
    predicate: {
      buildDefinition: {
        externalParameters: { workflow: { repository, ref, path: '.github/workflows/publish.yml', ...workflow } },
        resolvedDependencies: [{ uri: 'git+' + repository + '@' + ref, digest: { gitCommit: commit } }],
      },
    },
  }
  const payload = Buffer.from(JSON.stringify(statement)).toString('base64')
  return { verified: [{
    location: 'node_modules/humanctl', name: 'humanctl', version, registry,
    attestationBundles: [{ predicateType, bundle: { dsseEnvelope: { payload } } }],
  }] }
}

test('waits through a stale latest tag and missing provenance before checking the archive', async () => {
  const reads = [{ version: '1.2.2' }, { version, dist: {} }, manifest]
  const waits = []
  assert.equal(await waitForLatest(version, () => reads.shift(), ms => waits.push(ms)), manifest)
  assert.deepEqual(waits, [20_000, 20_000])
  const digest = verifyArchive(bytes, reviewed, manifest, installed)
  verifySource(audit(), version, commit, digest)
})

test('fails when the tarball, checksum filename or installed integrity disagrees', () => {
  assert.throws(() => verifyArchive(Buffer.from('different bytes'), reviewed, manifest, installed), /checksum/)
  assert.throws(() => verifyArchive(bytes, reviewed.replace('1.2.3', '1.2.2'), manifest, installed), /filename/)
  assert.throws(() => verifyArchive(bytes, reviewed, manifest, { ...installed, integrity: 'wrong' }))
  assert.throws(() => verifyArchive(bytes, reviewed, manifest, { ...installed, resolved: 'file:local.tgz' }))
})

test('requires verified provenance for this archive, repository, tag, publish workflow and commit', () => {
  const digest = sha512.toString('hex')
  assert.throws(() => verifySource({ verified: [] }, version, commit, digest), /Missing verified/)
  assert.throws(() => verifySource(audit(), version, commit, 'other'), /downloaded archive/)
  for (const change of [{ ref: 'refs/heads/main' }, { repository: 'other' }, { path: '.github/workflows/ci.yml' }]) {
    assert.throws(() => verifySource(audit(change), version, commit, digest))
  }
  assert.throws(() => verifySource(audit(), version, 'b'.repeat(40), digest), /release commit/)
})
