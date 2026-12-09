// Parser spike checks (IMPLEMENTATION.md, phase 1), shared by test/unit (against src/) and test/dist (against the
// bundle). Expected slices are written by hand from the Markdown below, not copied from parser output.

import assert from 'node:assert/strict'

/** @typedef {{ decode: typeof import('../../src/source.js').decode, pointAt: typeof import('../../src/source.js').pointAt, parse: typeof import('../../src/parse.js').parse }} Api */
/** @typedef {import('mdast').Nodes} Node */

export const DOC = [
  '# `AC-01` Title',
  '',
  '- **Type:** `integration`',
  '- **Tests:** `a.test.js`, `b.test.js`',
  '',
  '<!-- template note -->',
  '',
  '```js',
  '# not a heading',
  '```',
  '',
  'Plain **Given** text.',
  '',
  '| Name | Kind |',
  '|---|---|',
  '| `x` | one |',
  '',
].join('\n')

/** Every node of each type, in document order, as the exact source text it spans. */
const EXPECTED = {
  heading: ['# `AC-01` Title'],
  listItem: ['- **Type:** `integration`', '- **Tests:** `a.test.js`, `b.test.js`'],
  strong: ['**Type:**', '**Tests:**', '**Given**'],
  inlineCode: ['`AC-01`', '`integration`', '`a.test.js`', '`b.test.js`', '`x`'],
  paragraph: ['**Type:** `integration`', '**Tests:** `a.test.js`, `b.test.js`', 'Plain **Given** text.'],
  table: ['| Name | Kind |\n|---|---|\n| `x` | one |'],
  tableRow: ['| Name | Kind |', '| `x` | one |'],
  html: ['<!-- template note -->'],
  code: ['```js\n# not a heading\n```'],
}

/**
 * @param {Node} node
 * @param {(n: Node) => void} visit
 */
export function walk(node, visit) {
  visit(node)
  if ('children' in node) for (const child of node.children) walk(child, visit)
}

/**
 * @param {import('mdast').Root} tree
 * @param {string} type
 */
function ofType(tree, type) {
  /** @type {Node[]} */
  const found = []
  walk(tree, (n) => {
    if (n.type === type) found.push(n)
  })
  return found
}

/**
 * @param {Api} api
 * @param {(name: string, fn: () => void) => unknown} test
 */
