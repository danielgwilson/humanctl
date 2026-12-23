#!/usr/bin/env node
'use strict'

// Check the archive that is about to ship, including the contents behind
// npm's directory entries. A new shipped file requires a deliberate review.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { DENIED_TEXT_PATTERNS, matchesPattern } = require('./leak-patterns.js')
const pkg = require('../package.json')

const declarations = [
  '.agents/skills/humanctl/SKILL.md',
  '.agents/skills/humanctl/agents/openai.yaml',
  'bin/telemetry.mjs',
  'bin/update.mjs',
  'dist/bin/humanctl.mjs',
  'dist/bin/humanctl-server.mjs',
  'dist/bin/files.js',
  'dist/lib/commands.js',
  'dist/lib/pulse.js',
  'dist/runtime',
  'examples',
  'docs/readme-banner.png',
  'README.md',
  'LICENSE',
]
const expected = [
  ...declarations.filter(p => p !== 'dist/runtime' && p !== 'examples'),
  'package.json', 'examples/board.json', 'examples/demo.mjs', 'examples/work.mjs',
  'dist/runtime/bin/cli.mjs', 'dist/runtime/bin/server.mjs', 'dist/runtime/schema.sql',
  ...['apple-touch-icon.png', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'index.html', 'licenses.txt',
    'manifest.webmanifest', 'assets/board-HASH.js', 'assets/index-HASH.js', 'assets/index-HASH.css']
    .map(f => 'dist/runtime/web/' + f),
].sort()

function checkArchive(tarball, dir) {
  const list = flags => execFileSync('tar', [flags, tarball], { encoding: 'utf8' }).trimEnd().split('\n')
  const raw = list('-tzf')
  assert.ok(raw.every(name => name.startsWith('package/')), 'unexpected archive root')
  assert.ok(list('-tvzf').every(line => line.startsWith('-')), 'archive includes a link or special file')
  const names = raw.map(name => name.slice(8))
  const normal = names.map(p => p.replace(/^(dist\/runtime\/web\/assets\/(?:board|index))-[\w-]{8}\.(js|css)$/, '$1-HASH.$2'))
  assert.deepEqual(normal.sort(), expected, 'unexpected archive contents')
  execFileSync('tar', ['-xzf', tarball, '-C', dir])
  for (const file of names) {
    const buf = fs.readFileSync(path.join(dir, 'package', file))
    const original = fs.readFileSync(file)
    if (!buf.equals(original)) throw new Error('archive differs from local build at ' + file)
    if (file.endsWith('.png')) continue
    assert.equal(buf.includes(0), false, 'unexpected binary ' + file)
    const content = buf.toString('utf8')
    for (const rule of DENIED_TEXT_PATTERNS) {
      if (matchesPattern(rule, content)) throw new Error('archive contains ' + rule.label + ' at ' + file)
    }
    if (/\.m?js$/.test(file)) execFileSync(process.execPath, ['--check', path.join(dir, 'package', file)])
  }
  return names.length
}

async function main() {
  const { checksum, clean, install, scratch } = await import('./kit-fixture.mjs')
  process.chdir(path.join(__dirname, '..'))
  assert.deepEqual(pkg.files, declarations)
  assert.deepEqual(pkg.bin, { humanctl: 'dist/bin/humanctl.mjs', 'humanctl-server': 'dist/bin/humanctl-server.mjs' })
  assert.equal(pkg.scripts.postinstall, 'node bin/telemetry.mjs')
  assert.ok(!pkg.main && !pkg.scripts.install && !pkg.scripts.preinstall)
  execFileSync(process.execPath, ['scripts/leak-scan.mjs', '--repo'], { stdio: 'inherit' })
  const dir = scratch('pack')
  let kit
  try {
    let tarball = process.argv[2]
    if (!tarball) {
      const env = { ...process.env }
      delete env.npm_config_dry_run
      delete env.NPM_CONFIG_DRY_RUN
      const pack = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', dir], { env, encoding: 'utf8' })
      tarball = path.join(dir, JSON.parse(pack)[0].filename)
    }
    const n = checkArchive(path.resolve(tarball), dir)
    kit = install(tarball, dir)
    assert.match(kit.command('--help'), /humanctl start/)
    assert.equal(kit.json('version').version, pkg.version)
    assert.match(kit.command('files', '--help'), /Usage:/)
    kit.command('files', 'init', kit.cwd)
    assert.ok(kit.json('files', 'status', kit.cwd))
    kit.command('files', 'note', '--level', 'fyi', 'package smoke')
    assert.ok(fs.existsSync(path.join(kit.home, '.humanctl/notes.jsonl')))
    const s = await kit.start('--port', '0', '--name', 'Robin', '--machine', 'studio')
    assert.equal((await fetch(s.listening + '/api/me')).status, 401)
    assert.deepEqual(kit.json('feed', 'list').items, [])
    assert.equal(kit.json('doctor').ok, true)
    console.log(`Package passed. ${n} files checked byte for byte, installed in ${kit.ms} ms. Feed and file workspace smoke tests passed. SHA-256 ${checksum(tarball)}`)
  } finally {
    await kit?.stop()
    clean(dir)
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
