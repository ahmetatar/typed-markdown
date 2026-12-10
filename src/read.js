// L2: the reader's machinery. A document is read as nested regions (the document, a section, a fields list, a field
// value…). Each region has a schema path. Region readers take a list of mdast nodes and must account for every one of
// them (the consumption ledger): a node is either read into the value or reported. Nodes left over are reported as
// unexpected, so nothing in a structured region is skipped silently (G2). The combinators in schema/ hold the
// per-kind reading; this file holds what they share.

import { decode, pointAt } from './source.js'
import { parse } from './parse.js'
import { sortErrors } from './diagnostics.js'

/**
 * @typedef {import('mdast').Nodes} Node
 * @typedef {import('mdast').RootContent} Block
 * @typedef {import('mdast').PhrasingContent} Part
 * @typedef {import('./diagnostics.js').TmdError} TmdError
 *
 * @typedef {object} Region
 * @property {string} path
 * @property {number} start
 * @property {number} end
 * @property {boolean} free       a prose() region: anything goes
 * @property {boolean} swallowed  an unclosed fence or comment ate part of it: nothing is reported missing
 * @property {Region | undefined} parent
 * @property {string} [kind]       'token' for the code span of a token value (used by the property tests)
 *
 * @typedef {object} Span  inline content: the value of a field, a list item, a heading or a table cell
 * @property {Part[]} parts
 * @property {number} start  offset where the content starts (after a label and its space)
 * @property {number} end
 *
 * @typedef {object} Link  a path or ref token value, checked across files by the project layer
 * @property {any} schema    the path(), paths(), ref() or refs() schema
 * @property {string} value
 * @property {number} start  offsets of the code span
 * @property {number} end
 * @property {string} path
 *
 * @typedef {{ replacement: string, start?: number, end?: number }} FixAt
 * @typedef {{ fix?: FixAt, expected?: string, found?: string }} ErrorExtra
 */

/** Returned by a reader when the region or value had an error; the caller leaves it out of the value. */
export const FAIL = Symbol('fail')
/** Returned by a region reader when the region holds nothing. */
export const ABSENT = Symbol('absent')

/** @param {Node} n */
export const startOf = (n) => /** @type {number} */ (n.position?.start.offset)
/** @param {Node} n */
export const endOf = (n) => /** @type {number} */ (n.position?.end.offset)

export class Context {
  /**
   * @param {import('./source.js').Source} source
   * @param {{ file?: string }} opts
   */
  constructor(source, opts) {
    this.source = source
    this.text = source.text
    this.file = opts.file
    /** @type {TmdError[]} */
    this.errors = []
    /** @type {Region[]} */
    this.regions = []
    /** @type {Link[]} */
    this.links = []
    /** Runs of consecutive U+FFFD (M-35), as [start, end) offsets. */
    this.corruptRuns = runs(source.issues.map((i) => i.offset))
    /** @type {Map<number, number>} offset → code point, for M-03 */
    this.suspicious = new Map(source.suspicious.map((s) => [s.offset, s.codePoint]))
  }

  /** @param {number} offset */
  point(offset) {
    return pointAt(this.source, offset)
  }

  /**
   * @param {string} code
   * @param {string} path
   * @param {number} start
   * @param {number} end
   * @param {string} message
   * @param {ErrorExtra} [extra]
   */
  error(code, path, start, end, message, extra = {}) {
    /** @type {TmdError} */
    const err = { code, range: { start: this.point(start), end: this.point(end) }, path, message }
    if (this.file !== undefined) err.file = this.file
    if (extra.expected !== undefined) err.expected = extra.expected
    if (extra.found !== undefined) err.found = extra.found
    if (extra.fix) {
      const f = extra.fix
      err.fix = { range: { start: this.point(f.start ?? start), end: this.point(f.end ?? end) }, replacement: f.replacement }
    }
    this.errors.push(err)
  }

