// Fixture suite (IMPLEMENTATION.md 7.2): matrix rows, regressions, combinator rules and real documents, shared by
// test/unit (against src/) and test/dist (against the bundle). Each fixture is test/fixtures/<area>/<ID>-<name>.md
// with an .expected.json written by hand from the rules; real documents name their file in examples/ instead.
// test/meta/fixtures.test.js checks the fixture files alone.

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, basename, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

export const ROOT = join(import.meta.dirname, '..', '..')
export const FIXTURES = join(ROOT, 'test', 'fixtures')
export const EXAMPLES = join(ROOT, 'examples')

/** The closed combinator set (IMPLEMENTATION.md section 5). */
export const COMBINATORS = [
  'doc', 'heading', 'section', 'sections', 'repeat', 'fields', 'inline', 'token', 'tokens', 'oneOf', 'command',
  'path', 'paths', 'ref', 'refs', 'text', 'prose', 'list', 'checklist', 'steps', 'table', 'code',
]
export const MODIFIERS = ['optional', 'none']

/**
 * A schema module's view of the library: `export default (c) => c.doc(…)`, typed as the combinator set.
 * @typedef {typeof import('../../src/schema/index.js')} Combinators
 *
 * @typedef {{ line: number, column: number }} LineCol
 * @typedef {{ replacement: string, start?: LineCol, end?: LineCol }} ExpectedFix
 * @typedef {{ code: string, path: string, start: LineCol, end: LineCol, fix?: ExpectedFix }} ExpectedError
 * @typedef {object} Expected
 * @property {'deviant' | 'canonical'} side
 * @property {string} schema   a name from schemaNames()
 * @property {string} [file]   real documents: path from the repository root
 * @property {unknown} [value]
 * @property {ExpectedError[]} [errors]
 *
 * @typedef {object} Fixture
 * @property {string} id        M-xx, R-xx, D-<name> or C-<combinator>
 * @property {string} name      file name without extension, e.g. M-11-colon-outside
 * @property {string} area
 * @property {string} mdPath
 * @property {string} expectedPath
 * @property {Expected} expected
 */

/** @returns {Fixture[]} */
export function loadFixtures() {
  /** @type {Fixture[]} */
  const out = []
  for (const area of readdirSync(FIXTURES).sort()) {
    if (area === 'schemas') continue
    for (const f of readdirSync(join(FIXTURES, area)).sort()) {
      if (!f.endsWith('.expected.json')) continue
      const name = basename(f, '.expected.json')
      const m = /^(M-\d{2}|R-\d{2}|D-[a-z]+|C-[a-zA-Z]+)\b/.exec(name)
      const expectedPath = join(FIXTURES, area, f)
      const expected = /** @type {Expected} */ (JSON.parse(readFileSync(expectedPath, 'utf8')))
      const mdPath = expected.file ? join(ROOT, expected.file) : join(FIXTURES, area, `${name}.md`)
      out.push({ id: m ? m[1] : name, name, area, mdPath, expectedPath, expected })
    }
  }
  return out
}

/**
 * Every schema module name: the fixture schemas in test/fixtures/schemas/ by file name, then every schema module in
 * examples/ by its path without `.js` (`examples/adr/schema`, `examples/features/schemas/spec`).
 * @returns {string[]}
 */
export function schemaNames() {
  const fixtures = readdirSync(join(FIXTURES, 'schemas')).filter((f) => f.endsWith('.js')).map((f) => basename(f, '.js')).sort()
  const examples = readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.js'))
    .map((f) => `examples/${f.split(sep).join('/').slice(0, -3)}`)
    .sort()
  return [...fixtures, ...examples]
}

/** @param {string} name  a name from schemaNames() */
export async function loadSchemaModule(name) {
  const file = name.startsWith('examples/') ? join(ROOT, `${name}.js`) : join(FIXTURES, 'schemas', `${name}.js`)
  const mod = await import(pathToFileURL(file).href)
  return /** @type {(c: Combinators) => unknown} */ (mod.default)
}

/** @param {string} text @param {LineCol} p  offset of a 1-based line/column in text (BOM already removed) */
export function offsetOf(text, p) {
  let line = 1
  let i = 0
  while (line < p.line) {
    const c = text[i++]
    if (c === undefined) return -1
    if (c === '\n' || (c === '\r' && text[i] !== '\n')) line++
  }
  return i + p.column - 1
}

/** @param {any} e  an error from the library, reduced to the fields a fixture asserts */
function reduce(e) {
  /** @type {ExpectedError} */
  const out = {
    code: e.code,
    path: e.path,
    start: { line: e.range.start.line, column: e.range.start.column },
    end: { line: e.range.end.line, column: e.range.end.column },
  }
  if (e.fix) {
    const fixRange = e.fix.range
    const same =
      fixRange.start.offset === e.range.start.offset && fixRange.end.offset === e.range.end.offset
    out.fix = same
      ? { replacement: e.fix.replacement }
      : {
          replacement: e.fix.replacement,
          start: { line: fixRange.start.line, column: fixRange.start.column },
          end: { line: fixRange.end.line, column: fixRange.end.column },
        }
  }
  return out
}

/**
 * @param {Record<string, any>} api   the library: `read` plus the combinators
 * @param {(name: string, opts: { todo?: string }, fn: () => Promise<void>) => void} test
 */
export function fixtureSuite(api, test) {
  const pending = typeof api.read !== 'function'
  const opts = pending ? { todo: 'reader arrives in phase 3' } : {}

  /** @param {Fixture} f */
  const readFixture = async (f) => {
    assert.equal(typeof api.read, 'function', 'no reader')
    const schema = (await loadSchemaModule(f.expected.schema))(/** @type {any} */ (api))
    const text = readFileSync(f.mdPath, 'utf8')
    return { text, schema, result: api.read(text, schema) }
  }

  for (const f of loadFixtures()) {
    test(`${f.name} (${f.area})`, opts, async () => {
      const { result } = await readFixture(f)
      if (f.expected.errors) {
        assert.deepEqual(result.errors.map(reduce), f.expected.errors)
      } else {
        assert.deepEqual(result.errors, [])
        assert.deepEqual(result.value, f.expected.value)
      }
    })

    const fixes = (f.expected.errors ?? []).filter((e) => e.fix)
    if (fixes.length === 0) continue
    test(`${f.name} (${f.area}) fix verification`, opts, async () => {
      const { text, schema, result } = await readFixture(f)
      for (const e of result.errors.filter((/** @type {any} */ x) => x.fix)) {
        const fixed = text.slice(0, e.fix.range.start.offset) + e.fix.replacement + text.slice(e.fix.range.end.offset)
        const after = api.read(fixed, schema).errors.map((/** @type {any} */ x) => `${x.code} ${x.path}`)
        const before = result.errors.filter((/** @type {any} */ x) => x !== e).map((/** @type {any} */ x) => `${x.code} ${x.path}`)
        assert.deepEqual(after.sort(), before.sort(), `fix for ${e.code} at ${e.range.start.line}:${e.range.start.column}`)
      }
    })
  }
}

/** True when a fixture's .md exists (real documents point into examples/). */
export const hasSource = (/** @type {Fixture} */ f) => existsSync(f.mdPath)
