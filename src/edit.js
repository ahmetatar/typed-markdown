// L6: format, get and set. Each works on a document that reads with zero errors: it walks the document's blocks with
// the reader's own splits (structure.js), so it sees the same sections, entries and regions the reader saw.
// format prints every structured block from its value in canonical form and keeps comments and free regions as
// written. set changes the smallest node that holds the change (a field's value, a list item, a task's box, an entry)
// and leaves every other byte alone; it re-reads the result and throws instead of returning a document that would
// not read back as asked (G5).

import { blockMd, commentKind, endOf, readWithRegions, spanOf, startOf, afterSpace, normalizeName } from './read.js'
import { encode } from './source.js'
import { groupEntries, introNodes, splitDoc, splitEntry } from './schema/structure.js'
import { parseLabel } from './schema/blocks.js'
import {
  DocumentError, blocks, codeMd, entryMd, fieldValueMd, fieldsMd, pick, regionMd, rowMd, sameValue, spanMd, stepMd, tableMd,
  taskMd, textMd,
} from './print.js'

/**
 * @typedef {import('./read.js').Context} Context
 * @typedef {import('./read.js').Block} Block
 * @typedef {import('mdast').Heading} Heading
 * @typedef {import('mdast').List} List
 * @typedef {import('mdast').ListItem} ListItem
 * @typedef {{ start: number, end: number, text: string }} Edit  offsets into the text without a BOM; text uses "\n"
 *
 * @typedef {object} Opened
 * @property {Context} ctx
 * @property {import('mdast').Root} tree
 * @property {any} value
 * @property {import('./source.js').Source} source
 * @property {import('./read.js').Region[]} regions
 */

/**
 * Reads a document and refuses one with errors.
 * @param {string | Uint8Array} input
 * @param {any} schema
 * @param {string} who
 * @returns {Opened}
 */
function open(input, schema, who) {
  if (!schema || schema.kind !== 'doc') throw new TypeError(`${who}: the schema must be a doc()`)
  const r = readWithRegions(input, schema)
  if (r.result.errors.length > 0) throw new DocumentError(`${who}: the document has errors; fix them first`, r.result.errors)
  return { ctx: r.ctx, tree: r.tree, value: r.result.value, source: r.source, regions: r.regions }
}

/** @param {string} text @param {string} eol */
const withEol = (text, eol) => (eol === '\n' ? text : text.replace(/\n/g, eol))

/** A block as written, line endings as "\n". @param {Context} ctx @param {Block} n */
const verbatim = (ctx, n) => blockMd(ctx, startOf(n), endOf(n))

/** @param {readonly Block[]} nodes @param {number} fallback */
const endOfNodes = (nodes, fallback) => (nodes.length ? endOf(nodes[nodes.length - 1]) : fallback)

/**
 * The document's top-level parts, split as the reader splits them.
 * @param {Context} ctx
 * @param {any} schema
 * @param {import('mdast').Root} tree
 */
