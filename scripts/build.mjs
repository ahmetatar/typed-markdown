// Builds dist/typed-markdown.mjs (library + parser in one file, for vendoring) and copies the bundled licenses.
// dist/cli.mjs and dist/index.d.ts are added with the CLI (phase 5) and the release (phase 8).
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, statSync } from 'node:fs'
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
copyFileSync(join(root, 'src/vendor/LICENSES.md'), join(root, 'dist/LICENSES.md'))
if (!process.argv.includes('--quiet')) console.log(`dist/typed-markdown.mjs: ${statSync(out).size} bytes`)
