// Draws the README images in .github/media/ (SVG, and PNG when rsvg-convert is on the PATH). Nothing is typed by hand:
// - hero: a document and config are written to a temporary project and `tmd check` runs there; the image shows that
//   document, the error and fix from `--json`, and the human output as printed.
// - help: `tmd --help` as a colour terminal shows it (FORCE_COLOR=3, 80 columns), its escapes drawn as colours.
//
//   node scripts/media.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, '.github/media')

const FILE = 'docs/notes/cache.md'
const SOURCE = '# Cache\n\n## Summary\n\nWhy we cache order lookups.\n\n## Details\n\n- **Owners:** `ana`\n- **Tags:** `orders`, `perf`\n'
const CONFIG = `export default ({ doc, sections, fields, token, tokens, text, prose }) => ({
  kinds: {
    note: {
      match: 'docs/notes/*.md',
      schema: doc({
        title: text(),
        sections: sections({
          Summary: prose(),
          Details: fields({ Owner: token(), Tags: tokens().optional() }),
        }),
      }),
    },
  },
})
`

// --- run the real CLI -------------------------------------------------------------------------------------------

const dir = mkdtempSync(join(tmpdir(), 'tmd-hero-'))
mkdirSync(join(dir, 'docs/notes'), { recursive: true })
writeFileSync(join(dir, FILE), SOURCE)
writeFileSync(join(dir, 'typed-markdown.config.mjs'), CONFIG)
/** @param {string[]} args */
const tmd = (args) => spawnSync(process.execPath, [join(root, 'src/bin.js'), ...args], { cwd: dir, encoding: 'utf8' })
const human = tmd(['check'])
const json = tmd(['check', '--json'])
rmSync(dir, { recursive: true, force: true })
if (human.status !== 1) throw new Error(`expected exit 1 from tmd check, got ${human.status}\n${human.stderr}`)

/** @type {{ errors: { code: string, message: string, range: { start: { line: number, column: number, offset: number }, end: { line: number, column: number, offset: number } }, fix?: { range: { start: { offset: number }, end: { offset: number } }, replacement: string } }[] }} */
const report = JSON.parse(json.stdout)
const error = report.errors[0]
if (!error?.fix) throw new Error('expected one error with a fix')
const fixed = SOURCE.slice(0, error.fix.range.start.offset) + error.fix.replacement + SOURCE.slice(error.fix.range.end.offset)
const fixedLine = fixed.split('\n')[error.range.start.line - 1]
const output = (human.stdout + human.stderr).trimEnd().split('\n')

// --- palette: espresso paper, saffron ink -----------------------------------------------------------------------

const C = {
  bg: '#1c1712',
  bar: '#261f18',
  term: '#14100c',
  rule: '#33291f',
  text: '#efe5d5',
  muted: '#ab9c88',
  faint: '#7d705f',
  saffron: '#f4a52e',
  code: '#7fcdbb',
  codeBg: '#2a231b',
  error: '#ff6b4f',
  errorBand: '#ff6b4f14',
  fixBg: '#7fcdbb12',
}

const FONT = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace"
const CW = 8.4 // one character cell at 14px
const LH = 24
const W_MIN = 720
const PAD = 28
const GUTTER = 4 // characters of line numbers
const TX = PAD + (GUTTER + 2) * CW // x of column 1
// As wide as the longest line drawn: the terminal output, or the diagnostic under the error line.
const W = Math.max(
  W_MIN,
  Math.ceil(2 * PAD + (Math.max(...output.map((l) => [...l].length)) + 2) * CW),
  Math.ceil(TX + 10 + (error.code.length + 2 + error.message.length) * CW + 18 + PAD),
)

/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const fmt = (/** @type {number} */ n) => n.toFixed(1)

/**
 * One run of text pinned to the character grid, so it lines up whatever monospace font the viewer has.
 * @param {number} x @param {number} y @param {string} s @param {string} fill @param {string} [extra]
 */
const run = (x, y, s, fill, extra = '') =>
  `<text x="${fmt(x)}" y="${y}" fill="${fill}" textLength="${fmt([...s].length * CW)}" lengthAdjust="spacing" xml:space="preserve"${extra}>${esc(s)}</text>`

/**
 * A Markdown source line with light highlighting: heading marks, bold labels, code spans.
 * @param {string} line @param {number} x @param {number} y
 */
