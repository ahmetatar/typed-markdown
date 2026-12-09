// L3: combinators for block content: prose, fields, list, checklist, steps, table, code. Each reads the blocks of one
// region and accounts for every one of them through a Ledger (G2).

import {
  ABSENT, FAIL, Ledger, afterSpace, blockMd, commentKind, dropLeading, endOf, item, join, normalizeName,
  plainOf, reportInlineComments, reportSpacing, reportSuspicious, spanOf, startOf,
} from '../read.js'
import { suggest } from '../diagnostics.js'
import { expectSchema, make } from './core.js'
import { countMessage, countRange, expectCount, inline, inlineParts, text } from './values.js'

/**
 * @typedef {import('../read.js').Context} Context
 * @typedef {import('../read.js').Region} Region
 * @typedef {import('../read.js').Block} Block
 * @typedef {import('../read.js').Span} Span
 * @typedef {import('mdast').List} List
 * @typedef {import('mdast').ListItem} ListItem
 * @typedef {import('mdast').Paragraph} Paragraph
 */

/** Empty range at the end of a region, for something missing that belongs there. @param {Region} r */
const atEnd = (r) => /** @type {const} */ ([r.end, r.end])

/**
 * Raises item-count when n is outside [min, max].
 * @param {Context} ctx
 * @param {Region} region
 * @param {number} n
 * @param {{ min?: number, max?: number }} limits
 * @param {string} noun
 * @param {[number, number]} range
 */
