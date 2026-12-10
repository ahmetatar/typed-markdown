// CLI usage on a terminal (SPEC.md 7): when colour is on, --help and no command print the banner and the styled
// usage; when it is off they print USAGE unchanged. colorDepth decides from the environment and the stream.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { USAGE, run } from '../../src/cli.js'
import { colorDepth } from '../../src/style.js'

const strip = (/** @type {string} */ s) => s.replace(/\x1b\[[0-9;]*m/g, '')

/** @param {string[]} args @param {{ out: 0 | 2 | 3, err: 0 | 2 | 3, columns?: number }} [color] */
async function tmd(args, color) {
  let out = ''
  let err = ''
  const code = await run(args, { cwd: process.cwd(), out: (s) => (out += s), err: (s) => (err += s), input: async () => '', color })
  return { code, out, err }
}

test('CLI usage: colorDepth — NO_COLOR wins, FORCE_COLOR forces, a terminal gets colour unless TERM is dumb', () => {
  assert.equal(colorDepth({}, false), 0)
  assert.equal(colorDepth({}, true), 2)
  assert.equal(colorDepth({ COLORTERM: 'truecolor' }, true), 3)
  assert.equal(colorDepth({ COLORTERM: '24bit' }, true), 3)
  assert.equal(colorDepth({ TERM: 'dumb' }, true), 0)
  assert.equal(colorDepth({ NO_COLOR: '1' }, true), 0)
  assert.equal(colorDepth({ NO_COLOR: '1', FORCE_COLOR: '3' }, true), 0)
  assert.equal(colorDepth({ NO_COLOR: '' }, true), 2)
  assert.equal(colorDepth({ FORCE_COLOR: '1' }, false), 2)
  assert.equal(colorDepth({ FORCE_COLOR: '3' }, false), 3)
  assert.equal(colorDepth({ FORCE_COLOR: '0' }, true), 0)
  assert.equal(colorDepth({ FORCE_COLOR: 'false' }, true), 0)
  assert.equal(colorDepth({ FORCE_COLOR: '1', TERM: 'dumb' }, false), 2)
})

test('CLI usage: --help with colour off prints USAGE unchanged', async () => {
  const r = await tmd(['--help'], { out: 0, err: 3 })
  assert.deepEqual(r, { code: 0, out: USAGE, err: '' })
})

test('CLI usage: --help with colour on prints the banner, then every command, option and exit code', async () => {
  for (const depth of /** @type {const} */ ([2, 3])) {
    const r = await tmd(['--help'], { out: depth, err: 0, columns: 200 })
    assert.equal(r.code, 0)
    assert.equal(r.err, '')
    assert.match(r.out, depth === 3 ? /\x1b\[[0-9;]*38;2;/ : /\x1b\[[0-9;]*38;5;/)
    const text = strip(r.out)
    const lines = text.split('\n').map((l) => l.trimEnd())
    assert.match(lines[1], /^ {2}▌ # typed-markdown {2}v\d+\.\d+\.\d+$/)
    assert.deepEqual(lines.slice(2, 6), [
      '  ▌',
      '  ▌ - **Reads:** plain GitHub Markdown, against a schema',
      '  ▌ - **Dropped:** `nothing`',
      '  ▌ - **Misread:** `nothing`',
    ])
    for (const h of ['Usage', 'Commands', 'Options', 'Exit codes']) assert.ok(lines.includes(`  ## ${h}`), h)
    assert.ok(lines.includes('     tmd <command> [options]'))
    assert.ok(lines.includes('     check [paths...] [--json]   check matched files (all by default), across documents'))
    assert.ok(lines.includes('     init                        write typed-markdown.config.mjs in the current directory'))
    assert.ok(lines.includes('     --config <file>             use this config instead of the nearest typed-markdown.config.js or typed-markdown.config.mjs'))
    assert.ok(lines.includes('     0 clean  ·  1 document errors  ·  2 usage or config error'))
    for (const name of ['check', 'fmt', 'card', 'template', 'example', 'get', 'set', 'init', 'hook']) {
      assert.ok(lines.some((l) => l.startsWith(`     ${name} `) || l === `     ${name}`), name)
    }
  }
})

test('CLI usage: styled --help wraps descriptions under their column to fit the terminal', async () => {
  const lines = strip((await tmd(['--help'], { out: 3, err: 0, columns: 80 })).out).split('\n')
  for (const l of lines) assert.ok(l.length <= 80, l)
  const i = lines.indexOf('     check [paths...] [--json]   check matched files (all by default), across')
  assert.ok(i > 0)
  assert.equal(lines[i + 1], `${' '.repeat(33)}documents`)
})

test('CLI usage: no command with colour on stderr prints the styled help there and exits 2', async () => {
  const r = await tmd([], { out: 0, err: 3, columns: 200 })
  assert.equal(r.code, 2)
  assert.equal(r.out, '')
  assert.match(strip(r.err), /^\n {2}▌ # typed-markdown/)
  assert.ok(strip(r.err).includes('  ## Commands'))
  const plain = await tmd([], { out: 3, err: 0 })
  assert.deepEqual(plain, { code: 2, out: '', err: `tmd: no command\n\n${USAGE}\n` }) // run() ends every error message with a newline
})
