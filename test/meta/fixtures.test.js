// The fixture files themselves are well formed (IMPLEMENTATION.md, phase 2 exit): a failing read test must mean the
// reader is wrong, never that the fixture is. Checks shape, positions, ordering and that every schema module only
// uses the closed combinator set.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, basename } from 'node:path'
import { COMBINATORS, FIXTURES, MODIFIERS, hasSource, loadFixtures, loadSchemaModule, offsetOf } from '../cases/fixtures.cases.js'

const fixtures = loadFixtures()
const schemaNames = readdirSync(join(FIXTURES, 'schemas')).filter((f) => f.endsWith('.js')).map((f) => basename(f, '.js'))

/**
 * Calls a schema module with stand-in combinators that record what it builds and reject anything outside the
 * closed set.
 * @param {(c: Record<string, any>) => unknown} build
 */
function record(build) {
  /** @type {Set<string>} */
  const used = new Set()
  /** @param {string} kind */
  const make = (kind) => (/** @type {unknown[]} */ ...args) => {
    used.add(kind)
    /** @type {Record<string, any>} */
    const node = { kind, args, mods: [] }
    for (const m of MODIFIERS) node[m] = () => (node.mods.push(m), node)
    return node
  }
  const c = new Proxy(/** @type {Record<string, any>} */ ({}), {
    get(_, key) {
      if (typeof key !== 'string' || !COMBINATORS.includes(key)) throw new Error(`unknown combinator ${String(key)}`)
      return make(key)
    },
  })
  const root = /** @type {any} */ (build(c))
  return { root, used }
}

for (const name of schemaNames) {
  test(`schema ${name}: builds a doc from the closed combinator set`, async () => {
    const { root } = record(await loadSchemaModule(name))
    assert.equal(root.kind, 'doc')
  })
}

test('every .md fixture has an .expected.json and the reverse', () => {
  for (const area of readdirSync(FIXTURES)) {
    if (area === 'schemas') continue
    const files = readdirSync(join(FIXTURES, area))
    for (const f of files) {
      if (f.endsWith('.md')) assert.ok(files.includes(f.replace(/\.md$/, '.expected.json')), `${area}/${f}`)
      else assert.ok(f.endsWith('.expected.json'), `unexpected file ${area}/${f}`)
    }
  }
  for (const f of fixtures) assert.ok(hasSource(f), `${f.name}: ${f.mdPath} missing`)
})

/** @param {unknown} p */
const isLineCol = (p) =>
  typeof p === 'object' && p !== null && Object.keys(p).sort().join() === 'column,line' &&
  Object.values(p).every((n) => Number.isInteger(n) && n >= 1)

for (const f of fixtures) {
  test(`fixture ${f.name}: well formed`, () => {
    const e = f.expected
    const keys = Object.keys(e)
    for (const k of keys) assert.ok(['side', 'schema', 'file', 'value', 'errors'].includes(k), `unknown key ${k}`)
    assert.ok(e.side === 'deviant' || e.side === 'canonical', 'side')
    assert.ok(schemaNames.includes(e.schema), `schema ${e.schema}`)
    assert.ok(('value' in e) !== ('errors' in e), 'exactly one of value and errors')
    if (e.side === 'canonical') assert.ok('value' in e, 'a canonical fixture reads with zero errors')
    if (f.area === 'real') assert.ok(typeof e.file === 'string', 'real documents name their file')
    else assert.equal(e.file, undefined)
    if (!e.errors) return

    const text = readFileSync(f.mdPath, 'utf8').replace(/^﻿/, '')
    assert.ok(e.errors.length > 0, 'errors is not empty')
    let last = -1
    for (const err of e.errors) {
      assert.deepEqual(Object.keys(err).filter((k) => !['code', 'path', 'start', 'end', 'fix'].includes(k)), [])
      assert.match(err.code, /^[a-z]+(-[a-z0-9]+)*$/)
      assert.equal(typeof err.path, 'string')
      assert.ok(isLineCol(err.start) && isLineCol(err.end), 'start and end are { line, column }')
      const s = offsetOf(text, err.start)
      const end = offsetOf(text, err.end)
      assert.ok(s >= 0 && s <= end && end <= text.length, `range ${JSON.stringify([err.start, err.end])} inside the file`)
      assert.ok(s >= last, 'errors are sorted by offset')
      last = s
      if (err.fix) {
        assert.equal(typeof err.fix.replacement, 'string')
        assert.equal('start' in err.fix, 'end' in err.fix, 'a fix range has both ends or neither')
        if (err.fix.start && err.fix.end) {
          assert.ok(isLineCol(err.fix.start) && isLineCol(err.fix.end))
          const fs = offsetOf(text, err.fix.start)
          assert.ok(fs >= 0 && fs <= offsetOf(text, err.fix.end) && offsetOf(text, err.fix.end) <= text.length)
        }
      }
    }
  })
}
