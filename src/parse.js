// L1: text → mdast. GFM (tables, task lists, strikethrough, autolink literals, footnotes) on top of CommonMark, from
// the bundled micromark/mdast packages. Every node has position.start/end with line, column and offset; offsets are
// UTF-16 offsets into the text passed in (Source.text, so without a BOM), and are exact for CRLF input.

import { fromMarkdown, gfm, gfmFromMarkdown } from './vendor/mdast.js'
import { lineStartsOf, pointAt } from './source.js'

/** @typedef {import('mdast').Root} Root */
/** @typedef {import('mdast').Nodes} Node */

// Post-parse transforms are dropped. The only one, mdast-util-gfm-autolink-literal's, rewrites text nodes by regex
// and creates link nodes without positions (e.g. for "www."), which no error could point at. Autolink literals that
// the tokenizer recognises still become positioned link nodes.
const MDAST_EXTENSIONS = gfmFromMarkdown().map((ext) => ({ ...ext, transforms: [] }))
const EXTENSIONS = [gfm()]

// Nodes whose children are blocks. Only block ranges are trimmed (see trimEnd).
const BLOCK_PARENTS = new Set(['root', 'blockquote', 'list', 'listItem', 'footnoteDefinition'])
const PREFIX = new Set([' ', '\t', '>'])
const SPACE = new Set([' ', '\t'])

/**
 * @param {string} text
 * @returns {Root}
 */
export function parse(text) {
  const tree = fromMarkdown(text, { extensions: EXTENSIONS, mdastExtensions: MDAST_EXTENSIONS })
  // micromark skips a leading U+FEFF and counts offsets from the character after it. decode() has already removed
  // the real BOM, so this is a second one (listed as suspicious); its offsets are shifted back onto the text.
  const shift = text.charCodeAt(0) === 0xfeff ? 1 : 0
  /** @param {import('unist').Point} point */
  const at = (point) => /** @type {number} */ (point.offset) + shift
  // Offsets are the parser's; line and column are recomputed from them with our own line map. The parser's own
  // line/column can be wrong: mdast-util-gfm-task-list-item moves a paragraph start by one column even when the
  // checkbox is followed by a line ending ("- [x]\nb").
  const map = { text, lineStarts: lineStartsOf(text) }
  /**
   * @param {Node} node
   * @param {number} maxEnd  the parent's end, or the next sibling's start if that is earlier
   * @param {boolean} block  the node is a block (its parent holds blocks)
   */
  const fix = (node, maxEnd, block) => {
    const p = /** @type {import('unist').Position} */ (node.position)
    // A child never starts after its parent's end: "[^1]: \n\n\t> \nx\n" gives the footnote definition 0..6 and its
    // empty blockquote 9..9. Such a child is kept, empty, at the parent's end.
    const start = Math.min(at(p.start), maxEnd)
    // Siblings never overlap: "1. ```\n1." gives the first item 0..9, past the second item's start at 7.
    let end = Math.max(start, Math.min(at(p.end), maxEnd))
    if (block) end = trimEnd(text, start, end, node.type === 'blockquote' ? SPACE : PREFIX)
    const kids = 'children' in node ? /** @type {Node[]} */ (node.children) : []
    const nextStarts = kids.map((k) => at(/** @type {import('unist').Position} */ (k.position).start))
    node.position = { start: pointAt(map, start), end: pointAt(map, end) }
    const blocks = BLOCK_PARENTS.has(node.type)
    kids.forEach((child, i) => fix(child, i + 1 < kids.length ? Math.min(end, nextStarts[i + 1]) : end, blocks))
  }
  crlfAfterBox(text, tree, at)
  fix(tree, text.length, false)
  if (shift) tree.position = { start: pointAt(map, 0), end: /** @type {any} */ (tree.position).end }
  return tree
}

/**
 * mdast-util-gfm-task-list-item drops the one character after a task's checkbox. After "[ ]\r\n" (or "[ ] \r\n")
 * that is not the whole line ending, so the paragraph starts with a text node holding "\n", where LF input has none.
 * The LF is dropped too, so CRLF and LF input give the same tree (L7; found by the phase 4 generator).
 * @param {string} text
 * @param {import('mdast').Nodes} node
 * @param {(p: import('unist').Point) => number} at
 */
function crlfAfterBox(text, node, at) {
  if (node.type === 'listItem' && typeof node.checked === 'boolean' && node.children[0]?.type === 'paragraph') {
    const para = node.children[0]
    const head = para.children[0]
    const p = /** @type {import('unist').Position} */ (head?.position)
    if (head?.type === 'text' && head.value.startsWith('\n') && text[at(p.start) - 1] === '\r') {
      head.value = head.value.slice(1)
      p.start = { ...p.start, offset: /** @type {number} */ (p.start.offset) + 1 }
      if (head.value === '') para.children.shift()
      const first = para.children[0]
      if (first) para.position = { start: { .../** @type {import('unist').Position} */ (first.position).start }, end: /** @type {import('unist').Position} */ (para.position).end }
    }
  }
  if ('children' in node) for (const child of node.children) crlfAfterBox(text, child, at)
}

/**
 * A block ends at its last content character. micromark lets a block run on past it when a flow construct inside a
 * container is closed by the end of the container (an unclosed fence or HTML comment): "- ```\n  - c" gives the
 * first item "- ```\n  ", and an unclosed fence at the end of the file keeps the trailing line endings. Lines at the
 * end of the range that hold only a container prefix (spaces, tabs, and `>` unless the node is the blockquote that
 * owns them) are cut off, with the line ending before them.
 * @param {string} text
 * @param {number} start
 * @param {number} end
 * @param {Set<string>} prefix
 */
function trimEnd(text, start, end, prefix) {
  for (;;) {
    let i = end
    while (i > start && prefix.has(text[i - 1])) i--
    if (i === start || (text[i - 1] !== '\n' && text[i - 1] !== '\r')) return end
    end = i - 1 // cuts one character; for CRLF the next round cuts the CR
  }
}
