// Builds dist/typed-markdown.mjs (library + parser in one file, for vendoring; imports nothing), dist/cli.mjs (the tmd
// CLI with the library and the project layer; imports only node: built-ins) and copies the bundled licenses.
// dist/index.d.ts is added with the release (phase 8).
import { build } from 'esbuild'
import { chmodSync, copyFileSync, mkdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'dist'), { recursive: true })
const out = join(root, 'dist/typed-markdown.mjs')

await build({
  entryPoints: [join(root, 'src/index.js')],
  outfile: out,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'node20',
  legalComments: 'none',
  banner: { js: '// typed-markdown. Bundled third-party licenses: LICENSES.md' },
  logLevel: 'warning',
})
const cli = join(root, 'dist/cli.mjs')
await build({
  entryPoints: [join(root, 'src/bin.js')],
  outfile: cli,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  legalComments: 'none',
  banner: { js: '// typed-markdown CLI. Bundled third-party licenses: LICENSES.md' },
  logLevel: 'warning',
})
chmodSync(cli, 0o755)
copyFileSync(join(root, 'src/vendor/LICENSES.md'), join(root, 'dist/LICENSES.md'))
if (!process.argv.includes('--quiet')) {
  console.log(`dist/typed-markdown.mjs: ${statSync(out).size} bytes`)
  console.log(`dist/cli.mjs: ${statSync(cli).size} bytes`)
}
