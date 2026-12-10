// Traceability (IMPLEMENTATION.md 7.2): every matrix row M-xx has a deviant and a canonical fixture, every regression
// R-xx has a fixture, every document in examples/ has a real-document fixture, and every fixture names one of these
// or, in test/fixtures/combinators/, the combinator whose rule it tests (C-<combinator>).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { COMBINATORS, ROOT, loadFixtures } from '../cases/fixtures.cases.js'

const plan = readFileSync(join(ROOT, 'IMPLEMENTATION.md'), 'utf8')
const rows = [...plan.matchAll(/^\| (M-\d{2}) \|/gm)].map((m) => m[1])
const regressionRow = plan.split('\n').find((l) => l.startsWith('| **Regressions** |')) ?? ''
const regressions = [...new Set([...regressionRow.matchAll(/\bR-\d{2}\b/g)].map((m) => m[0]))]
const fixtures = loadFixtures()

/** @param {string} dir @returns {string[]} */
const mdFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? mdFiles(join(dir, d.name)) : d.name.endsWith('.md') ? [join(dir, d.name)] : [],
  )

test('trace: the matrix and the regression list are found in IMPLEMENTATION.md', () => {
  assert.ok(rows.length >= 34, `${rows.length} matrix rows`)
  assert.equal(new Set(rows).size, rows.length, 'matrix ids are unique')
  assert.deepEqual(regressions, ['R-01', 'R-02', 'R-03', 'R-04'])
})

for (const id of rows) {
  test(`trace: ${id} has a deviant and a canonical fixture`, () => {
    const sides = new Set(fixtures.filter((f) => f.id === id).map((f) => f.expected.side))
    assert.ok(sides.has('deviant'), 'deviant')
    assert.ok(sides.has('canonical'), 'canonical')
  })
}

for (const id of regressions) {
  test(`trace: ${id} has a fixture`, () => {
    assert.ok(fixtures.some((f) => f.id === id && f.area === 'regressions'))
  })
}

test('trace: every document in examples/ has a real-document fixture', () => {
  const covered = new Set(fixtures.filter((f) => f.area === 'real').map((f) => f.expected.file))
  const docs = mdFiles(join(ROOT, 'examples'))
  assert.ok(docs.length > 0, 'examples/ has documents')
  for (const file of docs) assert.ok(covered.has(relative(ROOT, file)), relative(ROOT, file))
})

test('trace: every fixture names an existing matrix row, regression, real document or combinator', () => {
  for (const f of fixtures) {
    if (f.area === 'real') assert.match(f.id, /^D-[a-z]+$/, f.name)
    else if (f.area === 'combinators') assert.ok(COMBINATORS.includes(f.id.slice(2)) && f.id.startsWith('C-'), f.name)
    else if (f.area === 'regressions') assert.ok(regressions.includes(f.id), f.name)
    else assert.ok(rows.includes(f.id), f.name)
  }
})
