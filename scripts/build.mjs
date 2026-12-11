// Builds dist/typed-markdown.mjs (library + parser in one file, for vendoring; imports nothing), dist/project.mjs (the
// library and the project layer in one file, for vendoring; imports only node: built-ins), dist/cli.mjs (the tmd
// CLI with the library and the project layer; imports only node: built-ins), the declarations in dist/types/ for the
// npm package (whose code is src/ itself), and copies the bundled licenses.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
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
const project = join(root, 'dist/project.mjs')
await build({
  stdin: { contents: "export * from './index.js'\nexport * from './project.js'\n", resolveDir: join(root, 'src'), loader: 'js' },
  outfile: project,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  legalComments: 'none',
  banner: { js: '// typed-markdown with its project layer. Bundled third-party licenses: LICENSES.md' },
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
rmSync(join(root, 'dist/types'), { recursive: true, force: true })
const tsc = spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.build.json')], { stdio: 'inherit' })
if (tsc.status !== 0) throw new Error('tsc: declarations failed')
vendorTypes(join(root, 'dist/types'))
if (!process.argv.includes('--quiet')) {
  console.log(`dist/typed-markdown.mjs: ${statSync(out).size} bytes`)
  console.log(`dist/project.mjs: ${statSync(project).size} bytes`)
  console.log(`dist/cli.mjs: ${statSync(cli).size} bytes`)
}

/**
 * The declarations name mdast's types (parse returns an mdast tree). They are copied from @types/mdast and
 * @types/unist into dist/types/vendor/, and the imports are pointed there, so the package needs no dependency for
 * its types either.
 * @param {string} types
 */
function vendorTypes(types) {
  const vendor = join(types, 'vendor')
  mkdirSync(vendor)
  let licenses = '# Bundled type declarations\n'
  for (const name of ['mdast', 'unist']) {
    const pkg = join(root, 'node_modules/@types', name)
    const text = readFileSync(join(pkg, 'index.d.ts'), 'utf8').replace(/from "unist";/g, 'from "./unist.js";')
    writeFileSync(join(vendor, `${name}.d.ts`), text)
    const { version, license } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
    licenses += `\n## @types/${name}@${version} (${license})\n\n${readFileSync(join(pkg, 'LICENSE'), 'utf8').trim()}\n`
  }
  writeFileSync(join(vendor, 'LICENSES.md'), licenses)
  /** @param {string} dir */
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, e.name)
      if (e.isDirectory()) {
        if (file !== vendor) walk(file)
        continue
      }
      let to = relative(dir, join(vendor, 'mdast.js')).split('\\').join('/')
      if (!to.startsWith('.')) to = './' + to
      const text = readFileSync(file, 'utf8')
      const out = text.replace(/import\((['"])mdast\1\)/g, `import('${to}')`)
      if (out !== text) writeFileSync(file, out)
    }
  }
  walk(types)
}
