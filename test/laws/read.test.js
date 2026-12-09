// Laws for read (IMPLEMENTATION.md 7.3): L4 coverage, L7 line-ending invariance, L8 determinism.
// L4 is checked as G2 states it: an inserted node is reported by an error overlapping it, or read into the value.
// The corpus is every fixture and real document that reads with zero errors plus documents from the generator of 7.3
// (gen.js); L7 and L8 also run on the fixtures with errors and on mutated documents. Fixed seeds run every time, plus
// one fresh seed (TMD_SEED=<n> to replay it). Every failure names its seed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import * as api from '../../src/index.js'
import { readWithRegions } from '../../src/read.js'
import { FIXTURES, loadFixtures, loadSchemaModule } from '../cases/fixtures.cases.js'
import { rng } from './rng.js'
import { genDoc, render } from './gen.js'

const FIXED_SEEDS = [1, 2, 3, 4]
const CASES_PER_SEED = 250 // 4 seeds × 250 = 1000 per law
const freshSeed = process.env.TMD_SEED ? Number(process.env.TMD_SEED) : randomInt(2 ** 31)

/** @typedef {{ name: string, text: string, schema: any, valid: boolean }} Doc */

/** @type {Doc[]} */
const DOCS = []
for (const f of loadFixtures()) {
  const schema = (await loadSchemaModule(f.expected.schema))(api)
  DOCS.push({ name: f.name, text: readFileSync(f.mdPath, 'utf8'), schema, valid: 'value' in f.expected })
}
// Generated documents (fixed seed, so the corpus is the same every run), each schema in turn.
const SCHEMAS = readdirSync(join(FIXTURES, 'schemas')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort()
const genRng = rng(7)
for (let i = 0; i < 200; i++) {
  const name = SCHEMAS[i % SCHEMAS.length]
  const schema = (await loadSchemaModule(name))(/** @type {any} */ (api))
  DOCS.push({ name: `generated ${name} #${i}`, text: render(schema, genDoc(schema, genRng), genRng).text, schema, valid: true })
}
const VALID = DOCS.filter((d) => d.valid)

/**
 * A document with a few random edits, for L7 and L8.
 * @param {ReturnType<typeof rng>} r
 */
function mutated(r) {
  const d = r.pick(DOCS)
  let s = d.text
  for (let k = 1 + r.int(4); k > 0; k--) {
    const i = r.int(s.length + 1)
    const j = Math.min(s.length, i + r.int(30))
    const op = r.int(3)
    if (op === 0) s = s.slice(0, i) + s.slice(j)
    else if (op === 1) s = s.slice(0, j) + s.slice(i, j) + s.slice(j)
    else s = s.slice(0, i) + r.pick(['\n', '- ', '**', '`', '## ', '### ', ': ', ', ', '—', '<!--', '-->', '```']) + s.slice(i)
  }
  return { name: `${d.name} mutated`, text: s, schema: d.schema }
}

/**
 * @param {string} name
 * @param {(r: ReturnType<typeof rng>, where: string) => void} body
 */
function law(name, body) {
  const run = (/** @type {number} */ seed) => {
    const r = rng(seed)
    for (let i = 0; i < CASES_PER_SEED; i++) body(r, `seed ${seed} #${i}`)
  }
  for (const seed of FIXED_SEEDS) test(`${name} (seed ${seed})`, () => run(seed))
  test(`${name} (fresh seed ${freshSeed})`, (t) => {
    t.diagnostic(`replay with TMD_SEED=${freshSeed}`)
    run(freshSeed)
  })
}

// ---------------------------------------------------------------------------------------------------------------
// L8 Determinism

test('L8 determinism: every fixture reads the same twice', () => {
  for (const d of DOCS) assert.deepEqual(api.read(d.text, d.schema), api.read(d.text, d.schema), d.name)
})

law('L8 determinism: mutated documents read the same twice', (r, where) => {
  const d = mutated(r)
  assert.deepEqual(api.read(d.text, d.schema), api.read(d.text, d.schema), `${where}: ${d.name}`)
})

// ---------------------------------------------------------------------------------------------------------------
// L7 Line-ending invariance

/** @param {any} e */
const shape = (e) => ({ code: e.code, path: e.path, start: e.range.start.line, end: e.range.end.line })

/** @param {string} text @param {any} schema @param {string} where */
function sameAcrossEndings(text, schema, where) {
  const lf = text.replace(/\r\n?/g, '\n')
  const crlf = lf.replace(/\n/g, '\r\n')
  const a = api.read(lf, schema)
  const b = api.read(crlf, schema)
  assert.deepEqual(b.value, a.value, `${where}: value`)
  assert.deepEqual(b.errors.map(shape), a.errors.map(shape), `${where}: errors`)
}

test('L7 line endings: every fixture reads the same with LF and CRLF', () => {
  for (const d of DOCS) sameAcrossEndings(d.text, d.schema, d.name)
})

law('L7 line endings: mutated documents read the same with LF and CRLF', (r, where) => {
  const d = mutated(r)
  sameAcrossEndings(d.text, d.schema, `${where}: ${d.name}`)
})

// ---------------------------------------------------------------------------------------------------------------
// L4 Coverage

const BLOCKS = [
  'Stray paragraph.',
  '```\nstray()\n```',
  '> a stray quote',
  '<div>stray</div>',
  '# Stray title',
  '## Stray heading',
  '### Stray heading',
  '#### Stray heading',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  '***',
  '1. stray item',
  '- stray item',
  '[^9]: a stray footnote',
  '[stray]: https://example.com',
]
const INLINES = [' *stray*', ' **stray**', ' `stray`', ' stray', ' <b>stray</b>', ' [stray](https://example.com)']

/**
 * The innermost block-level region holding an offset, and whether it or a region around it is free.
 * @param {import('../../src/read.js').Region[]} regions
 * @param {number} offset
 */
function freeAt(regions, offset) {
  let best
  for (const r of regions) {
    if (r.kind === 'token' || r.parent === undefined && r.path !== '') continue
    if (r.start <= offset && offset < r.end && (!best || r.end - r.start <= best.end - best.start)) best = r
  }
  for (let r = best; r; r = r.parent) if (r.free) return true
  return false
}

/**
 * Inserts a node and checks that an error overlaps the inserted text (the node and the spaces or blank lines
 * inserted with it), or that the document still reads cleanly and the node changed the value. Returns false when the node landed in a free region, where
 * anything is allowed (M-33), so the case does not count.
 * @param {Doc} d
 * @param {number} at
 * @param {string} inserted
 * @param {string} where
 */
function covered(d, at, inserted, where) {
  const text = d.text.slice(0, at) + inserted + d.text.slice(at)
  const s = at
  const e = at + inserted.length
  const node = at + inserted.length - inserted.trimStart().length
  const { result, regions, source } = readWithRegions(text, d.schema)
  const bom = text.length - source.text.length
  if (freeAt(regions, node - bom)) return false
  const hit = result.errors.some((x) => x.range.start.offset < e - bom && x.range.end.offset > s - bom)
  // G2: the node is reported, or it was read into the value (a bullet added to a list of texts is a new item).
  const read = result.errors.length === 0 && !isDeepStrictEqual(result.value, api.read(d.text, d.schema).value)
  assert.ok(hit || read, `${where}: no error covers ${JSON.stringify(inserted)} inserted at ${at} into ${d.name}:\n${text}\nerrors: ${JSON.stringify(result.errors.map(shape))}`)
  return true
}

law('L4 coverage: a block inserted into a structured region is reported', (r, where) => {
  let checked = 0
  for (let attempt = 0; attempt < 20 && checked === 0; attempt++) {
    const d = r.pick(VALID)
    const tree = api.parse(api.decode(d.text).text)
    const bom = d.text.length - api.decode(d.text).text.length
    const kids = tree.children
    // After a block that is followed by a heading or ends the file, and is not a heading itself: the inserted block
    // then belongs to the same region as that block.
    const spots = kids.filter((k, i) => k.type !== 'heading' && (i === kids.length - 1 || kids[i + 1].type === 'heading'))
    if (spots.length === 0) continue
    const b = r.pick(spots)
    const at = /** @type {number} */ (b.position?.end.offset) + bom
    const eol = d.text.includes('\r\n') ? '\r\n' : '\n'
    const block = r.pick(BLOCKS).replace(/\n/g, eol)
    // A block put before the title (after comments that lead the file) takes the title's place: the reader reports
    // the title missing at the start of the file (phase 2 record, rule 5) or the original "#" heading as a second
    // one, so the error is real but does not cover the inserted block. Such spots are not counted.
    const title = kids.findIndex((k) => k.type === 'heading' && k.depth === 1)
    if (kids.indexOf(b) < title) continue
    if (covered(d, at, eol + eol + block + eol, where)) checked++
  }
  assert.ok(checked > 0, `${where}: no structured spot found in 20 documents`)
})

law('L4 coverage: inline content added after a token value is reported', (r, where) => {
  let checked = 0
  for (let attempt = 0; attempt < 20 && checked === 0; attempt++) {
    const d = r.pick(VALID)
    const { regions, source } = readWithRegions(d.text, d.schema)
    const bom = d.text.length - source.text.length
    // A token that ends its line and is not a heading's id: what follows it on the line is part of its value.
    const ends = regions.filter((x) => {
      if (x.kind !== 'token') return false
      const lineStart = source.text.lastIndexOf('\n', x.start) + 1
      return /^[\r\n]|^$/.test(source.text.slice(x.end)) && !/^\s*#/.test(source.text.slice(lineStart))
    })
    if (ends.length === 0) continue
    const tok = r.pick(ends)
    if (covered(d, tok.end + bom, r.pick(INLINES), where)) checked++
  }
  assert.ok(checked > 0, `${where}: no token found in 20 documents`)
})
