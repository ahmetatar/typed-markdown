// Package suite, npm side (SPEC.md 8, 9.2): the tarball `npm pack` makes holds exactly the files below, and
// installed into an empty project with no network it gives the tmd executable, both entries and their types. The
// project's config imports the combinators from 'typed-markdown', the form a consumer with the package installed
// writes. `npm test` builds dist/ first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(import.meta.dirname, '..', '..')
const dir = mkdtempSync(join(tmpdir(), 'tmd-pack-'))
process.on('exit', () => rmSync(dir, { recursive: true }))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

/** @param {string} cmd @param {string[]} args @param {string} cwd @param {string} [input] */
const run = (cmd, args, cwd, input) => spawnSync(cmd, args, { cwd, input, encoding: 'utf8' })

const packed = run(npm, ['pack', '--ignore-scripts', '--json', '--pack-destination', dir], root)
assert.equal(packed.status, 0, packed.stderr)
const [info] = JSON.parse(packed.stdout)
const app = join(dir, 'app')
const files = {
  'package.json': '{ "name": "app", "private": true, "type": "module" }\n',
  'typed-markdown.config.js': [
    "import { doc, text, sections, fields, token } from 'typed-markdown'",
    '',
    'export default {',
    "  kinds: { note: { match: 'notes/*.md', schema: doc({ title: text(), sections: sections({ Details: fields({ Owner: token() }) }) }) } },",
    '}',
    '',
  ].join('\n'),
  'notes/a.md': '# A\n\n## Details\n\n- **Owner:** `ana`\n',
  'notes/b.md': '# B\n\n## Details\n\n- **Owner:** ana\n',
  'app.ts': [
    "import { read, doc, text } from 'typed-markdown'",
    "import { checkProject } from 'typed-markdown/project'",
    "const r = read('# A\\n', doc({ title: text() }))",
    'const n: number = r.errors.length',
    "const code: string | undefined = r.errors[0]?.code",
    'export { n, code, checkProject }',
    '',
  ].join('\n'),
}
for (const [f, text] of Object.entries(files)) {
  mkdirSync(join(app, f, '..'), { recursive: true })
  writeFileSync(join(app, f), text)
}
const installed = run(npm, ['install', '--offline', '--no-audit', '--no-fund', join(dir, info.filename)], app)
assert.equal(installed.status, 0, installed.stderr)
const tmd = join(app, 'node_modules', '.bin', 'tmd')

test('pack: the tarball holds exactly the package files', () => {
  const types = ['bin', 'card', 'cli', 'diagnostics', 'edit', 'index', 'parse', 'print', 'project', 'read', 'source', 'style']
  const schema = ['blocks', 'core', 'index', 'structure', 'values']
  /** @type {[string, string[]][]} */
  const examples = [
    ['adr', ['0001-store-orders-in-memory.md', '0002-store-orders-in-postgresql.md']],
    ['rfc', ['retry-failed-webhooks.md']],
    ['runbook', ['orders-api-5xx.md']],
  ]
  const features = ['PLAN.md', 'create-order/spec.md', 'orders/progress.md', 'orders/spec.md', 'orders/tasks.md']
  const want = [
    'CHANGELOG.md',
    'LICENSE',
    'agent/SKILL.md',
    'agent/claude-plugin/.claude-plugin/plugin.json',
    'agent/claude-plugin/hooks/hooks.json',
    'agent/claude-plugin/skills/typed-markdown/SKILL.md',
    ...examples.flatMap(([name, docs]) => [`examples/${name}/schema.js`, ...docs.map((d) => `examples/${name}/${d}`)]),
    ...features.map((d) => `examples/features/${d}`),
    ...['plan', 'progress', 'spec', 'tasks'].map((s) => `examples/features/schemas/${s}.js`),
    'README.md',
    'dist/LICENSES.md',
    'dist/cli.mjs',
    'dist/project.mjs',
    'dist/typed-markdown.mjs',
    ...types.map((t) => `dist/types/${t}.d.ts`),
    ...schema.map((t) => `dist/types/schema/${t}.d.ts`),
    'dist/types/vendor/LICENSES.md',
    'dist/types/vendor/mdast.d.ts',
    'dist/types/vendor/unist.d.ts',
    'docs/errors.md',
    'package.json',
    ...types.map((t) => `src/${t}.js`),
    ...schema.map((t) => `src/schema/${t}.js`),
    'src/vendor/LICENSES.md',
    'src/vendor/mdast.js',
  ]
  assert.deepEqual(info.files.map((/** @type {{ path: string }} */ f) => f.path).sort(), want.sort())
})