export function parseSuite(api, test) {
  const variants = [
    { name: 'LF', input: DOC, eol: '\n' },
    { name: 'CRLF', input: DOC.replaceAll('\n', '\r\n'), eol: '\r\n' },
    { name: 'BOM + CRLF', input: '\uFEFF' + DOC.replaceAll('\n', '\r\n'), eol: '\r\n' },
  ]

  for (const v of variants) {
    for (const [type, slices] of Object.entries(EXPECTED)) {
      test(`parse: ${type} offsets are exact (${v.name})`, () => {
        const source = api.decode(v.input)
        const tree = api.parse(source.text)
        const nodes = ofType(tree, type)
        const actual = nodes.map((n) => source.text.slice(n.position?.start.offset, n.position?.end.offset))
        assert.deepEqual(
          actual,
          slices.map((s) => s.replaceAll('\n', v.eol)),
        )
        // The parser's line/column agree with our own offset map, so errors can be placed from offsets alone.
        for (const n of nodes) {
          const { start, end } = /** @type {import('unist').Position} */ (n.position)
          assert.deepEqual(api.pointAt(source, /** @type {number} */ (start.offset)), start)
          assert.deepEqual(api.pointAt(source, /** @type {number} */ (end.offset)), end)
        }
      })
    }
  }

  test('parse: headings inside a fence or an HTML comment are not headings (R-03)', () => {
    const tree = api.parse('<!--\n### `AC-09` hidden\n-->\n\n```\n### `AC-08` fenced\n```\n')
    assert.deepEqual(ofType(tree, 'heading'), [])
  })

  test('parse: a leading U+FEFF left after decode (a second BOM) does not shift positions', () => {
    const source = api.decode('\uFEFF\uFEFF# T\r\nx')
    assert.equal(source.text, '\uFEFF# T\r\nx')
    const tree = api.parse(source.text)
    assert.deepEqual(tree.position, { start: { line: 1, column: 1, offset: 0 }, end: { line: 2, column: 2, offset: 7 } })
    const [heading] = ofType(tree, 'heading')
    assert.deepEqual(heading.position, { start: { line: 1, column: 2, offset: 1 }, end: { line: 1, column: 5, offset: 4 } })
    const [para] = ofType(tree, 'paragraph')
    assert.deepEqual(para.position, { start: { line: 2, column: 1, offset: 6 }, end: { line: 2, column: 2, offset: 7 } })
  })

  test('parse: line and column agree with the offset after a task checkbox followed by a line ending', () => {
    const [para] = ofType(api.parse('- [x]\nb\n'), 'paragraph')
    assert.deepEqual(para.position, { start: { line: 2, column: 1, offset: 6 }, end: { line: 2, column: 2, offset: 7 } })
  })

  test('parse: a task checkbox followed by CRLF gives the tree LF gives (no "\\n" text node)', () => {
    /** @param {string} t */
    const kids = (t) => /** @type {any} */ (ofType(api.parse(t), 'paragraph')[0]).children.map((/** @type {any} */ c) => [c.type, c.value, c.position.start.offset])
    assert.deepEqual(kids('- [ ]\nb\n'), [['text', 'b', 6]])
    assert.deepEqual(kids('- [ ]\r\nb\r\n'), [['text', 'b', 7]])
    assert.deepEqual(kids('- [x] \r\n`v` x\r\n'), [['inlineCode', 'v', 8], ['text', ' x', 11]])
    const [para] = ofType(api.parse('- [x] \r\n`v`\r\n'), 'paragraph')
    assert.deepEqual(para.position, { start: { line: 2, column: 1, offset: 8 }, end: { line: 2, column: 4, offset: 11 } })
    // A line ending inside the text after a CRLF that is not right after the box is left alone.
    assert.deepEqual(kids('- [ ] a\r\nb\r\n'), [['text', 'a\r\nb', 6]])
  })

  /**
   * @param {string} text
   * @param {string} type
   */
  const slices = (text, type) =>
    ofType(api.parse(text), type).map((n) => text.slice(n.position?.start.offset, n.position?.end.offset))

  test('parse: a list item with an unclosed fence does not overlap the next item', () => {
    assert.deepEqual(slices('- ```\n  x\n- b\n', 'listItem'), ['- ```\n  x', '- b'])
    assert.deepEqual(slices('1. ```\n1.', 'listItem'), ['1. ```', '1.'])
    assert.deepEqual(slices('1. ```\r\n1.', 'listItem'), ['1. ```', '1.'])
    assert.deepEqual(ofType(api.parse('- ```\n  x\n- b\n'), 'listItem')[0].position?.end, { line: 2, column: 4, offset: 9 })
  })

  test('parse: a block ends at its last content line, not at the next line\'s container prefix', () => {
    assert.deepEqual(slices('- a\n  - ```\n  - c\n- d', 'listItem'), ['- a\n  - ```\n  - c', '- ```', '- c', '- d'])
    assert.deepEqual(slices('> - ```\n> - b\n', 'listItem'), ['- ```', '- b'])
    assert.deepEqual(slices('```\nx\n\n', 'code'), ['```\nx'])
    assert.deepEqual(slices('```\r\nx\r\n\r\n', 'code'), ['```\r\nx'])
    // A list nested in a list item: the inner list stops at its fence, before the blank line.
    assert.deepEqual(slices('- - ```\n\n  x', 'list'), ['- - ```\n\n  x', '- ```'])
    // A blockquote keeps its own trailing `>` line.
    assert.deepEqual(slices('> a\n>\n\nb', 'blockquote'), ['> a\n>'])
    assert.deepEqual(slices('> ```\n> x\n', 'blockquote'), ['> ```\n> x'])
    // Inline nodes are not trimmed: a hard break ends with its line ending.
    assert.deepEqual(slices('a\\\nb', 'break'), ['\\\n'])
    assert.deepEqual(slices('- a  \n  b', 'break'), ['  \n'])
  })

  test('parse: a child the parser places after its parent\'s end is clamped to that end', () => {
    // micromark gives the footnote definition 0..6 and its empty blockquote 9..9 (found by the totality fuzz,
    // seed 1599522490). The blockquote is kept, empty, at the definition's end.
    const tree = api.parse('[^1]: \n\n\t> \nx\n')
    const def = ofType(tree, 'footnoteDefinition')[0]
    assert.deepEqual([def.position?.start.offset, def.position?.end.offset], [0, 6])
    const quote = ofType(tree, 'blockquote')[0]
    assert.deepEqual(quote.position?.start, { line: 1, column: 7, offset: 6 })
    assert.deepEqual(quote.position?.end, { line: 1, column: 7, offset: 6 })
    assert.deepEqual(slices('[^1]: \n\n\t> \nx\n', 'paragraph'), ['x'])
  })

  test('parse: a leading U+FEFF and an unclosed fence: positions stay on the text', () => {
    const text = '\uFEFF1. ```\n1. b'
    assert.deepEqual(slices(text, 'listItem'), ['1. ```', '1. b'])
  })

  test('parse: every node has a position, including autolink literals', () => {
    const text = 'www.\n\nsee www.example.com and https://a.b/c.\n'
    /** @type {string[]} */
    const missing = []
    /** @type {string[]} */
    const links = []
    walk(api.parse(text), (n) => {
      if (!n.position) missing.push(n.type)
      else if (n.type === 'link') links.push(text.slice(n.position.start.offset, n.position.end.offset))
    })
    assert.deepEqual(missing, [])
    assert.deepEqual(links, ['www.example.com', 'https://a.b/c'])
  })

  test('parse: a table row keeps its real cell count when it differs from the header', () => {
    const text = '| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n| 1 | 2 |\n'
    const tree = api.parse(text)
    const rows = ofType(tree, 'tableRow')
    assert.deepEqual(
      rows.map((r) => ('children' in r ? r.children.length : -1)),
      [2, 1, 3, 2],
    )
    const third = rows[2]
    assert.ok('children' in third)
    assert.deepEqual(
      third.children.map((c) => text.slice(c.position?.start.offset, c.position?.end.offset)),
      ['| 1 ', '| 2 ', '| 3 |'],
    )
  })
}
