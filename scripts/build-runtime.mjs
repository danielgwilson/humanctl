// Bundle the workspace packages. npm installs the external runtime dependencies.
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Building humanctl requires Node 24 or newer.')
const runtime = 'dist/runtime'
rmSync(runtime, { recursive: true, force: true })
mkdirSync(runtime, { recursive: true })
for (const bin of ['humanctl', 'humanctl-server']) {
  copyFileSync(`bin/${bin}.mjs`, `dist/bin/${bin}.mjs`)
  chmodSync(`dist/bin/${bin}.mjs`, 0o755)
}
await build({
  entryPoints: { cli: 'product/apps/cli/src/main.ts', server: 'product/apps/server/src/main.ts' },
  outdir: `${runtime}/bin`,
  outExtension: { '.js': '.mjs' },
  external: Object.keys(pkg.dependencies),
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  legalComments: 'inline',
})
copyFileSync('product/packages/db/schema.sql', `${runtime}/schema.sql`)
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'apps/web/vite.config.ts', '--outDir', resolve(runtime, 'web')], {
  cwd: 'product',
  stdio: 'inherit',
  env: { ...process.env, VITE_HUMANCTL_BUILD: pkg.version, VITE_HUMANCTL_BUILD_DATE: '' },
})
// Vite reports the dependencies included in its JavaScript. Include the
// component sources and generated CSS as well.
for (const [label, source] of [
  ['shadcn/ui', 'product/packages/ui/provenance/shadcn-4.13.0-base-nova/LICENSE.md'],
  ['Tailwind CSS', 'product/node_modules/tailwindcss/LICENSE'],
]) {
  appendFileSync(`${runtime}/web/licenses.txt`, '\n## ' + label + '\n\n' + readFileSync(source, 'utf8').trim() + '\n')
}