export function checkCount(ctx, region, n, limits, noun, range) {
  const { min, max } = limits
  if (region.swallowed) return
  if ((min !== undefined && n < min) || (max !== undefined && n > max)) {
    ctx.error('item-count', region.path, range[0], range[1], countMessage(n, min, max, noun), {
      expected: countRange(min, max),
      found: String(n),
    })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// prose

/**
 * Any block content, kept as written (M-33). Comments are part of it; a region of comments only is empty.
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readProse(ctx, nodes, region) {
  region.free = true
  if (nodes.every((n) => commentKind(ctx, n)?.kind === 'closed')) return ABSENT
  return { md: blockMd(ctx, startOf(nodes[0]), endOf(nodes[nodes.length - 1])) }
}

/**
 * Any block content: a free region. `example` is Markdown.
 * @param {{ example?: string }} [opts]
 */
export function prose(opts = {}) {
  return make('prose', { readRegion: readProse, example: opts.example })
}

// ---------------------------------------------------------------------------------------------------------------
// fields

/**
 * @typedef {object} Label
 * @property {string} name   as written, without the colon
 * @property {number} start
 * @property {number} end    just after the label (and its colon)
 * @property {import('mdast').PhrasingContent[]} rest  the parts after the label
 * @property {boolean} wellFormed  written as `**Label:**` (M-11, M-12)
 */

const PLAIN_LABEL = /^([^\s:`*_\\[][^:`*_\\[\n]{0,40}?):(?=[ \t]|$)/

/**
 * Finds a field label at the start of a list item's paragraph. Returns undefined when the item has none.
 * @param {Context} ctx
 * @param {Paragraph} para
 * @returns {Label | undefined}
 */
export function parseLabel(ctx, para) {
  const [c0, c1] = para.children // a paragraph always has content
  const rest = para.children.slice(1)
  if (c0.type === 'strong') {
    const inner = plainOf(c0.children)
    if (inner.endsWith(':')) return { name: inner.slice(0, -1), start: startOf(c0), end: endOf(c0), rest, wellFormed: true }
    if (c1?.type === 'text' && c1.value.startsWith(':')) {
      const after = c1.value.length === 1 ? rest.slice(1) : [dropLeading(ctx, c1, 1), ...rest.slice(1)]
      return { name: inner, start: startOf(c0), end: endOf(c0) + 1, rest: after, wellFormed: false }
    }
    return undefined
  }
  if (c0.type === 'emphasis') {
    const inner = plainOf(c0.children)
    if (inner.endsWith(':')) return { name: inner.slice(0, -1), start: startOf(c0), end: endOf(c0), rest, wellFormed: false }
    return undefined
  }
  if (c0.type === 'text') {
    const m = PLAIN_LABEL.exec(c0.value)
    const s = startOf(c0)
    if (!m || ctx.slice(s, s + m[0].length) !== m[0]) return undefined
    const after = m[0].length === c0.value.length ? rest : [dropLeading(ctx, c0, m[0].length), ...rest]
    return { name: m[1], start: s, end: s + m[0].length, rest: after, wellFormed: false }
  }
  return undefined
}

/**
 * The items of a fields list (M-11 to M-17, M-21).
 * @this {any}
 * @param {Context} ctx
 * @param {List} list
 * @param {Region} region
 * @param {Ledger} led
 * @param {Set<string>} seen  labels read, or reported in a way that stands in for them
 */
function readFieldItems(ctx, list, region, led, seen) {
  const labels = Object.keys(this.fields)
  /** @type {Record<string, any>} */
  const value = {}
  let sawField = false
  for (const it of list.children) {
    const [para, ...more] = it.children
    for (const m of more) led.unexpected(m)
    const label = para?.type === 'paragraph' ? parseLabel(ctx, para) : undefined
    if (!label) {
      if (sawField) {
        ctx.error('list-merged', region.path, startOf(it), endOf(it), 'this item joined the fields list above it; put a paragraph between a fields list and a bullet list')
      } else {
        ctx.error('label-format', region.path, startOf(it), endOf(it), 'expected a field written as "**Label:** value"', {
          expected: '**Label:** value',
        })
      }
      continue
    }
    sawField = true
    if (ctx.corrupt(label.start, label.end)) {
      // The label cannot be read (M-35 reports it), and it may be the field that seems missing: nothing in this list
      // is reported missing. Only this region is marked; the regions around it are not affected.
      region.swallowed = true
      continue
    }
    const odd = reportSuspicious(ctx, region.path, label.start, label.end)
    const name = normalizeName(label.name)
    /** @type {string | undefined} */
    let key = labels.includes(name) ? name : undefined
    const near = key ? undefined : suggest(name, labels.filter((l) => !seen.has(l)))
    if (!label.wellFormed) {
      const target = key ?? near
      ctx.error('label-format', region.path, label.start, label.end, 'a label is written as "**Label:**", with the colon inside the bold', {
        expected: `**${target ?? name}:**`,
        found: ctx.slice(label.start, label.end),
        ...(target && { fix: { replacement: `**${target}:**` } }),
      })
      key = target
    } else if (!key && odd === 0) {
      ctx.error('unknown-field', region.path, label.start, label.end, `unknown field "${name}"${near ? `. Did you mean "${near}"?` : ''}`, {
        expected: labels.join(', '),
        found: name,
        ...(near && { fix: { replacement: `**${near}:**` } }),
      })
      key = near
    }
    if (!key) continue
    const path = join(region.path, key)
    if (seen.has(key)) {
      ctx.error('duplicate-field', path, label.start, label.end, `"${key}" appears twice`)
      continue
    }
    seen.add(key)
    if (odd > 0) continue
    const { span, gap } = afterSpace(ctx, label.rest, label.end, endOf(/** @type {Paragraph} */ (para)))
    ctx.region(region, path, span.start, span.end)
    if (span.parts.length === 0) {
      ctx.error('empty-value', path, label.start, label.end, `"${key}" has no value`, { expected: 'a value after the label' })
      continue
    }
    if (gap) {
      reportSpacing(ctx, path, gap, 'a label')
      continue
    }
    if (reportInlineComments(ctx, span, path)) continue
    const sub = this.fields[key]
    const only = span.parts.length === 1 ? span.parts[0] : undefined
    if (only?.type === 'text' && only.value === '—') {
      if (sub.allowsNone) value[key] = null
      else ctx.error('none-not-allowed', path, span.start, span.end, `"${key}" cannot be empty`, { expected: 'a value', found: '—' })
      continue
    }
    const v = sub.readSpan(ctx, span, path)
    if (v !== FAIL) value[key] = v
  }
  return value
}

/**
 * A bullet list of `**Label:** value` items.
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readFields(ctx, nodes, region) {
  const led = new Ledger(ctx, region)
  const rest = led.sift(nodes)
  const list = /** @type {List | undefined} */ (rest.find((n) => n.type === 'list'))
  /** @type {Set<string>} */
  const seen = new Set()
  /** @type {Record<string, any>} */
  let value = {}
  if (list) {
    led.take(list)
    if (list.ordered) {
      ctx.error('ordered-list', region.path, startOf(list), endOf(list), 'fields are a bullet list ("- "), not a numbered list', {
        expected: '- **Label:** value',
      })
      led.close(rest)
      return FAIL
    }
    value = readFieldItems.call(this, ctx, list, region, led, seen)
  }
  led.close(rest)
  if (!region.swallowed) {
    for (const [label, sub] of Object.entries(this.fields)) {
      if (seen.has(label) || sub.isOptional) continue
      ctx.error('missing-field', join(region.path, label), ...atEnd(region), `the required field "${label}" is missing`, {
        expected: `- **${label}:** …`,
      })
    }
  }
  /** @type {Record<string, any>} */
  const ordered = {}
  for (const label of Object.keys(this.fields)) if (label in value) ordered[label] = value[label]
  return ordered
}

/**
 * A bullet list of `**Label:** value` items; the value is an object keyed by label.
 * @param {Record<string, any>} map
 */
export function fields(map) {
  if (!map || typeof map !== 'object' || Object.keys(map).length === 0) throw new TypeError('fields: expected an object of fields')
  /** @type {Record<string, any>} */
  const checked = {}
  for (const [label, s] of Object.entries(map)) {
    const sub = expectSchema(s, `fields.${label}`)
    if (!sub.readSpan) throw new TypeError(`fields.${label}: expected an inline combinator`)
    checked[label] = sub
  }
  return make('fields', { fields: checked, readRegion: readFields })
}

// ---------------------------------------------------------------------------------------------------------------
// list, checklist

/**
 * The one bullet list of a region. Returns the list, FAIL after an error, or ABSENT when the region is empty.
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 * @param {Ledger} led
 * @returns {List | typeof FAIL | typeof ABSENT}
 */
function theList(ctx, nodes, region, led) {
  const before = ctx.errors.length
  const rest = led.sift(nodes)
  const list = /** @type {List | undefined} */ (rest.find((n) => n.type === 'list'))
  led.close(rest.filter((n) => n !== list))
  if (!list) return rest.length === 0 && ctx.errors.length === before ? ABSENT : FAIL
  led.take(list)
  if (list.ordered) {
    ctx.error('ordered-list', region.path, startOf(list), endOf(list), 'expected a bullet list ("- "), not a numbered list')
    return FAIL
  }
  return list
}

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readList(ctx, nodes, region) {
  const led = new Ledger(ctx, region)
  const list = theList(ctx, nodes, region, led)
  if (list === FAIL || list === ABSENT) return list
  /** @type {any[]} */
  const out = []
  for (const it of list.children) {
    const [para, ...more] = it.children
    for (const m of more) led.unexpected(m)
    if (para?.type !== 'paragraph') {
      if (para) led.unexpected(para)
      else ctx.error('empty-value', region.path, startOf(it), endOf(it), 'this list item is empty')
      continue
    }
    const span = spanOf(para)
    if (reportInlineComments(ctx, span, region.path)) continue
    const v = this.item.readSpan(ctx, span, region.path)
    if (v !== FAIL) out.push(v)
  }
  checkCount(ctx, region, list.children.length, this, 'item', [startOf(list), endOf(list)])
  return out
}

/**
 * A bullet list, each item read by `item`.
 * @param {any} itemSchema  an inline combinator
 * @param {{ min?: number, max?: number }} [opts]
 */
export function list(itemSchema, opts = {}) {
  const it = expectSchema(itemSchema, 'list')
  if (!it.readSpan) throw new TypeError('list: the item must be an inline combinator')
  return make('list', { item: it, min: expectCount(opts.min, 'list'), max: expectCount(opts.max, 'list'), readRegion: readList })
}

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readChecklist(ctx, nodes, region) {
  const led = new Ledger(ctx, region)
  const list = theList(ctx, nodes, region, led)
  if (list === FAIL || list === ABSENT) return list
  /** @type {any[]} */
  const out = []
  /** @type {Set<string>} */
  const ids = new Set()
  for (const it of list.children) {
    const [para, ...more] = it.children
    // GFM only makes a task of an item whose first block is a paragraph, so `para` is one whenever `checked` is set.
    if (typeof it.checked !== 'boolean' || para?.type !== 'paragraph') {
      ctx.error('task-format', region.path, startOf(it), endOf(it), 'expected a task item: "- [ ] " or "- [x] "', {
        expected: '- [ ] …',
      })
      continue
    }
    const span = spanOf(para)
    if (reportInlineComments(ctx, span, region.path)) continue
    const head = this.item.readSpan(ctx, span, region.path)
    if (head === FAIL) continue
    const id = /** @type {string} */ (Object.values(head)[0]) // the first part is a token (checked by checklist())
    if (ids.has(id)) {
      const idNode = span.parts[0]
      ctx.error('duplicate-id', item(region.path, id), startOf(idNode), endOf(idNode), `the id "${id}" is used twice`)
      continue
    }
    ids.add(id)
    const path = item(region.path, id)
    const sub = ctx.region(region, path, startOf(it), endOf(it))
    /** @type {Record<string, any>} */
    let fieldsValue = {}
    const nested = more[0]?.type === 'list' ? more[0] : undefined
    if (this.fields && (nested || !this.fields.isOptional)) {
      const v = this.fields.readRegion(ctx, nested ? [nested] : [], sub)
      if (v !== FAIL) fieldsValue = v
    }
    for (const m of more) if (m !== nested || !this.fields) led.unexpected(m)
    out.push({ done: it.checked, ...head, ...fieldsValue })
  }
  checkCount(ctx, region, list.children.length, this, 'task', [startOf(list), endOf(list)])
  return out
}

/**
 * A task list. `item` is an object of inline parts (a token id, then a text), as in inline(); each task may hold a
 * nested fields list.
 * @param {Record<string, any>} itemParts
 * @param {{ fields?: any, min?: number, max?: number }} [opts]
 */
export function checklist(itemParts, opts = {}) {
  const f = opts.fields === undefined ? undefined : expectSchema(opts.fields, 'checklist.fields')
  if (f && f.kind !== 'fields') throw new TypeError('checklist: opts.fields must be a fields() schema')
  const parts = inlineParts(itemParts, 'checklist')
  if (!Object.values(parts)[0].tokenLike) throw new TypeError('checklist: the first part must be a token (the id)')
  return make('checklist', {
    item: inline(parts),
    fields: f,
    min: expectCount(opts.min, 'checklist'),
    max: expectCount(opts.max, 'checklist'),
    readRegion: readChecklist,
  })
}

// ---------------------------------------------------------------------------------------------------------------
// steps

/**
 * Paragraphs that each start with a bold keyword (M-27).
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readSteps(ctx, nodes, region) {
  const before = ctx.errors.length
  const led = new Ledger(ctx, region)
  const rest = led.sift(nodes)
  if (rest.length === 0) return ctx.errors.length === before ? ABSENT : FAIL
  /** @type {[string, any][]} */
  const out = []
  const keywords = /** @type {string[]} */ (this.keywords)
  for (const node of rest) {
    if (node.type !== 'paragraph') continue
    led.take(node)
    const [c0] = node.children
    const kw = c0.type === 'strong' ? plainOf(c0.children) : undefined
    if (kw === undefined || !keywords.includes(kw)) {
      const near = kw === undefined ? undefined : suggest(kw, keywords)
      const end = c0.type === 'strong' ? endOf(c0) : endOf(node)
      ctx.error('step-keyword', region.path, startOf(node), end, `a step starts with one of ${keywords.map((k) => `**${k}**`).join(', ')}`, {
        expected: keywords.join(' | '),
        found: kw ?? ctx.slice(startOf(node), end),
        ...(near && { fix: { replacement: `**${near}**` } }),
      })
      continue
    }
    let merged = false
    for (let j = 1; j < node.children.length; j++) {
      const prev = node.children[j - 1]
      const cur = node.children[j]
      if (cur.type !== 'strong' || prev.type !== 'text' || !/\n$/.test(prev.value)) continue
      if (!keywords.includes(plainOf(cur.children))) continue
      const between = ctx.slice(startOf(prev), startOf(cur))
      const nl = between.search(/\r?\n[ \t]*$|\r[ \t]*$/)
      const at = startOf(prev) + nl
      ctx.error('steps-merged', region.path, startOf(cur), endOf(cur), 'each step needs a paragraph of its own; put a blank line before it', {
        fix: { replacement: ctx.eol + ctx.eol, start: at, end: startOf(cur) },
      })
      merged = true
    }
    if (merged) continue
    const { span, gap } = afterSpace(ctx, node.children.slice(1), endOf(c0), endOf(node))
    if (span.parts.length === 0) {
      ctx.error('empty-value', region.path, startOf(c0), endOf(c0), `the step "${kw}" has no text`)
      continue
    }
    if (gap) {
      reportSpacing(ctx, region.path, gap, 'a keyword')
      continue
    }
    const v = this.text.readSpan(ctx, span, region.path)
    if (v !== FAIL) out.push([kw, v])
  }
  led.close(rest)
  return out
}

/**
 * Paragraphs that each start with a bold keyword, as in Given/When/Then.
 * @param {string[]} keywords
 */
export function steps(keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0 || !keywords.every((k) => typeof k === 'string' && k !== '')) {
    throw new TypeError('steps: expected a non-empty array of keywords')
  }
  return make('steps', { keywords: [...keywords], text: text(), readRegion: readSteps })
}

