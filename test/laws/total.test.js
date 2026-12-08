// Totality fuzz (IMPLEMENTATION.md 7.2): decode and parse never throw, on random bytes, on random Markdown-heavy text
// and on mutated real documents; every node position lies inside the text and agrees with our offset map.
// Fixed seeds run every time, plus one fresh seed (TMD_SEED=<n> to replay it). Every failure names its seed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { decode, pointAt } from '../../src/source.js'
import { parse } from '../../src/parse.js'
import { walk } from '../cases/parse.cases.js'

const FIXED_SEEDS = [1, 2, 3, 4]
const DOCS_PER_SEED = 250 // per generator: 3 generators × 4 seeds × 250 = 3000 documents
const freshSeed = process.env.TMD_SEED ? Number(process.env.TMD_SEED) : randomInt(2 ** 31)

/** @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  /** @param {number} n */
  const int = (n) => Math.floor(next() * n)
  /** @template T @param {T[]} xs */
  const pick = (xs) => xs[int(xs.length)]
  return { next, int, pick }
}

const PIECES = [
  '#', '##', '###', ' ', '  ', '    ', '\t', '\n', '\n', '\n', '\r\n', '\r', '`', '``', '```', '~~~', '*', '**', '_',
  '__', '-', '- ', '+ ', '* ', '1. ', '2) ', '|', '| a ', '|---', ':', '[', ']', '(', ')', '[ ] ', '[x] ', '[^1]',
  '[^1]: ', '[a]: /u', '<!--', '-->', '<div>', '</div>', '<', '>', '> ', '\\', '&amp;', '&#0;', '&#x110000;', '=',
  '===', 'http://a.b', 'www.c.d', 'a@b.c', '~~', 'a', 'Title', '**Key:**', '`AC-01`', 'é', '😀', '\uFEFF', '\u00A0',
  '\u200B', '\0', '\uD800', '\uDC00', '\uFFFD',
]

const SAMPLES_DIR = join(import.meta.dirname, '..', '..', 'samples', 'features')
const SAMPLES = readdirSync(SAMPLES_DIR, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.md'))
  .sort()
  .map((f) => readFileSync(join(SAMPLES_DIR, f), 'utf8'))

/** @type {Record<string, (r: ReturnType<typeof rng>) => string | Uint8Array>} */
const GENERATORS = {
  bytes: (r) => Uint8Array.from({ length: r.int(300) }, () => r.int(256)),
  pieces: (r) => Array.from({ length: r.int(120) }, () => r.pick(PIECES)).join(''),
  mutated: (r) => {
    let s = r.pick(SAMPLES)
    if (r.int(2)) s = s.replaceAll('\n', '\r\n')
    if (r.int(4) === 0) s = '\uFEFF' + s
    for (let k = 1 + r.int(5); k > 0; k--) {
      const i = r.int(s.length + 1)
      const j = Math.min(s.length, i + r.int(40))
      const op = r.int(3)
      if (op === 0) s = s.slice(0, i) + s.slice(j)
      else if (op === 1) s = s.slice(0, j) + s.slice(i, j) + s.slice(j)
      else s = s.slice(0, i) + r.pick(PIECES) + s.slice(i)
    }
    return s
  },
}

/**
 * @param {string | Uint8Array} input
 * @param {string} where  seed, generator and index, printed on failure
 */
function checkTotal(input, where) {
  const source = decode(input)
  const tree = parse(source.text)
  const len = source.text.length
  walk(tree, (n) => {
    const p = n.position
    assert.ok(p, `${where}: ${n.type} has no position`)
    const s = /** @type {number} */ (p.start.offset)
    const e = /** @type {number} */ (p.end.offset)
    assert.ok(0 <= s && s <= e && e <= len, `${where}: ${n.type} range ${s}..${e} outside 0..${len}`)
    assert.deepEqual(pointAt(source, s), p.start, `${where}: ${n.type} start disagrees with pointAt`)
    assert.deepEqual(pointAt(source, e), p.end, `${where}: ${n.type} end disagrees with pointAt`)
    // Offsets checked against the text itself, independently of the parser's bookkeeping.
    const slice = source.text.slice(s, e)
    if (n.type === 'inlineCode') {
      assert.match(slice, /^(`+)[\s\S]*[^`]\1$/, `${where}: inlineCode slice ${JSON.stringify(slice)}`)
    }
    if (n.type === 'strong') {
      assert.match(slice, /^(\*\*|__)[\s\S]*(\*\*|__)$/, `${where}: strong slice ${JSON.stringify(slice)}`)
    }
    // Children lie inside their parent and in order, without overlapping.
    if ('children' in n) {
      let last = s
      for (const c of n.children) {
        const cs = /** @type {number} */ (c.position?.start.offset)
        const ce = /** @type {number} */ (c.position?.end.offset)
        assert.ok(last <= cs && cs <= ce && ce <= e, `${where}: ${c.type} ${cs}..${ce} not inside ${n.type} ${s}..${e} after ${last}`)
        last = ce
      }
    }
  })
  for (const { offset } of [...source.issues, ...source.suspicious]) {
    assert.ok(0 <= offset && offset < len, `${where}: issue offset ${offset} outside the text`)
  }
}

/** @param {number} seed */
function runSeed(seed) {
  for (const [g, [name, gen]] of Object.entries(GENERATORS).entries()) {
    const r = rng(seed * 1000 + g)
    for (let i = 0; i < DOCS_PER_SEED; i++) {
      const input = gen(r)
      const where = `seed ${seed}, ${name} #${i}`
      try {
        checkTotal(input, where)
      } catch (err) {
        if (err instanceof assert.AssertionError) throw err
        throw new Error(`${where}: threw ${err}. Replay: TMD_SEED=${seed}`, { cause: err })
      }
    }
  }
}

for (const seed of FIXED_SEEDS) {
  test(`total: decode + parse never throw and positions are in range (seed ${seed})`, () => runSeed(seed))
}

test(`total: decode + parse never throw and positions are in range (fresh seed ${freshSeed})`, (t) => {
  t.diagnostic(`fresh seed ${freshSeed}; replay with TMD_SEED=${freshSeed}`)
  runSeed(freshSeed)
})
