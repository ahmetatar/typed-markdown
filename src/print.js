// Canonical printer (SPEC.md section 5): a value laid out in the one canonical form. Values that hold
// Markdown (text, prose) are printed as written; only the structure around them is laid out here. Every printer
// returns text with "\n" line endings and no trailing line ending; the caller converts to the file's line ending.
// Used by print, format and set (edit.js), template and example.

import { read } from './read.js'
import { describeRegion } from './card.js'

/** A document with errors, or a result that would not read back as intended. `errors` holds the reader's errors. */
export class DocumentError extends Error {
  /**
   * @param {string} message
   * @param {import('./diagnostics.js').TmdError[]} errors
   */
  constructor(message, errors) {
    super(message)
    this.name = 'DocumentError'
    this.errors = errors
  }
}

/**
 * True when a value read from a document equals the value a caller gave. A string stands for a text or prose value
 * with that Markdown (`{ md }`); everything else is compared exactly. Keys whose given value is undefined are absent.
 * @param {any} got   as read
 * @param {any} want  as given
 * @returns {boolean}
 */
export function sameValue(got, want) {
  if (typeof want === 'string' && isObject(got) && typeof got.md === 'string') return got.md === want
  if (Array.isArray(want)) return Array.isArray(got) && got.length === want.length && want.every((w, i) => sameValue(got[i], w))
  if (isObject(want)) {
    if (!isObject(got)) return false
    const keys = Object.keys(want).filter((k) => want[k] !== undefined)
    return keys.length === Object.keys(got).length && keys.every((k) => k in got && sameValue(got[k], want[k]))
  }
  return got === want
}

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * The keys of `v` that `keys` names and that are not undefined.
 * @param {Record<string, any> | undefined} v
 * @param {string[]} keys
 */