// ---------------------------------------------------------------------------------------------------------------
// table

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readTable(ctx, nodes, region) {
  const before = ctx.errors.length
  const led = new Ledger(ctx, region)
  const rest = led.sift(nodes)
  const table = /** @type {import('mdast').Table | undefined} */ (rest.find((n) => n.type === 'table'))
  led.close(rest.filter((n) => n !== table))
  if (!table) return rest.length === 0 && ctx.errors.length === before ? ABSENT : FAIL
  led.take(table)
  const columns = Object.keys(this.columns)
  const [header, ...rows] = table.children
  const names = header.children.map((c) => normalizeName(plainOf(c.children)))
  if (names.length !== columns.length || names.some((n, i) => n !== columns[i])) {
    ctx.error('table-header', region.path, startOf(header), endOf(header), `the table's columns are ${columns.join(', ')}`, {
      expected: `| ${columns.join(' | ')} |`,
      found: `| ${names.join(' | ')} |`,
    })
    return FAIL
  }
  /** @type {Record<string, any>[]} */
  const out = []
  for (const row of rows) {
    if (row.children.length !== columns.length) {
      ctx.error('table-cells', region.path, startOf(row), endOf(row), `this row has ${row.children.length} cells; the header has ${columns.length}`, {
        expected: String(columns.length),
        found: String(row.children.length),
      })
      continue
    }
    /** @type {Record<string, any>} */
    const value = {}
    let ok = true
    row.children.forEach((cell, i) => {
      const col = columns[i]
      const sub = this.columns[col]
      const span = spanOf(cell)
      if (span.parts.length === 0) {
        if (!sub.isOptional) {
          ctx.error('empty-value', region.path, startOf(cell), endOf(cell), `the "${col}" cell is empty`)
          ok = false
        }
        return
      }
      if (reportInlineComments(ctx, span, region.path)) {
        ok = false
        return
      }
      const v = sub.readSpan(ctx, span, region.path)
      if (v === FAIL) ok = false
      else value[col] = v
    })
    if (ok) out.push(value)
  }
  return out
}