function markdown(line, x, y) {
  let out = ''
  let col = 0
  /** @param {string} s @param {string} fill @param {string} [extra] */
  const put = (s, fill, extra) => {
    if (s) out += run(x + col * CW, y, s, fill, extra)
    col += [...s].length
  }
  const heading = /^(#+ )(.*)$/.exec(line)
  if (heading) {
    put(heading[1], C.saffron, ' font-weight="700"')
    put(heading[2], C.text, ' font-weight="700"')
    return out
  }
  let rest = line
  if (rest.startsWith('- ')) {
    put('- ', C.faint)
    rest = rest.slice(2)
  }
  for (const part of rest.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (part.startsWith('**')) put(part, C.text, ' font-weight="700"')
    else if (part.startsWith('`')) {
      out += `<rect x="${fmt(x + col * CW - 3)}" y="${y - 15}" width="${fmt([...part].length * CW + 6)}" height="20" rx="4" fill="${C.codeBg}"/>`
      put(part, C.code)
    } else put(part, part.trim() === ',' ? C.faint : C.text)
  }
  return out
}

/** A wavy underline from x0 to x1 at y. @param {number} x0 @param {number} x1 @param {number} y */
function squiggle(x0, x1, y) {
  let d = `M${fmt(x0)} ${y}`
  for (let x = x0, up = true; x < x1; x += 3, up = !up) d += ` L${fmt(Math.min(x + 3, x1))} ${up ? y - 2.5 : y}`
  return `<path d="${d}" fill="none" stroke="${C.error}" stroke-width="1.4" stroke-linejoin="round"/>`
}

// --- layout -----------------------------------------------------------------------------------------------------

const lines = SOURCE.trimEnd().split('\n')
const errLine = error.range.start.line
const BAR = 44
let y = BAR + 30
let body = ''

lines.forEach((line, i) => {
  const n = i + 1
  if (n === errLine) {
    body += `<rect x="0" y="${y - 17}" width="${W}" height="${LH}" fill="${C.errorBand}"/>`
    body += `<rect x="0" y="${y - 17}" width="3" height="${LH}" fill="${C.error}"/>`
  }
  body += run(PAD + (GUTTER - String(n).length) * CW, y, String(n), n === errLine ? C.error : C.faint)
  body += markdown(line, TX, y)
  if (n === errLine) {
    body += squiggle(TX + (error.range.start.column - 1) * CW, TX + (error.range.end.column - 1) * CW, y + 6)
    // The diagnostic, as an editor would show it under the line: the error, then the line with its fix applied.
    y += LH + 6
    const boxX = TX - 8
    const boxH = 2 * LH + 16
    body += `<rect x="${fmt(boxX)}" y="${y - 6}" width="${fmt(W - PAD - boxX)}" height="${boxH}" rx="8" fill="${C.bar}" stroke="${C.rule}"/>`
    body += `<rect x="${fmt(boxX)}" y="${y - 6}" width="3" height="${boxH}" rx="1.5" fill="${C.error}"/>`
    const ix = boxX + 18
    body += run(ix, y + 14, error.code, C.error, ' font-weight="700"')
    body += run(ix + (error.code.length + 2) * CW, y + 14, error.message, C.text)
    body += run(ix, y + 14 + LH, 'fix', C.code, ' font-weight="700"')
    body += `<rect x="${fmt(ix + 5 * CW - 10)}" y="${y + LH - 3}" width="${fmt([...fixedLine].length * CW + 20)}" height="22" rx="4" fill="${C.fixBg}"/>`
    body += markdown(fixedLine, ix + 5 * CW, y + 14 + LH)
    y += boxH
  }
  y += LH
})

// The terminal strip: the command and its output exactly as printed, no colour added to the output.
y += 8
const termTop = y
const termLines = ['$ npx tmd check', ...output]
const termH = termLines.length * LH + 30
let term = `<rect x="0" y="${termTop}" width="${W}" height="${termH}" fill="${C.term}"/>`
term += `<line x1="0" y1="${termTop}" x2="${W}" y2="${termTop}" stroke="${C.rule}"/>`
termLines.forEach((line, i) => {
  const ty = termTop + 30 + i * LH
  if (i === 0) {
    term += run(PAD, ty, '$', C.saffron, ' font-weight="700"')
    term += run(PAD + 2 * CW, ty, line.slice(2), C.text)
  } else term += run(PAD, ty, line, C.text)
})
const H = termTop + termH

// Title bar: the file and its kind on the left, the wordmark on the right.
const bar = [
  `<path d="M0 12a12 12 0 0 1 12-12h${W - 24}a12 12 0 0 1 12 12v${BAR - 12}H0z" fill="${C.bar}"/>`,
  `<line x1="0" y1="${BAR}" x2="${W}" y2="${BAR}" stroke="${C.rule}"/>`,
  run(PAD, 27, FILE, C.text),
  `<rect x="${fmt(PAD + (FILE.length + 2) * CW - 6)}" y="11" width="${fmt(4 * CW + 12)}" height="22" rx="11" fill="none" stroke="${C.saffron}" stroke-opacity="0.55"/>`,
  run(PAD + (FILE.length + 2) * CW, 27, 'note', C.saffron),
  `<text x="${W - PAD}" y="27" fill="${C.muted}" text-anchor="end" font-size="13">typed-<tspan fill="${C.saffron}" font-weight="700">markdown</tspan></text>`,
].join('\n')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}" font-size="14">
<clipPath id="r"><rect width="${W}" height="${H}" rx="12"/></clipPath>
<g clip-path="url(#r)">
<rect width="${W}" height="${H}" fill="${C.bg}"/>
${bar}
${body}
${term}
</g>
</svg>
`

// --- help -------------------------------------------------------------------------------------------------------

const helpRun = spawnSync(process.execPath, ['--input-type=module', '-e', `
  import { run } from ${JSON.stringify(new URL('../src/cli.js', import.meta.url).href)}
  await run(['--help'], { cwd: '.', out: (s) => process.stdout.write(s), err: () => {}, input: async () => '', color: { out: 3, err: 0, columns: 80 } })