export function pick(v, keys) {
  /** @type {Record<string, any>} */
  const out = {}
  for (const k of keys) if (v?.[k] !== undefined) out[k] = v[k]
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Inline values

/**
 * A code span holding `v`: the shortest backtick fence that no run of backticks inside matches, with a space on each
 * side when the value starts or ends with a backtick or with spaces on both ends (CommonMark strips one of each).
 * In a table cell every `|` is written `\|`, which GFM reads back as `|` inside a code span too.
 * @param {unknown} v
 * @param {boolean} [cell]  the span is in a table cell
 */
export function tokenMd(v, cell = false) {
  if (typeof v !== 'string') throw new TypeError(`expected a token value (a string), got ${JSON.stringify(v)}`)
  const runs = new Set((v.match(/`+/g) ?? []).map((r) => r.length))
  let n = 1
  while (runs.has(n)) n++
  const fence = '`'.repeat(n)
  const pad = /^`|`$/.test(v) || (v.startsWith(' ') && v.endsWith(' ') && v.trim() !== '') ? ' ' : ''
  return fence + pad + (cell ? v.replaceAll('|', '\\|') : v) + pad + fence
}

/**
 * The Markdown of a text or prose value: a string, or an object with `md`.
 * @param {unknown} v
 */
export function textMd(v) {
  if (typeof v === 'string') return v
  if (isObject(v) && typeof v.md === 'string') return v.md
  throw new TypeError(`expected Markdown (a string or { md }), got ${JSON.stringify(v)}`)
}

/** Continuation lines get `ind` in front. @param {string} s @param {string} ind */
const indent = (s, ind) => (ind === '' ? s : s.replace(/\n/g, '\n' + ind))

/**
 * Inline content: a token, tokens, a text or an inline() value. `ind` goes in front of continuation lines.
 * @param {any} schema
 * @param {any} v
 * @param {string} ind
 * @param {boolean} [cell]  the span is in a table cell: tokens escape `|` (text is Markdown as written there)
 * @returns {string}
 */
export function spanMd(schema, v, ind, cell = false) {
  switch (schema.kind) {
    case 'tokens':
    case 'paths':
    case 'refs':
      if (!Array.isArray(v)) throw new TypeError(`expected a list of tokens, got ${JSON.stringify(v)}`)
      return v.map((t) => tokenMd(t, cell)).join(', ')
    case 'text':
      return indent(textMd(v), ind)
    case 'inline':
      return Object.entries(schema.parts)
        .filter(([k]) => v?.[k] !== undefined)
        .map(([k, s]) => spanMd(s, v[k], ind, cell))
        .join(' ')
    default:
      return tokenMd(v, cell)
  }
}

/** A field's value; null is `—` (M-17). @param {any} schema @param {any} v @param {string} ind */
export const fieldValueMd = (schema, v, ind) => (v === null ? '—' : spanMd(schema, v, ind))

// ---------------------------------------------------------------------------------------------------------------
// Blocks

/**
 * A fields list in schema order. `ind` goes in front of every line after the first.
 * @param {any} schema  a fields() schema
 * @param {Record<string, any>} v
 * @param {string} ind
 */
export function fieldsMd(schema, v, ind) {
  /** @type {string[]} */
  const lines = []
  for (const [label, sub] of Object.entries(schema.fields)) {
    if (v[label] !== undefined) lines.push(`- **${label}:** ${fieldValueMd(sub, v[label], ind + '  ')}`)
  }
  return lines.join('\n' + ind)
}

/**
 * One task with its nested fields. `ind` goes in front of every line after the first.
 * @param {any} schema  a checklist() schema
 * @param {Record<string, any>} t
 * @param {string} ind
 */
export function taskMd(schema, t, ind) {
  let s = `- [${t.done ? 'x' : ' '}] ` + spanMd(schema.item, pick(t, Object.keys(schema.item.parts)), ind + '  ')
  if (schema.fields) {
    const f = pick(t, Object.keys(schema.fields.fields))
    if (Object.keys(f).length > 0) s += '\n' + ind + '  ' + fieldsMd(schema.fields, f, ind + '  ')
  }
  return s
}

/** @param {string} kw @param {unknown} t */
export const stepMd = (kw, t) => `**${kw}** ${textMd(t)}`

const ALIGN = { left: ':---', right: '---:', center: ':---:', none: '---' }

/** @param {string[]} cells */
const rowLine = (cells) => '| ' + cells.join(' | ') + ' |'

/**
 * One table row; an absent optional cell is empty.
 * @param {any} schema  a table() schema
 * @param {Record<string, any>} row
 */
export function rowMd(schema, row) {
  return rowLine(Object.entries(schema.columns).map(([col, sub]) => (row[col] === undefined ? '' : spanMd(sub, row[col], '', true))))
}

/**
 * @param {any} schema  a table() schema
 * @param {Record<string, any>[]} rows
 * @param {(string | null | undefined)[]} [align]  per column, as mdast gives it
 */
export function tableMd(schema, rows, align = []) {
  const cols = Object.keys(schema.columns)
  const delim = cols.map((_, i) => ALIGN[/** @type {keyof typeof ALIGN} */ (align[i] ?? 'none')])
  return [rowLine(cols), rowLine(delim), ...rows.map((r) => rowMd(schema, r))].join('\n')
}

/**
 * A fenced code block: backticks, one more than the longest run of backticks in the code, at least three.
 * @param {{ lang?: string | null, code: string }} v
 */
export function codeMd(v) {
  if (!isObject(v) || typeof v.code !== 'string') throw new TypeError(`expected { lang, code }, got ${JSON.stringify(v)}`)
  let n = 3
  for (const m of v.code.matchAll(/`+/g)) n = Math.max(n, m[0].length + 1)
  const fence = '`'.repeat(n)
  return fence + (v.lang ?? '') + '\n' + (v.code === '' ? '' : v.code + '\n') + fence
}

/**
 * One entry of a repeat: its heading, its fields list, its body, a blank line between them.
 * @param {any} sec  a section() schema
 * @param {Record<string, any>} v
 */
export function entryMd(sec, v) {
  const head = pick(v, Object.keys(sec.heading.inline.parts))
  const out = ['#'.repeat(sec.heading.depth) + ' ' + spanMd(sec.heading.inline, head, '')]
  if (sec.fields) {
    const f = pick(v, Object.keys(sec.fields.fields))
    if (Object.keys(f).length > 0) out.push(fieldsMd(sec.fields, f, ''))
  }
  if (sec.body && v.body !== undefined) out.push(regionMd(sec.body, v.body))
  return blocks(out)
}

/**
 * The blocks of a region from its value.
 * @param {any} schema  a block combinator
 * @param {any} v
 * @returns {string}
 */
export function regionMd(schema, v) {
  switch (schema.kind) {
    case 'prose':
    case 'text':
      return textMd(v)
    case 'fields':
      return fieldsMd(schema, v, '')
    case 'list':
      return list(v).map((x) => '- ' + spanMd(schema.item, x, '  ')).join('\n')
    case 'checklist':
      return list(v).map((t) => taskMd(schema, t, '')).join('\n')
    case 'steps':
      return list(v).map(([kw, t]) => stepMd(kw, t)).join('\n\n')
    case 'table':
      return tableMd(schema, list(v))
    case 'code':
      return codeMd(v)
    default: // repeat
      return list(v).map((e) => entryMd(schema.section, e)).join('\n\n')
  }
}

/** @param {unknown} v @returns {any[]} */
function list(v) {
  if (!Array.isArray(v)) throw new TypeError(`expected an array, got ${JSON.stringify(v)}`)
  return v
}

/** Joins blocks with a blank line, leaving out empty ones. @param {string[]} parts */
export const blocks = (parts) => parts.filter((p) => p !== '').join('\n\n')

/**
 * A whole document from its value, ending with a line ending.
 * @param {any} schema  a doc() schema
 * @param {Record<string, any>} v
 */
export function docMd(schema, v) {
  if (!isObject(v)) throw new TypeError(`expected a document value (an object), got ${JSON.stringify(v)}`)
  const out = ['# ' + textMd(v.title)]
  if (schema.intro && v.intro !== undefined) out.push(regionMd(schema.intro, v.intro))
  if (schema.sections) {
    for (const [name, sub] of schema.sections.entries) {
      if (v[name] !== undefined) out.push(blocks(['## ' + name, regionMd(sub, v[name])]))
    }
  }
  if (schema.body && v.body !== undefined) out.push(regionMd(schema.body, v.body))
  return blocks(out) + '\n'
}

/**
 * Reads `text` back and throws unless it reads with zero errors as `want`.
 * @param {string} text
 * @param {any} schema
 * @param {any} want
 * @param {string} who
 */
function verify(text, schema, want, who) {
  const r = read(text, schema)
  if (r.errors.length > 0) throw new DocumentError(`${who}: the result does not read cleanly`, r.errors)
  if (!sameValue(r.value, want)) throw new DocumentError(`${who}: the result reads back as a different value`, [])
}

/** @param {unknown} schema @param {string} who */
function expectDoc(schema, who) {
  if (!schema || /** @type {any} */ (schema).kind !== 'doc') throw new TypeError(`${who}: the schema must be a doc()`)
}

/**
 * A document from a value, in canonical form ("\n" line endings). Throws a DocumentError when the result would not
 * read back as the same value with zero errors.
 * @param {any} schema  a doc() schema
 * @param {any} value
 */
export function print(schema, value) {
  expectDoc(schema, 'print')
  const text = docMd(schema, value)
  verify(text, schema, value, 'print')
  return text
}

// ---------------------------------------------------------------------------------------------------------------
// example

const DEFAULTS = /** @type {Record<string, string>} */ ({
  token: 'value',
  command: 'command',
  path: 'path/to/file',
  ref: 'id',
  tokens: 'value',
  paths: 'path/to/file',
  refs: 'id',
  text: 'Text',
})

/**
 * @param {any} s
 * @param {string} where
 */
function noPattern(s, where) {
  if (s.pattern) throw new TypeError(`example: ${where} has a pattern, so it needs an example (the "example" option)`)
}

/**
 * An example value for a schema, from the `example` options, the first choice of a oneOf(), or a placeholder.
 * @param {any} s
 * @param {string} where  schema path, for messages
 * @returns {any}
 */
function exampleOf(s, where) {
  switch (s.kind) {
    case 'token':
    case 'command':
    case 'path':
    case 'ref':
    case 'text':
      if (s.example !== undefined) return s.example
      noPattern(s, where)
      return DEFAULTS[s.kind]
    case 'oneOf':
      return s.values[0]
    case 'tokens':
    case 'paths':
    case 'refs':
      if (s.example !== undefined) return s.example
      noPattern(s, where)
      return Array(count(s)).fill(DEFAULTS[s.kind])
    case 'inline':
      return Object.fromEntries(Object.entries(s.parts).map(([k, p]) => [k, exampleOf(p, `${where}.${k}`)]))
    case 'prose':
      return s.example ?? 'Text.'
    case 'code':
      return { lang: s.lang ?? null, code: s.example ?? 'code' }
    case 'fields':
      return Object.fromEntries(
        Object.entries(s.fields).map(([k, f]) => [k, f.allowsNone && f.example === undefined ? null : exampleOf(f, `${where}.${k}`)]),
      )
    case 'list':
      return Array.from({ length: count(s) }, () => exampleOf(s.item, `${where}[]`))
    case 'checklist':
      return distinct(
        Array.from({ length: count(s) }, () => ({
          done: false,
          ...exampleOf(s.item, `${where}[]`),
          ...(s.fields ? exampleOf(s.fields, `${where}[]`) : {}),
        })),
        (t) => t[Object.keys(s.item.parts)[0]],
        where,
        'the id part',
      )
    case 'steps':
      return s.keywords.map((/** @type {string} */ k) => [k, DEFAULTS.text])
    case 'table':
      return [Object.fromEntries(Object.entries(s.columns).map(([k, c]) => [k, exampleOf(c, `${where}.${k}`)]))]
    default: // repeat
      return repeatExample(s, where)
  }
}

/** At least one item, at least `min`, at most `max`. @param {{ min?: number, max?: number }} s */
const count = (s) => Math.min(Math.max(1, s.min ?? 0), s.max ?? Infinity)

/**
 * @param {any} sec
 * @param {string} where
 */
function sectionExample(sec, where) {
  return {
    ...exampleOf(sec.heading.inline, where),
    ...(sec.fields ? exampleOf(sec.fields, where) : {}),
    ...(sec.body ? { body: exampleOf(sec.body, `${where}.body`) } : {}),
  }
}

/**
 * The section's examples (one, or an array), then placeholders, as many as the repeat's `min` (at least one).
 * @param {any} s
 * @param {string} where
 */
function repeatExample(s, where) {
  const sec = s.section
  const given = sec.example === undefined ? [] : [sec.example].flat()
  const n = Math.min(Math.max(count(s), given.length), s.max ?? Infinity)
  const out = given.slice(0, n)
  while (out.length < n) out.push(sectionExample(sec, `${where}[]`))
  const [idKey] = Object.keys(sec.heading.inline.parts)
  return distinct(out, (e) => e[idKey], where, 'its entries')
}

/**
 * @template T
 * @param {T[]} items
 * @param {(t: T) => unknown} id
 * @param {string} where
 * @param {string} what
 */
function distinct(items, id, where, what) {
  const ids = items.map((t) => JSON.stringify(id(t)))
  if (new Set(ids).size !== ids.length) {
    throw new TypeError(`example: ${where} needs ${items.length} items with distinct ids; give ${what} examples (section({ example: [...] }) for a repeat)`)
  }
  return items
}

/**
 * The value example() prints.
 * @param {any} schema  a doc() schema
 */
export function exampleValue(schema) {
  expectDoc(schema, 'example')
  /** @type {Record<string, any>} */
  const v = { title: schema.title.example ?? (noPattern(schema.title, 'title'), 'Title') }
  if (schema.intro) v.intro = exampleOf(schema.intro, 'intro')
  if (schema.sections) for (const [name, sub] of schema.sections.entries) v[name] = exampleOf(sub, name)
  if (schema.body) v.body = exampleOf(schema.body, 'body')
  return v
}

/**
 * A document built from the schema's example values. Reads with zero errors (checked).
 * @param {any} schema  a doc() schema
 */
export function example(schema) {
  return print(schema, exampleValue(schema))
}

// ---------------------------------------------------------------------------------------------------------------
// template

/** An HTML comment; "--" cannot appear inside one. @param {string} s */
const comment = (s) => `<!-- ${s.replace(/--/g, '- -')} -->`

/**
 * What a region of the template holds: the labels of the required fields with no value (an optional field is named
 * in a comment), or a comment that says what goes there.
 * @param {any} s
 */
function templateRegion(s) {
  if (s.kind !== 'fields') return comment(describeRegion(s))
  const entries = Object.entries(s.fields)
  const required = entries.filter(([, f]) => !f.isOptional).map(([k]) => `- **${k}:**`)
  const optional = entries.filter(([, f]) => f.isOptional).map(([k]) => `**${k}:**`)
  return blocks([required.join('\n'), optional.length ? comment(`optional fields: ${optional.join(', ')}`) : ''])
}

/**
 * An empty document: every heading, every required field label, and a comment where other content goes. It reads
 * with only errors about required values that are missing (REQUIRED_VALUE; law L9).
 * @param {any} schema  a doc() schema
 */
export function template(schema) {
  expectDoc(schema, 'template')
  const out = ['#']
  if (schema.intro) out.push(comment(`intro: ${describeRegion(schema.intro)}`))
  if (schema.sections) for (const [name, sub] of schema.sections.entries) out.push('## ' + name, templateRegion(sub))
  if (schema.body) out.push(templateRegion(schema.body))
  return blocks(out) + '\n'
}

/** The error codes a template may raise: each is about a required value that is missing. */
export const REQUIRED_VALUE = new Set(['empty-value', 'missing-field', 'missing-section', 'item-count'])
