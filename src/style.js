// The look of `tmd --help` (and of `tmd` with no command) on a terminal: a banner written as a small Markdown
// document, and the usage with Markdown-style headings. Only the help is styled; every other output stays plain, and
// the help itself is plain (exactly USAGE) when colour is off.

/**
 * @typedef {0 | 2 | 3} Depth  0 no colour, 2 the xterm 256-colour palette, 3 24-bit colour
 * @typedef {{ name: string, args: string, about: string }} Command
 */

// Espresso paper, saffron ink: the palette of the README image (scripts/hero.mjs).
const SAFFRON = [244, 165, 46]
const AMBER = [214, 140, 40]
const TEAL = [127, 205, 187]
const CREAM = [239, 229, 213]
const MUTED = [171, 156, 136]
const FAINT = [150, 136, 116]
const CORAL = [255, 132, 104]

/**
 * How much colour a stream takes. `NO_COLOR` (non-empty) turns colour off and wins; `FORCE_COLOR` turns it on
 * (`0` off); otherwise a terminal gets colour unless `TERM` is `dumb`.
 * @param {Record<string, string | undefined>} env
 * @param {boolean} isTTY
 * @returns {Depth}
 */
export function colorDepth(env, isTTY) {
  if (env.NO_COLOR) return 0
  const force = env.FORCE_COLOR
  if (force === '0' || force === 'false') return 0
  if (force === undefined && (!isTTY || env.TERM === 'dumb')) return 0
  if (force === '3' || env.COLORTERM === 'truecolor' || env.COLORTERM === '24bit') return 3
  return 2
}

/** The nearest colour of the xterm 6×6×6 cube or grey ramp. @param {number[]} rgb */
function to256([r, g, b]) {
  if (Math.max(r, g, b) - Math.min(r, g, b) < 12) {
    const grey = Math.round(((r + g + b) / 3 - 8) / 10)
    return grey < 0 ? 16 : grey > 23 ? 231 : 232 + grey
  }
  const step = (/** @type {number} */ v) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)))
  return 16 + 36 * step(r) + 6 * step(g) + step(b)
}

/** @param {Depth} depth */
function painter(depth) {
  /** @param {number[]} rgb @param {string} s @param {boolean} [bold] */
  const paint = (rgb, s, bold = false) => {
    if (depth === 0 || s === '') return s
    const fg = depth === 3 ? `38;2;${rgb.join(';')}` : `38;5;${to256(rgb)}`
    return `\x1b[${bold ? '1;' : ''}${fg}m${s}\x1b[0m`
  }
  return paint
}

/**
 * The banner: a Markdown document about the tool, with a saffron bar down its left edge.
 * @param {Depth} depth @param {string} version
 */
export function banner(depth, version) {
  const p = painter(depth)
  const bar = [SAFFRON, SAFFRON, [236, 156, 42], [226, 148, 41], AMBER]
  /** @param {string} label @param {string} value */
  const field = (label, value) => `${p(FAINT, '-')} ${p(FAINT, '**')}${p(CREAM, `${label}:`, true)}${p(FAINT, '**')} ${value}`
  /** @param {string} s */
  const code = (s) => `${p(FAINT, '`')}${p(TEAL, s)}${p(FAINT, '`')}`
  const lines = [
    `${p(SAFFRON, '#', true)} ${p(CREAM, 'typed-markdown', true)}${version ? `  ${p(FAINT, `v${version}`)}` : ''}`,
    '',
    field('Reads', p(MUTED, 'plain GitHub Markdown, against a schema')),
    field('Dropped', code('nothing')),
    field('Misread', code('nothing')),
  ]
  return `\n${lines.map((l, i) => `  ${p(bar[i], '▌')} ${l}`.trimEnd()).join('\n')}\n`
}

/**
 * The usage, styled: `## ` headings, commands in saffron, required arguments in teal, optional ones muted.
 * Descriptions share one column and wrap under themselves to fit the terminal's width.
 * @param {Depth} depth
 * @param {{ commands: Command[], options: [string, string][], exits: [string, string][] }} usage
 * @param {string} version  '' to leave it out
 * @param {number} [columns]  the terminal's width
 */
export function styledUsage(depth, { commands, options, exits }, version, columns = 80) {
  const p = painter(depth)
  const INDENT = 5
  /** @param {string} s */
  const heading = (s) => `  ${p(AMBER, '##')} ${p(CREAM, s, true)}`
  /** @param {string} args */
  const argsOf = (args) => args.split(/(<[^>]+>|\[[^\]]+\])/).map((t) => p(t.startsWith('<') ? TEAL : MUTED, t)).join('')
  const col = INDENT + Math.max(...commands.map((c) => `${c.name} ${c.args}`.length), ...options.map(([o]) => o.length)) + 3
  /** @param {string} about */
  const wrap = (about) => {
    const lines = ['']
    for (const word of about.split(' ')) {
      const last = lines.length - 1
      if (lines[last] && col + lines[last].length + 1 + word.length > Math.max(columns, col + 30)) lines.push(word)
      else lines[last] = lines[last] ? `${lines[last]} ${word}` : word
    }
    return lines.map((l) => p(MUTED, l)).join(`\n${' '.repeat(col)}`)
  }
  /** @param {string} left  painted @param {number} width  its visible width @param {string} about */
  const row = (left, width, about) => `${' '.repeat(INDENT)}${left}${' '.repeat(col - INDENT - width)}${wrap(about)}`
  const exitColour = [TEAL, CORAL, CREAM]
  return [
    banner(depth, version),
    heading('Usage'),
    `${' '.repeat(INDENT)}${p(SAFFRON, 'tmd', true)} ${argsOf('<command> [options]')}`,
    '',
    heading('Commands'),
    ...commands.map((c) => row(`${p(SAFFRON, c.name, true)} ${argsOf(c.args)}`, `${c.name} ${c.args}`.length, c.about)),
    '',
    heading('Options'),
    ...options.map(([o, about]) => {
      const [flag, ...rest] = o.split(' ')
      return row(`${p(CREAM, flag, true)}${rest.length ? ` ${argsOf(rest.join(' '))}` : ''}`, o.length, about)
    }),
    '',
    heading('Exit codes'),
    `${' '.repeat(INDENT)}${exits.map(([c, about], i) => `${p(exitColour[i] ?? CREAM, c, true)} ${p(MUTED, about)}`).join(p(FAINT, '  ·  '))}`,
    '',
  ].join('\n')
}