`], { encoding: 'utf8' })
if (helpRun.status !== 0) throw new Error(helpRun.stderr)

/** The help's lines as runs of { text, fill, bold }, from its SGR escapes (reset, bold, 24-bit foreground). */
const helpLines = helpRun.stdout.replace(/^\n/, '').trimEnd().split('\n').map((line) => {
  /** @type {{ text: string, fill: string, bold: boolean }[]} */
  const runs = []
  let fill = C.text
  let bold = false
  for (const m of line.matchAll(/\x1b\[([0-9;]*)m|([^\x1b]+)/g)) {
    if (m[2] !== undefined) runs.push({ text: m[2], fill, bold })
    else if (m[1] === '0' || m[1] === '') [fill, bold] = [C.text, false]
    else {
      const p = m[1].split(';').map(Number)
      bold = p[0] === 1
      const at = p.indexOf(38)
      if (at >= 0 && p[at + 1] === 2) fill = `rgb(${p[at + 2]},${p[at + 3]},${p[at + 4]})`
    }
  }
  return runs
})

const HELP_W = Math.ceil(2 * PAD + 82 * CW)
const HELP_LH = 21
const HELP_BAR = 36
const HELP_H = HELP_BAR + 22 + helpLines.length * HELP_LH + 18
let help = ''
helpLines.forEach((runs, i) => {
  const ly = HELP_BAR + 30 + i * HELP_LH
  let col = 0
  for (const r of runs) {
    // ▌ is drawn as a bar so it joins across lines; a font's block glyph leaves gaps.
    if (r.text === '▌') help += `<rect x="${fmt(PAD + col * CW)}" y="${ly - 15}" width="${fmt(CW / 2)}" height="${HELP_LH}" fill="${r.fill}"/>`
    else if (r.text.trim()) help += run(PAD + col * CW, ly, r.text, r.fill, r.bold ? ' font-weight="700"' : '')
    col += [...r.text].length
  }
})
const helpSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${HELP_W}" height="${HELP_H}" viewBox="0 0 ${HELP_W} ${HELP_H}" font-family="${FONT}" font-size="14">
<clipPath id="r"><rect width="${HELP_W}" height="${HELP_H}" rx="12"/></clipPath>
<g clip-path="url(#r)">
<rect width="${HELP_W}" height="${HELP_H}" fill="${C.term}"/>
<rect width="${HELP_W}" height="${HELP_BAR}" fill="${C.bar}"/>
<line x1="0" y1="${HELP_BAR}" x2="${HELP_W}" y2="${HELP_BAR}" stroke="${C.rule}"/>
${run(PAD, 23, '$', C.saffron, ' font-weight="700"')}${run(PAD + 2 * CW, 23, 'tmd --help', C.text)}
${help}
</g>
</svg>
`

// --- write ------------------------------------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true })
for (const [name, text] of [['hero', svg], ['help', helpSvg]]) {
  writeFileSync(join(outDir, `${name}.svg`), text)
  const png = spawnSync('rsvg-convert', ['--zoom', '2', '-o', join(outDir, `${name}.png`), join(outDir, `${name}.svg`)])
  console.log(`wrote .github/media/${name}.svg${png.status === 0 ? ` and ${name}.png` : ' (rsvg-convert not found, no PNG)'}`)
}