function docLayout(ctx, schema, tree) {
  const kids = /** @type {Block[]} */ (tree.children)
  let i = 0
  while (commentKind(ctx, kids[i])) i++
  const title = /** @type {Heading} */ (kids[i])
  const split = splitDoc.call(schema, ctx, kids.slice(i + 1))
  const intro = introNodes.call(schema, ctx, split.zone)
  const zoneRest = split.zone.slice(intro.length)
  const blockBody = schema.body && schema.body.kind !== 'repeat'
  return {
    lead: kids.slice(0, i),
    title,
    intro,
    /** comments between the intro and the sections or a repeat body */
    between: blockBody ? [] : zoneRest,
    groups: split.groups,
    bodyNodes: blockBody ? zoneRest : split.rest,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// format

/**
 * The document in canonical form: structure printed from its value, comments and free regions kept as written, one
 * blank line between blocks, the file's dominant line ending and its BOM. Throws a DocumentError when the document
 * has errors.
 * @param {string | Uint8Array} input
 * @param {any} schema  a doc() schema
 */
export function format(input, schema) {
  const o = open(input, schema, 'format')
  const { ctx, value } = o
  const L = docLayout(ctx, schema, o.tree)
  const out = L.lead.map((n) => verbatim(ctx, n))
  out.push('# ' + textMd(value.title))
  if (L.intro.length) out.push(formatRegion(ctx, schema.intro, L.intro, value.intro))
  out.push(...L.between.map((n) => verbatim(ctx, n)))
  for (const g of L.groups) {
    const sub = schema.sections.entries.find((/** @type {[string, any]} */ [n]) => n === g.name)[1]
    out.push(blocks(['## ' + g.name, g.nodes.length ? formatRegion(ctx, sub, g.nodes, value[g.name]) : '']))
  }
  if (L.bodyNodes.length) out.push(formatRegion(ctx, schema.body, L.bodyNodes, value.body))
  return encode(o.source, withEol(blocks(out) + '\n', o.source.eol))
}

/**
 * @param {Context} ctx
 * @param {any} s
 * @param {Block[]} nodes  not empty
 * @param {any} v
 * @returns {string}
 */
function formatRegion(ctx, s, nodes, v) {
  if (s.kind === 'prose') return blockMd(ctx, startOf(nodes[0]), endOf(nodes[nodes.length - 1]))
  if (s.kind === 'repeat') {
    const { lead, groups } = groupEntries.call(s, ctx, nodes)
    return blocks([...lead.map((n) => verbatim(ctx, n)), ...groups.map((g, i) => formatEntry(ctx, s.section, g, v[i]))])
  }
  let step = 0
  return blocks(
    nodes.map((n) => {
      if (commentKind(ctx, n)) return verbatim(ctx, n)
      if (s.kind === 'steps') return stepMd(v[step][0], v[step++][1])
      if (s.kind === 'table') return tableMd(s, v, /** @type {any[]} */ (/** @type {import('mdast').Table} */ (n).align))
      return regionMd(s, v)
    }),
  )
}

/**
 * @param {Context} ctx
 * @param {any} sec
 * @param {{ h: Heading, nodes: Block[] }} g
 * @param {Record<string, any>} v
 */
function formatEntry(ctx, sec, g, v) {
  const out = [headingMd(sec, v)]
  const { fieldNodes, bodyNodes } = splitEntry.call(sec, ctx, g.nodes)
  if (fieldNodes.length) out.push(formatRegion(ctx, sec.fields, fieldNodes, pick(v, Object.keys(sec.fields.fields))))
  if (bodyNodes.length) out.push(sec.body ? formatRegion(ctx, sec.body, bodyNodes, v.body) : blocks(bodyNodes.map((n) => verbatim(ctx, n))))
  return blocks(out)
}

/** @param {any} sec @param {Record<string, any>} v */
const headingMd = (sec, v) => '#'.repeat(sec.heading.depth) + ' ' + headMd(sec, v)

/** The content of an entry's heading. @param {any} sec @param {Record<string, any>} v */
const headMd = (sec, v) => spanMd(sec.heading.inline, pick(v, Object.keys(sec.heading.inline.parts)), '')

// ---------------------------------------------------------------------------------------------------------------
// paths

/** @typedef {{ key: string } | { id: string }} Segment */

/**
 * `Acceptance criteria[AC-02].Tests` → key, id, key. A key runs up to the next "." or "["; `[…]` is an id in a
 * repeat or checklist and an index (from 0) in a list, steps, table or token list. "" is the whole document.
 * @param {string} path
 * @returns {Segment[]}
 */
export function parsePath(path) {
  if (typeof path !== 'string') throw new TypeError('path: expected a string')
  /** @type {Segment[]} */
  const out = []
  let i = 0
  while (i < path.length) {
    if (path[i] === '[') {
      const j = path.indexOf(']', i)
      if (j < 0) throw new TypeError(`path: "[" without "]" in ${JSON.stringify(path)}`)
      out.push({ id: path.slice(i + 1, j) })
      i = j + 1
    } else {
      let j = i
      while (j < path.length && path[j] !== '.' && path[j] !== '[') j++
      if (j === i) throw new TypeError(`path: an empty name in ${JSON.stringify(path)}`)
      out.push({ key: path.slice(i, j) })
      i = j
    }
    if (path[i] === '.') {
      i++
      if (i === path.length || path[i] === '.' || path[i] === '[') throw new TypeError(`path: an empty name in ${JSON.stringify(path)}`)
    } else if (i < path.length && path[i] !== '[') {
      throw new TypeError(`path: expected "." or "[" after "]" in ${JSON.stringify(path)}`)
    }
  }
  return out
}

/**
 * How one path segment reaches into a value: the child's schema (null below a leaf value), and how to read and
 * replace the child. Writing undefined removes it.
 * @typedef {{ s: any, get: (v: any) => any, put: (v: any, x: any) => any }} Step
 */

/** @param {string} key @returns {Step['get']} */
const prop = (key) => (v) => (v === null || typeof v !== 'object' ? undefined : v[key])

/** @param {string} key @returns {Step['put']} */
const setProp = (key) => (v, x) => {
  const out = { ...(v ?? {}) }
  if (x === undefined) delete out[key]
  else out[key] = x
  return out
}

/** The id of a repeat's entry or a checklist's task: its first part. @param {any} parts @param {any} v */
export function idOf(parts, v) {
  const first = v?.[Object.keys(parts)[0]]
  return first !== null && typeof first === 'object' ? first.plain : first
}

/**
 * @param {any} s
 * @param {Segment} seg
 * @param {string} path
 * @returns {Step}
 */
export function step(s, seg, path) {
  const bad = () => new TypeError(`path ${JSON.stringify(path)}: no ${'key' in seg ? `"${seg.key}"` : `[${seg.id}]`} here`)
  if ('key' in seg) {
    const k = seg.key
    const keyed = (/** @type {any} */ child) => ({ s: child, get: prop(k), put: setProp(k) })
    if (s === null) return keyed(null)
    const kids = childKeys(s)
    if (kids === null) {
      if (s.kind === 'steps' || s.kind === 'list' || s.kind === 'tokens' || s.kind === 'paths' || s.kind === 'refs' || s.kind === 'table' || s.kind === 'repeat' || s.kind === 'checklist') throw bad()
      return keyed(null) // a leaf value: { md, plain }, { lang, code }
    }
    if (!(k in kids)) throw bad()
    return keyed(kids[k])
  }
  if (s?.kind === 'repeat' || s?.kind === 'checklist') {
    const parts = s.kind === 'repeat' ? s.section.heading.inline.parts : s.item.parts
    const child = s.kind === 'repeat' ? s.section : { kind: 'task', of: s }
    const at = (/** @type {any[]} */ v) => v.findIndex((e) => idOf(parts, e) === seg.id)
    return {
      s: child,
      get: (v) => (Array.isArray(v) ? v[at(v)] : undefined),
      put: (v, x) => {
        const arr = [...(v ?? [])]
        const i = at(arr)
        if (i < 0) {
          if (x !== undefined) arr.push(x)
        } else if (x === undefined) arr.splice(i, 1)
        else arr[i] = x
        return arr
      },
    }
  }
  const index = { list: 'item', steps: null, tokens: null, paths: null, refs: null, table: 'row' }
  if (!s || !(s.kind in index) || !/^\d+$/.test(seg.id)) throw bad()
  const i = Number(seg.id)
  const child = s.kind === 'list' ? s.item : s.kind === 'table' ? { kind: 'row', of: s } : null
  return {
    s: child,
    get: (v) => (Array.isArray(v) ? v[i] : undefined),
    put: (v, x) => {
      const arr = [...(v ?? [])]
      if (i > arr.length || (i === arr.length && x === undefined)) throw new TypeError(`path ${JSON.stringify(path)}: index ${i} is past the end`)
      if (x === undefined) arr.splice(i, 1)
      else arr[i] = x
      return arr
    },
  }
}

/**
 * The named children of a schema whose value is an object, or null for one whose value is not.
 * @param {any} s
 * @returns {Record<string, any> | null}
 */
export function childKeys(s) {
  switch (s.kind) {
    case 'doc': {
      /** @type {Record<string, any>} */
      const out = { title: s.title }
      if (s.intro) out.intro = s.intro
      if (s.sections) for (const [name, sub] of s.sections.entries) out[name] = sub
      if (s.body) out.body = s.body
      return out
    }
    case 'section':
      return { ...s.heading.inline.parts, ...(s.fields ? s.fields.fields : {}), ...(s.body ? { body: s.body } : {}) }
    case 'fields':
      return s.fields
    case 'inline':
      return s.parts
    case 'task':
      return { done: null, ...s.of.item.parts, ...(s.of.fields ? s.of.fields.fields : {}) }
    case 'row':
      return s.of.columns
    default:
      return null
  }
}

/**
 * @param {any} schema
 * @param {any} value
 * @param {Segment[]} segs
 * @param {string} path
 */
export function resolve(schema, value, segs, path) {
  let s = schema
  let v = value
  for (const seg of segs) {
    const st = step(s, seg, path)
    v = st.get(v)
    s = st.s
  }
  return v
}

/**
 * A copy of `value` with the node at `segs` replaced by `x` (removed when x is undefined).
 * @param {any} s
 * @param {any} v
 * @param {Segment[]} segs
 * @param {any} x
 * @param {string} path
 * @returns {any}
 */
function assign(s, v, segs, x, path) {
  if (segs.length === 0) return x
  const st = step(s, segs[0], path)
  return st.put(v, assign(st.s, st.get(v), segs.slice(1), x, path))
}

/**
 * The value at a path, or undefined when it is absent. Throws a DocumentError when the document has errors and a
 * TypeError for a path the schema does not have.
 * @param {string | Uint8Array} input
 * @param {any} schema  a doc() schema
 * @param {string} path
 */
export function get(input, schema, path) {
  const segs = parsePath(path)
  const { value } = open(input, schema, 'get')
  return resolve(schema, value, segs, path)
}

// ---------------------------------------------------------------------------------------------------------------
// set

/**
 * @typedef {object} SetResult
 * @property {string} text  the new file contents (BOM kept)
 * @property {{ range: import('./diagnostics.js').Range, replacement: string }[]} edits  ranges in the old text
 */

/**
 * Replaces the value at a path and returns the new text and the edits that make it. Only the nodes that hold the
 * change are rewritten, in canonical form and in the file's line ending. A value of undefined removes an optional
 * part; a new id or the index just past the end adds an item. Throws a DocumentError when the document has errors
 * or when the result would not read back with zero errors as the document with that one value changed (PutGet).
 * @param {string | Uint8Array} input
 * @param {any} schema  a doc() schema
 * @param {string} path
 * @param {any} value
 * @returns {SetResult}
 */
export function set(input, schema, path, value) {
  const segs = parsePath(path)
  const o = open(input, schema, 'set')
  const after = assign(schema, o.value, segs, value, path)
  /** @type {Edit[]} */
  const edits = []
  patchDoc(o, schema, o.value, after, edits)
  edits.sort((a, b) => a.start - b.start || a.end - b.end)
  const eol = o.source.eol
  let text = ''
  let at = 0
  for (const e of edits) {
    text += o.source.text.slice(at, e.start) + withEol(e.text, eol)
    at = e.end
  }
  text += o.source.text.slice(at)
  const full = encode(o.source, text)
  const back = readWithRegions(full, schema).result
  if (back.errors.length > 0) throw new DocumentError(`set: the result would not read cleanly`, back.errors)
  if (!sameValue(back.value, after)) throw new DocumentError(`set: the result would not read back as the value given`, [])
  return {
    text: full,
    edits: edits.map((e) => ({ range: { start: o.ctx.point(e.start), end: o.ctx.point(e.end) }, replacement: withEol(e.text, eol) })),
  }
}

/** @param {Edit[]} E @param {number} start @param {number} end @param {string} text */
const replace = (E, start, end, text) => E.push({ start, end, text })

/** A new block after offset `at`, a blank line before it. @param {Edit[]} E @param {number} at @param {string} text */
const insertAfter = (E, at, text) => E.push({ start: at, end: at, text: '\n\n' + text })

/**
 * Removes a block with the blank lines before it.
 * @param {Opened} o
 * @param {Edit[]} E
 * @param {number} start
 * @param {number} end
 */
function removeBlock(o, E, start, end) {
  let s = start
  while (s > 0 && /[ \t\r\n]/.test(o.ctx.text[s - 1])) s--
  E.push({ start: s, end, text: '' })
}

/**
 * @param {Opened} o
 * @param {any} schema
 * @param {Record<string, any>} a  old value
 * @param {Record<string, any>} b  new value
 * @param {Edit[]} E
 */
function patchDoc(o, schema, a, b, E) {
  const { ctx } = o
  const L = docLayout(ctx, schema, o.tree)
  if (!sameValue(a.title, b.title)) {
    const sp = spanOf(L.title)
    replace(E, sp.start, sp.end, b.title === undefined ? '' : textMd(b.title)) // no title: the re-read reports it
  }
  let last = endOf(L.title)
  if (schema.intro) patchSlot(o, schema.intro, L.intro, a.intro, b.intro, last, E)
  last = endOfNodes(L.between, endOfNodes(L.intro, last))
  if (schema.sections) {
    const byName = new Map(L.groups.map((g) => [g.name, g]))
    for (const [name, sub] of schema.sections.entries) {
      const g = byName.get(name)
      if (!g) {
        if (b[name] !== undefined) insertAfter(E, last, blocks(['## ' + name, regionMd(sub, b[name])]))
        continue
      }
      const end = endOfNodes(g.nodes, endOf(g.h))
      if (b[name] === undefined && a[name] !== undefined) removeBlock(o, E, startOf(g.h), end)
      else patchSlot(o, sub, g.nodes, a[name], b[name], endOf(g.h), E)
      last = end
    }
  }
  if (schema.body) patchSlot(o, schema.body, L.bodyNodes, a.body, b.body, last, E)
}

/**
 * A region that may be absent before or after the change.
 * @param {Opened} o
 * @param {any} s
 * @param {Block[]} nodes
 * @param {any} a
 * @param {any} b
 * @param {number} anchor  where new content goes when the region has no nodes
 * @param {Edit[]} E
 */
function patchSlot(o, s, nodes, a, b, anchor, E) {
  if (sameValue(a, b)) return
  if (b === undefined) {
    // A region with no nodes can still have a value (a repeat with no entries is []); the re-read then refuses.
    if (nodes.length) removeBlock(o, E, startOf(nodes[0]), endOf(nodes[nodes.length - 1]))
  }
  else if (a === undefined) insertAfter(E, endOfNodes(nodes, anchor), regionMd(s, b))
  else patchRegion(o, s, nodes, a, b, anchor, E)
}

/**
 * @param {Opened} o
 * @param {any} s
 * @param {Block[]} nodes
 * @param {any} a
 * @param {any} b
 * @param {number} anchor
 * @param {Edit[]} E
 */
function patchRegion(o, s, nodes, a, b, anchor, E) {
  const ctx = o.ctx
  const main = nodes.filter((n) => !commentKind(ctx, n))
  switch (s.kind) {
    case 'prose':
      return replace(E, startOf(nodes[0]), endOf(nodes[nodes.length - 1]), textMd(b))
    case 'text': {
      const sp = spanOf(/** @type {import('mdast').Paragraph} */ (main[0]))
      return replace(E, sp.start, sp.end, textMd(b))
    }
    case 'code':
      return replace(E, startOf(main[0]), endOf(main[0]), codeMd(b))
    case 'fields':
      if (main.length === 0) return insertAfter(E, endOfNodes(nodes, anchor), fieldsMd(s, b, ''))
      return patchFields(o, s, /** @type {List} */ (main[0]), a, b, undefined, E)
    case 'list':
      return patchItems(o, s, /** @type {List} */ (main[0]), a, b, E)
    case 'checklist':
      return patchTasks(o, s, /** @type {List} */ (main[0]), a, b, E)
    case 'steps':
      return patchSteps(o, main, a, b, E)
    case 'table':
      return patchRows(o, s, /** @type {import('mdast').Table} */ (main[0]), a, b, E)
    default: // repeat
      return patchRepeat(o, s, nodes, a, b, anchor, E)
  }
}

/**
 * @typedef {object} Unit  an item of an ordered collection: a list item, a field, a task, an entry
 * @property {string} key
 * @property {number} start
 * @property {number} end
 * @property {number} ls      start of its line
 * @property {string} prefix  what comes before it on its line (spaces)
 * @property {string} marker  its bullet character
 * @property {string} ind     indentation of its continuation lines
 * @property {number} i       its index in the old value
 */

/**
 * @param {Context} ctx
 * @param {ListItem} it
 * @param {string} key
 * @param {number} i
 * @returns {Unit}
 */
function unitOf(ctx, it, key, i) {
  const start = startOf(it)
  let ls = start
  while (ls > 0 && ctx.text[ls - 1] !== '\n' && ctx.text[ls - 1] !== '\r') ls--
  const prefix = ctx.text.slice(ls, start)
  // The content column (CommonMark): after the bullet and 1 to 4 columns of spaces or tabs (tab stops of 4), or one
  // column after the bullet when there are more or none. Continuation lines are indented to it.
  /** @param {number} c @param {string} ch */
  const next = (c, ch) => (ch === '\t' ? c + 4 - (c % 4) : c + 1)
  const at = [...prefix].reduce(next, 0)
  let c = at + 1
  for (let k = start + 1; ctx.text[k] === ' ' || ctx.text[k] === '\t'; k++) c = next(c, ctx.text[k])
  const content = c - at - 1 >= 1 && c - at - 1 <= 4 ? c : at + 2
  return { key, start, end: endOf(it), ls, prefix, marker: ctx.text[start], ind: prefix + ' '.repeat(content - at), i }
}

/**
 * Edits for an ordered collection whose items have keys: removed items go (with their lines), kept items are patched,
 * new items are inserted after the kept item before them (or before the first kept item). When no item is kept, or
 * kept items change order (and `ordered`), `whole` rewrites the collection (`moved`: kept items changed order).
 * Ordered collections are keyed by id, so an item whose id changes in place is matched by its position.
 * @param {Edit[]} E
 * @param {Unit[]} units  old items in source order
 * @param {string[]} keys  new keys in order
 * @param {{ lines: boolean, ordered: boolean, patch: (u: Unit, j: number) => void, make: (j: number, near: Unit) => string, whole: (moved: boolean) => void }} how
 *   lines: items are lines of a list (else blocks with blank lines between); make: a new item's text (for lines,
 *   without the bullet)
 */
function patchCollection(E, units, keys, how) {
  if (how.ordered) {
    // An item whose id changed in place (its old id is gone and its new one is new, at the same position) is the
    // same item: it is patched where it is, not removed and added.
    const before = new Set(units.map((u) => u.key))
    const now = new Set(keys)
    keys = keys.map((k, j) => (!before.has(k) && units[j] && !now.has(units[j].key) ? units[j].key : k))
  }
  const at = new Map(keys.map((k, j) => [k, j]))
  const kept = units.filter((u) => at.has(u.key))
  const order = kept.map((u) => /** @type {number} */ (at.get(u.key)))
  if (kept.length === 0) return how.whole(false)
  if (how.ordered && order.some((j, i) => i > 0 && j < order[i - 1])) return how.whole(true)
  for (let i = 0; i < units.length; ) {
    if (at.has(units[i].key)) {
      i++
      continue
    }
    let j = i
    while (j < units.length && !at.has(units[j].key)) j++
    if (j < units.length) E.push({ start: how.lines ? units[i].ls : units[i].start, end: how.lines ? units[j].ls : units[j].start, text: '' })
    else E.push({ start: units[i - 1].end, end: units[j - 1].end, text: '' })
    i = j
  }
  for (const u of kept) how.patch(u, /** @type {number} */ (at.get(u.key)))
  const old = new Map(kept.map((u) => [u.key, u]))
  const first = units.find((u) => at.has(u.key)) // kept.length > 0
  /** @type {Unit | undefined} */
  let near
  /** @type {string[]} */
  let before = []
  keys.forEach((k, j) => {
    const u = old.get(k)
    if (u) {
      near = u
      return
    }
    const text = how.make(j, near ?? /** @type {Unit} */ (first))
    if (near) {
      E.push({ start: near.end, end: near.end, text: how.lines ? '\n' + near.prefix + near.marker + ' ' + text : '\n\n' + text })
    } else {
      before.push(text)
    }
  })
  if (before.length > 0 && first) {
    const sep = how.lines ? '\n' + first.prefix : '\n\n'
    const text = before.map((t) => (how.lines ? first.marker + ' ' + t : t)).join(sep) + sep
    E.push({ start: first.start, end: first.start, text })
  }
}

/**
 * @param {Opened} o
 * @param {any} fs  a fields() schema
 * @param {List} list
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @param {number | undefined} nestedAfter  for a list nested in a task: the end of the task's text
 * @param {Edit[]} E
 */
function patchFields(o, fs, list, a, b, nestedAfter, E) {
  const ctx = o.ctx
  const keys = Object.keys(fs.fields).filter((k) => b[k] !== undefined)
  if (keys.length === 0) {
    if (nestedAfter === undefined) removeBlock(o, E, startOf(list), endOf(list))
    else E.push({ start: nestedAfter, end: endOf(list), text: '' })
    return
  }
  const spans = new Map()
  const units = list.children.map((it, i) => {
    const para = /** @type {import('mdast').Paragraph} */ (it.children[0])
    const label = /** @type {import('./schema/blocks.js').Label} */ (parseLabel(ctx, para))
    const key = normalizeName(label.name)
    spans.set(key, afterSpace(ctx, label.rest, label.end, endOf(para)).span)
    return unitOf(ctx, it, key, i)
  })
  patchCollection(E, units, keys, {
    lines: true,
    ordered: false,
    patch: (u) => {
      if (sameValue(a[u.key], b[u.key])) return
      const sp = spans.get(u.key)
      replace(E, sp.start, sp.end, fieldValueMd(fs.fields[u.key], b[u.key], u.ind))
    },
    make: (j, near) => `**${keys[j]}:** ${fieldValueMd(fs.fields[keys[j]], b[keys[j]], near.prefix + '  ')}`,
    whole: () => replace(E, startOf(list), endOf(list), fieldsMd(fs, b, unitOf(ctx, list.children[0], '', 0).prefix)),
  })
}

/**
 * The items of a list(): by index.
 * @param {Opened} o
 * @param {any} s
 * @param {List} list
 * @param {any[]} a
 * @param {any[]} b
 * @param {Edit[]} E
 */
function patchItems(o, s, list, a, b, E) {
  const units = list.children.map((it, i) => unitOf(o.ctx, it, String(i), i))
  byIndex(E, units, a, b, {
    patch: (u, v) => {
      const sp = spanOf(/** @type {import('mdast').Paragraph} */ (list.children[u.i].children[0]))
      replace(E, sp.start, sp.end, spanMd(s.item, v, u.ind))
    },
    make: (v, u) => '\n' + u.prefix + u.marker + ' ' + spanMd(s.item, v, u.prefix + '  '),
  })
}

/**
 * Items compared by position: changed ones are rewritten, new ones go after the last, extra old ones are removed
 * from the end.
 * @param {Edit[]} E
 * @param {{ start: number, end: number }[]} units  old items in order, one per old value
 * @param {any[]} a
 * @param {any[]} b
 * @param {{ patch: (u: any, v: any) => void, make: (v: any, last: any) => string }} how
 */
function byIndex(E, units, a, b, how) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (!sameValue(a[i], b[i])) how.patch(units[i], b[i])
  const last = units[units.length - 1]
  if (b.length > a.length) E.push({ start: last.end, end: last.end, text: b.slice(a.length).map((v) => how.make(v, last)).join('') })
  if (b.length < a.length) E.push({ start: units[b.length - 1]?.end ?? units[0].start, end: last.end, text: '' })
}

/**
 * @param {Opened} o
 * @param {Block[]} paras  the step paragraphs, one per old step
 * @param {[string, any][]} a
 * @param {[string, any][]} b
 * @param {Edit[]} E
 */
function patchSteps(o, paras, a, b, E) {
  const units = paras.map((p) => ({ start: startOf(p), end: endOf(p) }))
  byIndex(E, units, a, b, {
    patch: (u, v) => replace(E, u.start, u.end, stepMd(v[0], v[1])),
    make: (v) => '\n\n' + stepMd(v[0], v[1]),
  })
}

/**
 * @param {Opened} o
 * @param {any} s
 * @param {import('mdast').Table} table
 * @param {Record<string, any>[]} a
 * @param {Record<string, any>[]} b
 * @param {Edit[]} E
 */
function patchRows(o, s, table, a, b, E) {
  // With no rows, new rows go after the delimiter row, where the table ends.
  const rows = table.children.slice(1)
  const units = rows.length ? rows.map((r) => ({ start: startOf(r), end: endOf(r) })) : [{ start: endOf(table), end: endOf(table) }]
  if (rows.length && b.length === 0) {
    let s0 = startOf(rows[0])
    while (/[ \t\r\n]/.test(o.ctx.text[s0 - 1])) s0--
    return replace(E, s0, endOf(rows[rows.length - 1]), '')
  }
  byIndex(E, units, a, b, {
    patch: (u, v) => replace(E, u.start, u.end, rowMd(s, v)),
    make: (v) => '\n' + rowMd(s, v),
  })
}

/**
 * @param {Opened} o
 * @param {any} s  a checklist() schema
 * @param {List} list
 * @param {Record<string, any>[]} a
 * @param {Record<string, any>[]} b
 * @param {Edit[]} E
 */
function patchTasks(o, s, list, a, b, E) {
  const ctx = o.ctx
  const parts = s.item.parts
  const units = list.children.map((it, i) => unitOf(ctx, it, String(idOf(parts, a[i])), i))
  const keys = b.map((t) => String(idOf(parts, t)))
  patchCollection(E, units, keys, {
    lines: true,
    ordered: true,
    patch: (u, j) => patchTask(o, s, list.children[u.i], u, a[u.i], b[j], E),
    make: (j, near) => taskMd(s, b[j], near.prefix).slice(2),
    whole: () => replace(E, startOf(list), endOf(list), b.map((t) => taskMd(s, t, units[0].prefix)).join('\n' + units[0].prefix)),
  })
}

/**
 * @param {Opened} o
 * @param {any} s
 * @param {ListItem} it
 * @param {Unit} u
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @param {Edit[]} E
 */
function patchTask(o, s, it, u, a, b, E) {
  const para = /** @type {import('mdast').Paragraph} */ (it.children[0])
  if (a.done !== b.done) {
    const box = u.start + /** @type {RegExpExecArray} */ (/^[-*+][ \t]+\[/.exec(o.ctx.text.slice(u.start)))[0].length
    replace(E, box, box + 1, b.done ? 'x' : ' ')
  }
  const pk = Object.keys(s.item.parts)
  if (!sameValue(pick(a, pk), pick(b, pk))) {
    const sp = spanOf(para)
    replace(E, sp.start, sp.end, spanMd(s.item, pick(b, pk), u.ind))
  }
  if (!s.fields) return
  const fk = Object.keys(s.fields.fields)
  const fa = pick(a, fk)
  const fb = pick(b, fk)
  if (sameValue(fa, fb)) return
  const nested = it.children[1]
  if (nested?.type === 'list') patchFields(o, s.fields, nested, fa, fb, endOf(para), E)
  else E.push({ start: endOf(para), end: endOf(para), text: '\n' + u.ind + fieldsMd(s.fields, fb, u.ind) })
}

/**
 * @param {Opened} o
 * @param {any} s  a repeat() schema
 * @param {Block[]} nodes
 * @param {Record<string, any>[]} a
 * @param {Record<string, any>[]} b
 * @param {number} anchor
 * @param {Edit[]} E
 */
function patchRepeat(o, s, nodes, a, b, anchor, E) {
  const ctx = o.ctx
  const sec = s.section
  const parts = sec.heading.inline.parts
  const { groups } = groupEntries.call(s, ctx, nodes)
  const units = groups.map((g, i) => {
    const start = startOf(g.h)
    return { key: String(idOf(parts, a[i])), start, end: endOfNodes(g.nodes, endOf(g.h)), ls: start, prefix: '', marker: '', ind: '', i }
  })
  const keys = b.map((e) => String(idOf(parts, e)))
  patchCollection(E, units, keys, {
    lines: false,
    ordered: true,
    patch: (u, j) => patchEntry(o, sec, groups[u.i], a[u.i], b[j], E),
    make: (j) => entryMd(sec, b[j]),
    // Entries replaced together take their comments with them, as a removed entry does; comments before the first
    // entry stay. Entries that only change order would lose theirs, so set refuses (keepsComments).
    whole: (moved) => {
      if (b.length === 0) return removeBlock(o, E, startOf(nodes[0]), endOf(nodes[nodes.length - 1]))
      if (units.length === 0) return insertAfter(E, endOfNodes(nodes, anchor), regionMd(s, b))
      const start = units[0].start
      const end = units[units.length - 1].end
      if (moved) keepsComments(o, start, end)
      replace(E, start, end, regionMd(s, b))
    },
  })
}

/**
 * Throws when [start, end) holds an HTML comment outside a free region: rewriting the range would drop it.
 * @param {Opened} o
 * @param {number} start
 * @param {number} end
 */
function keepsComments(o, start, end) {
  const free = o.regions.filter((r) => r.free)
  for (const n of /** @type {Block[]} */ (o.tree.children)) {
    const s = startOf(n)
    if (s < start || s >= end || !commentKind(o.ctx, n) || free.some((r) => r.start <= s && s < r.end)) continue
    throw new DocumentError('set: this change rewrites a part of the document that holds an HTML comment, which would be lost; edit it by hand', [])
  }
}

/**
 * @param {Opened} o
 * @param {any} sec
 * @param {{ h: Heading, nodes: Block[] }} g
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @param {Edit[]} E
 */
function patchEntry(o, sec, g, a, b, E) {
  const hk = Object.keys(sec.heading.inline.parts)
  if (!sameValue(pick(a, hk), pick(b, hk))) {
    const sp = spanOf(g.h)
    replace(E, sp.start, sp.end, headMd(sec, b))
  }
  const { hasList, fieldNodes, bodyNodes } = splitEntry.call(sec, o.ctx, g.nodes)
  if (sec.fields) {
    const fk = Object.keys(sec.fields.fields)
    const fa = pick(a, fk)
    const fb = pick(b, fk)
    // A list that goes takes the comments before it (they are part of its region): left alone, they would join the
    // body, and a prose body's value with them.
    if (sameValue(fa, fb)) {
      // unchanged
    } else if (!hasList) insertAfter(E, endOf(g.h), fieldsMd(sec.fields, fb, ''))
    else if (Object.keys(fb).length === 0) removeBlock(o, E, startOf(fieldNodes[0]), endOf(fieldNodes[fieldNodes.length - 1]))
    else patchFields(o, sec.fields, /** @type {List} */ (fieldNodes[fieldNodes.length - 1]), fa, fb, undefined, E)
  }
  if (sec.body) patchSlot(o, sec.body, bodyNodes, a.body, b.body, endOfNodes(fieldNodes, endOf(g.h)), E)
}