  /**
   * @param {Region | undefined} parent
   * @param {string} path
   * @param {number} start
   * @param {number} end
   * @param {boolean} [free]
   * @returns {Region}
   */
  region(parent, path, start, end, free = false) {
    /** @type {Region} */
    const r = { path, start, end, free, swallowed: false, parent }
    this.regions.push(r)
    return r
  }

  /** An unclosed fence or comment ate the rest of `region` and of every region around it. @param {Region} region */
  swallow(region) {
    /** @type {Region | undefined} */
    let r = region
    for (; r; r = r.parent) r.swallowed = true
  }

  /** The range holds a U+FFFD; the M-35 error is raised once for the whole file, so the caller just stops. */
  corrupt(/** @type {number} */ start, /** @type {number} */ end) {
    return this.corruptRuns.some(([s, e]) => s < end && e > start)
  }

  /** @param {number} start @param {number} end */
  slice(start, end) {
    return this.text.slice(start, end)
  }

  /** The file's dominant line ending, for fixes that insert lines (M-02). */
  get eol() {
    return this.source.eol
  }
}

/**
 * Groups sorted offsets into runs of consecutive ones.
 * @param {number[]} offsets
 * @returns {[number, number][]}
 */
function runs(offsets) {
  /** @type {[number, number][]} */
  const out = []
  for (const o of offsets) {
    const last = out[out.length - 1]
    if (last && last[1] === o) last[1] = o + 1
    else out.push([o, o + 1])
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Characters (M-03)

/** Space-like characters become a space in a fix; every other suspicious character is removed. */
const SPACE_LIKE = (/** @type {number} */ cp) =>
  cp === 0x00a0 || (cp >= 0x2000 && cp <= 0x200a) || cp === 0x202f || cp === 0x205f || cp === 0x3000

/**
 * Reports every suspicious character in [start, end) and returns how many there were.
 * @param {Context} ctx
 * @param {string} path
 * @param {number} start
 * @param {number} end
 */
export function reportSuspicious(ctx, path, start, end) {
  let n = 0
  for (let o = start; o < end; o++) {
    const cp = ctx.suspicious.get(o)
    if (cp === undefined) continue
    n++
    const hex = cp.toString(16).toUpperCase().padStart(4, '0')
    const space = SPACE_LIKE(cp)
    ctx.error('suspicious-char', path, o, o + 1, `U+${hex} looks like ${space ? 'a space' : 'nothing'} but does not match`, {
      found: `U+${hex}`,
      fix: { replacement: space ? ' ' : '' },
    })
  }
  return n
}

/** A name with its suspicious characters replaced as their fix would, then trimmed. @param {string} s */
export function normalizeName(s) {
  let out = ''
  for (const ch of s) {
    const cp = /** @type {number} */ (ch.codePointAt(0))
    if (SPACE_LIKE(cp)) out += ' '
    else if (!isInvisible(cp)) out += ch
  }
  return out.trim()
}

/** @param {number} cp */
function isInvisible(cp) {
  return (
    cp === 0x00ad || cp === 0x180e || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x2028 && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) || cp === 0xfeff
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Text of nodes

/**
 * The text of inline nodes, with code spans unwrapped and line endings as "\n".
 * @param {readonly Node[]} nodes
 * @returns {string}
 */
export function plainOf(nodes) {
  let out = ''
  for (const n of nodes) {
    if (n.type === 'text' || n.type === 'inlineCode') out += n.value
    else if (n.type === 'break') out += '\n'
    else if (n.type === 'image' || n.type === 'imageReference') out += n.alt ?? ''
    else if ('children' in n) out += plainOf(n.children)
  }
  return out.replace(/\r\n?/g, '\n')
}

/**
 * Source of an inline region as written, with line endings as "\n" and the indentation of continuation lines
 * removed (it is not part of the content in CommonMark).
 * @param {Context} ctx
 * @param {number} start
 * @param {number} end
 */
export function inlineMd(ctx, start, end) {
  return ctx.slice(start, end).replace(/\r\n?/g, '\n').replace(/\n[ \t]+/g, '\n')
}

/** Source of block content, with line endings as "\n". @param {Context} ctx @param {number} start @param {number} end */
export function blockMd(ctx, start, end) {
  return ctx.slice(start, end).replace(/\r\n?/g, '\n')
}

/**
 * A copy of a text part without its first `n` characters. Only used to drop the single space that separates a label,
 * keyword or token from what follows (SPEC.md section 3, region walk rule 1).
 * @param {Context} ctx
 * @param {import('mdast').Text} part
 * @param {number} n
 * @returns {import('mdast').Text}
 */
export function dropLeading(ctx, part, n) {
  const start = startOf(part) + n
  return { type: 'text', value: part.value.slice(n), position: { start: ctx.point(start), end: ctx.point(endOf(part)) } }
}

/**
 * The content after a label, keyword or token, without the one space that separates them (SPEC.md section 3,
 * region walk rule 1). `gap` is set when that space is missing or doubled: the range of the spaces actually there (empty when
 * none), which the caller reports as `spacing`. Content that is only spaces is empty.
 * @param {Context} ctx
 * @param {Part[]} rest  the parts after the label
 * @param {number} at    offset just after the label
 * @param {number} end   end of the enclosing paragraph, heading or cell content
 * @returns {{ span: Span, gap: [number, number] | null }}
 */
export function afterSpace(ctx, rest, at, end) {
  const first = rest[0]
  if (!first) return { span: { parts: [], start: at, end: Math.max(at, end) }, gap: null }
  if (first.type !== 'text') return { span: { parts: rest, start: at, end }, gap: [at, at] }
  const s = startOf(first)
  let k = 0
  while (k < first.value.length && first.value[k] === ' ' && ctx.text[s + k] === ' ') k++
  const parts = k === first.value.length ? rest.slice(1) : k > 0 ? [dropLeading(ctx, first, k), ...rest.slice(1)] : rest
  if (parts.length === 0) return { span: { parts, start: s + k, end: Math.max(s + k, end) }, gap: null }
  return { span: { parts, start: startOf(parts[0]), end }, gap: k === 1 ? null : [s, s + k] }
}

/**
 * Reports a `spacing` error for a gap returned by afterSpace.
 * @param {Context} ctx
 * @param {string} path
 * @param {[number, number]} gap
 * @param {string} after  what the space follows, for the message
 */
export function reportSpacing(ctx, path, gap, after) {
  const [s, e] = gap
  ctx.error('spacing', path, s, e, `${after} must be followed by exactly one space`, {
    expected: 'one space',
    found: e === s ? 'no space' : `${e - s} spaces`,
    fix: { replacement: ' ' },
  })
}

/**
 * Reports every HTML comment among the parts of a value (M-28) and returns whether there was one.
 * @param {Context} ctx
 * @param {Span} span
 * @param {string} path
 */
export function reportInlineComments(ctx, span, path) {
  let found = false
  for (const p of span.parts) {
    if (p.type === 'html' && p.value.startsWith('<!--')) {
      found = true
      ctx.error('inline-comment', path, startOf(p), endOf(p), 'a comment inside a value is not allowed; put it on a line of its own')
    }
  }
  return found
}

/**
 * The inline content of a heading, paragraph or table cell as a span.
 * @param {import('mdast').Heading | import('mdast').Paragraph | import('mdast').TableCell} node
 * @returns {Span}
 */
export function spanOf(node) {
  const kids = node.children
  if (kids.length === 0) return { parts: [], start: endOf(node), end: endOf(node) }
  return { parts: kids, start: startOf(kids[0]), end: endOf(kids[kids.length - 1]) }
}

// ---------------------------------------------------------------------------------------------------------------
// Blocks every structured region treats the same way: comments (M-28, M-34), fences (M-26, M-34)

/**
 * @param {Context} ctx
 * @param {Node} node  an html node
 * @returns {null | { kind: 'closed' } | { kind: 'trailing', at: number } | { kind: 'unclosed' }}
 */
export function commentKind(ctx, node) {
  if (node.type !== 'html') return null
  const s = startOf(node)
  const src = ctx.slice(s, endOf(node))
  if (!src.startsWith('<!--')) return null
  let close
  if (src.startsWith('<!-->')) close = 5
  else if (src.startsWith('<!--->')) close = 6
  else {
    const i = src.indexOf('-->', 4)
    if (i < 0) return { kind: 'unclosed' }
    close = i + 3
  }
  return src.slice(close).trim() === '' ? { kind: 'closed' } : { kind: 'trailing', at: s + close }
}

const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})/
const FENCE_CLOSE = /^[ \t>]*(`{3,}|~{3,})[ \t]*$/

/**
 * @param {Context} ctx
 * @param {import('mdast').Code} node
 * @returns {'indented' | 'closed' | 'unclosed'}
 */
export function fenceKind(ctx, node) {
  const lines = ctx.slice(startOf(node), endOf(node)).split(/\r\n|\r|\n/)
  const open = FENCE_OPEN.exec(lines[0])
  if (!open) return 'indented'
  if (lines.length < 2) return 'unclosed'
  const close = FENCE_CLOSE.exec(lines[lines.length - 1])
  return close && close[1][0] === open[1][0] && close[1].length >= open[1].length ? 'closed' : 'unclosed'
}

/**
 * Tracks which nodes of a structured region were accounted for. `close` reports the rest as unexpected (G2).
 */
export class Ledger {
  /**
   * @param {Context} ctx
   * @param {Region} region
   */
  constructor(ctx, region) {
    this.ctx = ctx
    this.region = region
    /** @type {Set<Node>} */
    this.taken = new Set()
  }

  /** @param {Node} node */
  take(node) {
    this.taken.add(node)
  }

  /**
   * Handles the blocks every structured region treats alike, and returns the others in order. Clean comments are
   * taken with no value; a comment with trailing text, an unclosed comment or fence and an indented code block are
   * reported. `codeLang` is set when the region expects a code block: an indented one then gets a fix (M-26).
   * @param {readonly Node[]} nodes
   * @param {{ codeLang?: string | null }} [opts]
   * @returns {Block[]}
   */
  sift(nodes, opts = {}) {
    const ctx = this.ctx
    const path = this.region.path
    /** @type {Block[]} */
    const out = []
    for (const node of nodes) {
      const c = commentKind(ctx, node)
      if (c) {
        this.take(node)
        if (c.kind === 'trailing') {
          ctx.error('comment-trailing-text', path, c.at, endOf(node), 'text after "-->" is part of the comment, so it is not read', {
            expected: 'nothing after "-->" on its line',
          })
        } else if (c.kind === 'unclosed') {
          ctx.error('unclosed-comment', path, startOf(node), endOf(node), 'this comment is never closed, so it hides the rest of the document', {
            expected: '-->',
          })
          ctx.swallow(this.region)
        }
        continue
      }
      if (node.type === 'code') {
        const k = fenceKind(ctx, node)
        if (k === 'unclosed') {
          this.take(node)
          ctx.error('unclosed-fence', path, startOf(node), endOf(node), 'this code fence is never closed, so it swallows the rest of the document')
          ctx.swallow(this.region)
          continue
        }
        if (k === 'indented') {
          this.take(node)
          const lang = opts.codeLang
          const eol = ctx.eol
          ctx.error('indented-code', path, startOf(node), endOf(node), 'indented code blocks are not read; use a fenced block', {
            expected: 'a fenced code block',
            ...(lang !== undefined && { fix: { replacement: '```' + (lang ?? '') + eol + node.value.replace(/\n/g, eol) + eol + '```' } }),
          })
          continue
        }
      }
      out.push(/** @type {Block} */ (node))
    }
    return out
  }

  /** @param {Node} node */
  unexpected(node) {
    this.take(node)
    const what = describeNode(node)
    this.ctx.error('unexpected-node', this.region.path, startOf(node), endOf(node), `${what} has no place here`, { found: what })
  }

  /** Reports every node not taken. @param {readonly Node[]} nodes */
  close(nodes) {
    for (const n of nodes) if (!this.taken.has(n)) this.unexpected(n)
  }
}

/** @param {Node} node */
function describeNode(node) {
  switch (node.type) {
    case 'heading':
      return `a level ${node.depth} heading`
    case 'paragraph':
      return 'a paragraph'
    case 'list':
      return node.ordered ? 'a numbered list' : 'a bullet list'
    case 'code':
      return 'a code block'
    case 'blockquote':
      return 'a blockquote'
    case 'html':
      return 'raw HTML'
    case 'definition':
      return 'a link reference definition'
    case 'footnoteDefinition':
      return 'a footnote definition'
    case 'thematicBreak':
      return 'a thematic break'
    case 'table':
      return 'a table'
    default:
      return `a ${node.type} node`
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Paths

/** @param {string} parent @param {string} key */
export const join = (parent, key) => (parent === '' ? key : `${parent}.${key}`)

/** @param {string} parent @param {string} id */
export const item = (parent, id) => `${parent}[${id}]`

// ---------------------------------------------------------------------------------------------------------------
// Entry points

/**
 * @typedef {object} ReadOptions
 * @property {string} [file]  put into every error
 *
 * @typedef {object} ReadResult
 * @property {any} value       undefined when the document is not a document at all (no root)
 * @property {TmdError[]} errors
 */

/**
 * Reads a document against a schema. Never throws for any input text; throws a TypeError for a schema that is not a
 * doc().
 * @param {string | Uint8Array} input
 * @param {any} schema  a doc() schema
 * @param {ReadOptions} [opts]
 * @returns {ReadResult}
 */
export function read(input, schema, opts = {}) {
  return readWithRegions(input, schema, opts).result
}

/**
 * read() plus the regions it walked; used by the property tests to find structured regions.
 * @param {string | Uint8Array} input
 * @param {any} schema
 * @param {ReadOptions} [opts]
 */
export function readWithRegions(input, schema, opts = {}) {
  if (!schema || schema.kind !== 'doc') throw new TypeError('read: the schema must be a doc()')
  const source = decode(input)
  const ctx = new Context(source, opts)
  const tree = parse(source.text)
  const root = ctx.region(undefined, '', 0, source.text.length)
  const value = schema.readDoc(ctx, tree, root)
  for (const [s, e] of ctx.corruptRuns) {
    const n = e - s
    ctx.error('invalid-utf8', pathAt(ctx, s), s, e, `${n === 1 ? 'a replacement character' : `${n} replacement characters`} (U+FFFD): the file's bytes were not valid UTF-8 here, or the text was already damaged`, {
      found: 'U+FFFD',
    })
  }
  return { result: { value, errors: sortErrors(ctx.errors) }, regions: ctx.regions, source, tree, ctx }
}

/**
 * Errors only.
 * @param {string | Uint8Array} input
 * @param {any} schema
 * @param {ReadOptions} [opts]
 */
export function check(input, schema, opts = {}) {
  return read(input, schema, opts).errors
}

/**
 * Path of the innermost region holding an offset: the smallest one, the later of two equal ones.
 * @param {Context} ctx
 * @param {number} offset
 */
function pathAt(ctx, offset) {
  let best = ctx.regions[0]
  for (const r of ctx.regions) {
    if (r.start <= offset && offset < r.end && r.end - r.start <= best.end - best.start) best = r
  }
  return best.path
}