test('pack: package.json needs no correction from npm (npm publish drops a bin it has to correct)', () => {
  const fix = join(dir, 'fix')
  mkdirSync(fix)
  const pkg = readFileSync(join(root, 'package.json'), 'utf8')
  writeFileSync(join(fix, 'package.json'), pkg)
  const r = run(npm, ['pkg', 'fix'], fix)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readFileSync(join(fix, 'package.json'), 'utf8'), pkg)
})

test('pack: the installed tmd checks a project whose config imports typed-markdown', () => {
  const clean = run(tmd, ['check', 'notes/a.md'], app)
  assert.deepEqual([clean.status, clean.stdout, clean.stderr], [0, '', ''])
  const r = run(tmd, ['check', '--json'], app)
  assert.equal(r.status, 1)
  const errors = JSON.parse(r.stdout).errors.map((/** @type {any} */ e) => [e.file, e.code, e.range.start.line, e.range.start.column])
  assert.deepEqual(errors, [['notes/b.md', 'missing-token', 5, 14]])
})

test('pack: the installed tmd hook reads the payload from stdin', () => {
  const payload = JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: join(app, 'notes/b.md') } })
  const r = run(tmd, ['hook'], dir, payload)
  assert.equal(r.status, 2)
  assert.match(r.stderr, /^typed-markdown: notes\/b\.md does not read cleanly against its schema\nnotes\/b\.md:5:14 missing-token /)
})

test('pack: an example schema copied from the installed package checks its documents with the installed tmd', () => {
  const pkgDir = join(app, 'node_modules', 'typed-markdown', 'examples', 'adr')
  const adrs = join(app, 'adrs')
  mkdirSync(adrs)
  for (const f of readdirSync(pkgDir)) copyFileSync(join(pkgDir, f), join(adrs, f))
  writeFileSync(
    join(adrs, 'typed-markdown.config.js'),
    "import adr from './schema.js'\n\nexport default (c) => ({ kinds: { adr: { match: '*.md', schema: adr(c) } } })\n",
  )
  const clean = run(tmd, ['check'], adrs)
  assert.deepEqual([clean.status, clean.stdout, clean.stderr], [0, '', ''])
  rmSync(join(adrs, '0001-store-orders-in-memory.md'))
  const r = run(tmd, ['check'], adrs)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^0002-store-orders-in-postgresql\.md:8:19 missing-path /)
})

test('pack: both entries import from the installed package', async () => {
  const url = (/** @type {string} */ p) => pathToFileURL(join(app, 'node_modules', 'typed-markdown', p)).href
  const lib = await import(url('src/index.js'))
  const project = await import(url('src/project.js'))
  const pkg = JSON.parse(readFileSync(join(app, 'node_modules', 'typed-markdown', 'package.json'), 'utf8'))
  assert.deepEqual(pkg.exports['.'], { types: './dist/types/index.d.ts', default: './src/index.js' })
  assert.deepEqual(pkg.exports['./project'], { types: './dist/types/project.d.ts', default: './src/project.js' })
  assert.equal(typeof lib.read, 'function')
  assert.equal(typeof project.checkProject, 'function')
  const config = (await import(pathToFileURL(join(app, 'typed-markdown.config.js')).href)).default
  assert.deepEqual(
    project.checkProject(config, app).map((/** @type {any} */ e) => e.code),
    ['missing-token'],
  )
})

test('pack: the types check with no @types installed and skipLibCheck off', () => {
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
  const args = ['--noEmit', '--strict', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--target', 'es2022']
  const r = run(process.execPath, [tsc, ...args, '--skipLibCheck', 'false', '--types', '', 'app.ts'], app)
  assert.equal(r.stdout + r.stderr, '')
  assert.equal(r.status, 0)
})