/**
 * A GFM table with exactly these headers; the value is one object per row.
 * @param {Record<string, any>} columns
 */
export function table(columns) {
  if (!columns || typeof columns !== 'object' || Object.keys(columns).length === 0) throw new TypeError('table: expected an object of columns')
  /** @type {Record<string, any>} */
  const checked = {}
  for (const [name, s] of Object.entries(columns)) {
    const sub = expectSchema(s, `table.${name}`)
    if (!sub.readSpan) throw new TypeError(`table.${name}: expected an inline combinator`)
    checked[name] = sub
  }
  return make('table', { columns: checked, readRegion: readTable })
}

// ---------------------------------------------------------------------------------------------------------------
// code

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readCode(ctx, nodes, region) {
  const before = ctx.errors.length
  const led = new Ledger(ctx, region)
  const rest = led.sift(nodes, { codeLang: this.lang ?? null })
  const code = /** @type {import('mdast').Code | undefined} */ (rest.find((n) => n.type === 'code'))
  led.close(rest.filter((n) => n !== code))
  if (!code) return rest.length === 0 && ctx.errors.length === before ? ABSENT : FAIL
  led.take(code) // sift() has taken unclosed and indented code blocks, so this one is a closed fence
  const lang = code.lang ?? null
  if (this.lang !== undefined && lang !== this.lang) {
    const s = startOf(code)
    const firstLine = ctx.slice(s, endOf(code)).split(/\r\n|\r|\n/)[0]
    const fence = /** @type {RegExpExecArray} */ (/^[ \t]*(`{3,}|~{3,})/.exec(firstLine))
    ctx.error('code-lang', region.path, s, s + firstLine.length, `the code block's language must be "${this.lang}"`, {
      expected: this.lang,
      found: lang ?? '',
      fix: { replacement: fence[0] + this.lang },
    })
    return FAIL
  }
  return { lang, code: code.value.replace(/\r\n?/g, '\n') }
}

/**
 * One fenced code block; `lang` must match when given. `example` is the code.
 * @param {{ lang?: string, example?: string }} [opts]
 */
export function code(opts = {}) {
  if (opts.lang !== undefined && (typeof opts.lang !== 'string' || !/^\S+$/.test(opts.lang))) {
    throw new TypeError('code: lang must be a word')
  }
  return make('code', { lang: opts.lang, example: opts.example, readRegion: readCode })
}
