// Laws for the writer (IMPLEMENTATION.md 7.3) over documents from the generator (gen.js): L1 GetPut, L2 PutGet,
// L3 locality, L5 format idempotent, L6 format preserves value, L9 example and template; plus the generator's own
// checks (a generated document reads to its value; the corpus reaches every combinator and accepted variant).
// Fixed seeds run every time, plus one fresh seed (TMD_SEED=<n> to replay it). Every failure names its seed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import * as api from '../../src/index.js'
import { readWithRegions } from '../../src/read.js'
import { REQUIRED_VALUE } from '../../src/print.js'
import { COMBINATORS, FIXTURES, loadSchemaModule } from '../cases/fixtures.cases.js'
import { VARIANTS, allPaths, assignAt, genDoc, idOf, newValueAt, render } from './gen.js'
import { rng } from './rng.js'

const FIXED_SEEDS = [1, 2, 3, 4]
const CASES_PER_SEED = 250 // 4 seeds × 250 = 1000 per law
const freshSeed = process.env.TMD_SEED ? Number(process.env.TMD_SEED) : randomInt(2 ** 31)

const NAMES = readdirSync(join(FIXTURES, 'schemas')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort()
const SCHEMAS = await Promise.all(NAMES.map(async (n) => ({ name: n, schema: (await loadSchemaModule(n))(/** @type {any} */ (api)) })))

/**
 * A generated document: a random schema, a random value, rendered with random accepted variants.
 * @param {ReturnType<typeof rng>} r
 */
function generated(r) {
  const { name, schema } = r.pick(SCHEMAS)
  const value = genDoc(schema, r)
  const { text, used } = render(schema, value, r)
  return { name, schema, value, text, used }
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
// The generator

law('generator: a generated document reads to the value it was made from', (r, where) => {
  const d = generated(r)
  const res = api.read(d.text, d.schema)
  assert.deepEqual(res.errors, [], `${where}: ${d.name}\n${d.text}`)
  assert.deepEqual(res.value, d.value, `${where}: ${d.name}\n${d.text}`)
})

test('generator: the corpus of the fixed seeds reaches every combinator and every accepted variant', () => {
  const used = new Set()
  for (const seed of FIXED_SEEDS) {
    const r = rng(seed)
    for (let i = 0; i < CASES_PER_SEED; i++) for (const u of generated(r).used) used.add(u)
  }
  assert.deepEqual(COMBINATORS.filter((c) => !used.has(`kind:${c}`)), [], 'combinators not reached')
  assert.deepEqual(VARIANTS.filter((v) => !used.has(v)), [], 'variants not reached')
})

// ---------------------------------------------------------------------------------------------------------------
// L5, L6: format

law('L5 format is idempotent', (r, where) => {
  const d = generated(r)
  const once = api.format(d.text, d.schema)
  assert.equal(api.format(once, d.schema), once, `${where}: ${d.name}\n${d.text}`)
})

law('L6 format preserves the value', (r, where) => {
  const d = generated(r)
  const once = api.format(d.text, d.schema)
  assert.deepEqual(api.read(once, d.schema), { value: d.value, errors: [] }, `${where}: ${d.name}\n${d.text}`)
})

law('format: a document holding only values formats to print() of its value', (r, where) => {
  const { name, schema } = r.pick(SCHEMAS)
  const value = genDoc(schema, r)
  const { text } = render(schema, value, r, true)
  assert.equal(api.format(text, schema), api.print(schema, value), `${where}: ${name}\n${text}`)
})

// ---------------------------------------------------------------------------------------------------------------
// L1, L2, L3: get and set

law('L1 GetPut: setting a path to its own value changes no byte', (r, where) => {
  const d = generated(r)
  const p = r.pick(allPaths(d.schema, d.value).filter((x) => x.state === 'value'))
  const res = api.set(d.text, d.schema, p.path, api.get(d.text, d.schema, p.path))
  assert.equal(res.text, d.text, `${where}: ${d.name} ${p.path}`)
  assert.deepEqual(res.edits, [], `${where}: ${d.name} ${p.path}`)
})

/** The path of the node that holds a path: one segment up. @param {string} p */
const up = (p) => /^(.*?)(?:\.[^.[\]]+|\[[^\]]*\])$/.exec(p)?.[1] ?? ''

/**
 * One change: a random path, a fresh value (or removal) for it, and the document value set() must produce.
 * @param {ReturnType<typeof rng>} r
 */
function change(r) {
  for (;;) {
    const d = generated(r)
    const p = r.pick(allPaths(d.schema, d.value))
    const x = p.state === 'value' && p.path !== '' && r.int(5) === 0 ? undefined : newValueAt(p, d.value, r)
    let path = p.path
    if (p.state === 'new' && (p.parent.kind === 'repeat' || p.parent.kind === 'checklist')) {
      // A new entry or task is addressed by its own id.
      const parts = p.parent.kind === 'repeat' ? p.parent.section.heading.inline.parts : p.parent.item.parts
      path = path.replace(/\[NEW\]$/, `[${idOf(parts, x)}]`)
    }
    const want = assignAt(d.schema, d.value, path, x)
    // The value is valid when the test's own renderer writes a document that reads back as it.
    let valid
    try {
      const res = api.read(render(d.schema, want, rng(0), true).text, d.schema)
      valid = res.errors.length === 0 && isDeepStrictEqual(res.value, want)
    } catch {
      valid = false
    }
    return { d, p, path, x, want, valid }
  }
}

law('L2 PutGet: after set, the path reads as the new value and every other path as before', (r, where) => {
  const { d, path, x, want, valid } = change(r)
  const at = `${where}: ${d.name} ${path} = ${JSON.stringify(x)}\n${d.text}`
  if (!valid) {
    assert.throws(() => api.set(d.text, d.schema, path, x), api.DocumentError, at)
    return
  }
  let res
  try {
    res = api.set(d.text, d.schema, path, x)
  } catch (e) {
    // Entries that change order would lose the comments inside them; set refuses rather than drop them.
    if (e instanceof api.DocumentError && /HTML comment/.test(e.message) && d.text.includes('<!--')) return
    throw e
  }
  assert.deepEqual(api.read(res.text, d.schema), { value: want, errors: [] }, at)
  // The path reads as it reads in a document written from the expected value (after a removal by index, the next item).
  assert.deepEqual(api.get(res.text, d.schema, path), api.get(render(d.schema, want, rng(0), true).text, d.schema, path), at)
})

law('L3 locality: set replaces bytes only inside the node that holds the change, in the file\'s line ending', (r, where) => {
  const { d, p, path, x, valid } = change(r)
  if (!valid) return
  let res
  try {
    res = api.set(d.text, d.schema, path, x)
  } catch (e) {
    if (e instanceof api.DocumentError && /HTML comment/.test(e.message)) return
    throw e
  }
  const at = `${where}: ${d.name} ${path} = ${JSON.stringify(x)}\n${d.text}`
  const { regions, source } = readWithRegions(d.text, d.schema)
  // The edits rebuild the new text from the old one.
  let rebuilt = ''
  let pos = 0
  for (const e of res.edits) {
    assert.ok(e.range.start.offset >= pos, `${at}\nedits overlap or are out of order`)
    rebuilt += source.text.slice(pos, e.range.start.offset) + e.replacement
    pos = e.range.end.offset
  }
  assert.equal((source.bom ? '﻿' : '') + rebuilt + source.text.slice(pos), res.text, at)
  // The node: the region of the path when it is there before and after; of its parent when it is added or removed;
  // a value inside a field (a part of an inline value, one token of a list) is rewritten with the field's value.
  const old = api.get(d.text, d.schema, path)
  let target = old === undefined || x === undefined ? up(path) : path
  if (p.parent && (p.parent.kind === 'inline' || p.s.kind === 'item')) target = up(path)
  let region
  for (let t = target; ; t = up(t)) {
    region = regions.filter((g) => g.path === t && g.kind !== 'token').sort((a, b) => b.end - b.start - (a.end - a.start))[0]
    if (region || t === '') break
  }
  const root = regions[0]
  const node = region ?? root
  // A removed block takes the blank lines before it.
  let lo = node.start
  while (lo > 0 && /\s/.test(source.text[lo - 1])) lo--
  for (const e of res.edits) {
    assert.ok(e.range.start.offset >= lo && e.range.end.offset <= Math.max(node.end, node === root ? source.text.length : node.end), `${at}\nedit ${JSON.stringify(e)} outside ${target} [${node.start}, ${node.end})`)
    if (source.eol === '\r\n') assert.doesNotMatch(e.replacement, /(^|[^\r])\n/, `${at}\nbare LF in a CRLF file`)
    else assert.doesNotMatch(e.replacement, /\r/, `${at}\nCR in an LF file`)
  }
})

// ---------------------------------------------------------------------------------------------------------------
// L9: example and template, and the card

for (const { name, schema } of SCHEMAS) {
  test(`L9 example: the example of schema ${name} reads with zero errors`, () => {
    assert.deepEqual(api.read(api.example(schema), schema).errors, [])
  })

  test(`L9 template: the template of schema ${name} raises only errors about missing required values`, () => {
    const codes = api.read(api.template(schema), schema).errors.map((e) => e.code)
    assert.deepEqual(codes.filter((c) => !REQUIRED_VALUE.has(c)), [])
  })

  test(`card: the card of schema ${name} holds its example document verbatim`, () => {
    const c = api.card(schema)
    const ex = api.example(schema)
    assert.ok(c.includes('\n' + ex), name)
    assert.deepEqual(api.read(ex, schema).errors, [])
  })
}
