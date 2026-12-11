// Package suite (SPEC.md 9.2): the built bundle works alone, in an empty directory with no node_modules,
// and passes the same suites as src/. `npm test` builds dist/ first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sourceSuite } from '../cases/source.cases.js'
import { parseSuite } from '../cases/parse.cases.js'
import { fixtureSuite } from '../cases/fixtures.cases.js'
import { readSuite } from '../cases/read.cases.js'
import { writeSuite } from '../cases/write.cases.js'
import { PROJECTS, cliSuite, reduceProjectError } from '../cases/cli.cases.js'
import { spawnSync } from 'node:child_process'

const root = join(import.meta.dirname, '..', '..')
const dir = mkdtempSync(join(tmpdir(), 'tmd-dist-'))
copyFileSync(join(root, 'dist/typed-markdown.mjs'), join(dir, 'typed-markdown.mjs'))
copyFileSync(join(root, 'dist/cli.mjs'), join(dir, 'cli.mjs'))
copyFileSync(join(root, 'dist/project.mjs'), join(dir, 'project.mjs'))
const api = await import(pathToFileURL(join(dir, 'typed-markdown.mjs')).href)
const projectApi = await import(pathToFileURL(join(dir, 'project.mjs')).href)
process.on('exit', () => rmSync(dir, { recursive: true }))

test('dist: package.json has no runtime dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.peerDependencies, undefined)
  assert.equal(pkg.optionalDependencies, undefined)
})

test('dist: the bundle imports nothing', () => {
  // JSDoc block comments are removed first: they hold type imports such as import('unist').
  const code = readFileSync(join(root, 'dist/typed-markdown.mjs'), 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(code, /^\s*import[\s{*'"]|\bimport\s*\(|\brequire\s*\(/m)
})

test('dist: the CLI bundle imports only node: built-ins', () => {
  const code = readFileSync(join(root, 'dist/cli.mjs'), 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '')
  const specifiers = [...code.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
  assert.ok(specifiers.length > 0)
  for (const s of specifiers) assert.match(s, /^node:/, s)
  assert.doesNotMatch(code, /\brequire\s*\(/)
  assert.match(code, /^#!\/usr\/bin\/env node\n/)
})

test('dist: the project bundle imports only node: built-ins and exports the library and the project layer', () => {
  const code = readFileSync(join(root, 'dist/project.mjs'), 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '')
  const specifiers = [...code.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
  assert.ok(specifiers.length > 0)
  for (const s of specifiers) assert.match(s, /^node:/, s)
  assert.doesNotMatch(code, /\brequire\s*\(/)
  const names = [...Object.keys(api), 'CONFIG_NAME', 'CONFIG_NAMES', 'ConfigError', 'Project', 'checkProject', 'findConfig',
    'globToRegExp', 'listFiles', 'loadConfig', 'normalizeConfig', 'projectFiles'].sort()
  assert.deepEqual(Object.keys(projectApi).sort(), names)
})

for (const name of readdirSync(PROJECTS).sort()) {
  test(`dist project fixture ${name}: checkProject from the project bundle reports exactly the expected errors`, async () => {
    const at = join(PROJECTS, name)
    const { project: p } = await projectApi.loadConfig(join(at, projectApi.CONFIG_NAME))
    const expected = JSON.parse(readFileSync(join(at, 'expected.json'), 'utf8'))
    assert.deepEqual(projectApi.checkProject(p, at).map(reduceProjectError), expected.errors)
  })
}

test('dist: the bundle ships the third-party licenses', () => {
  assert.equal(
    readFileSync(join(root, 'dist/LICENSES.md'), 'utf8'),
    readFileSync(join(root, 'src/vendor/LICENSES.md'), 'utf8'),
  )
})

sourceSuite(api, (name, fn) => test(`dist ${name}`, fn))
parseSuite(api, (name, fn) => test(`dist ${name}`, fn))
fixtureSuite(api, (name, opts, fn) => test(`dist ${name}`, opts, fn))
readSuite(api, (name, fn) => test(`dist ${name}`, fn))
writeSuite(api, (name, fn) => test(`dist ${name}`, fn))
cliSuite(
  async (args, cwd, input = '') => {
    const r = spawnSync(process.execPath, [join(dir, 'cli.mjs'), ...args], { cwd, input, encoding: 'utf8' })
    return { code: /** @type {number} */ (r.status), out: r.stdout, err: r.stderr }
  },
  api,
  (name, fn) => test(`dist ${name}`, fn),
)
