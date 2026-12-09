// Package suite (IMPLEMENTATION.md 7.2): the built bundle works alone, in an empty directory with no node_modules,
// and passes the same suites as src/. `npm test` builds dist/ first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sourceSuite } from '../cases/source.cases.js'
import { parseSuite } from '../cases/parse.cases.js'
import { fixtureSuite } from '../cases/fixtures.cases.js'
import { readSuite } from '../cases/read.cases.js'
import { writeSuite } from '../cases/write.cases.js'

const root = join(import.meta.dirname, '..', '..')
const dir = mkdtempSync(join(tmpdir(), 'tmd-dist-'))
copyFileSync(join(root, 'dist/typed-markdown.mjs'), join(dir, 'typed-markdown.mjs'))
const api = await import(pathToFileURL(join(dir, 'typed-markdown.mjs')).href)
rmSync(dir, { recursive: true })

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
