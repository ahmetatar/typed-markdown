// The generator of SPEC.md 9.3: random valid values for a schema, and a renderer that writes them as
// documents using every form the matrix accepts (BOM, CRLF, `*`/`+` bullets, `__` labels, closing `#`s, loose lists,
// HTML comments, non-ASCII text, `,` + line break between tokens, fields out of order, `~~~` fences, `[X]`, lazy
// continuation lines, extra blank lines, table alignment). The renderer is written apart from src/print.js, so a
// generated document is an independent check of the reader and the writer: it must read to the value it came from.
// Every document records the variants and combinators it used; a meta-test checks the corpus reaches all of them.

/** @typedef {ReturnType<typeof import('./rng.js').rng>} Rng */

// ---------------------------------------------------------------------------------------------------------------
// Strings for a pattern: a small regex subset (literals, escapes \d \w, classes, groups, alternation, quantifiers).

/**
 * @param {RegExp} re
 * @param {Rng} r
 */
export function fromPattern(re, r) {
  const src = re.source
  let i = 0
  /** @returns {(r: Rng) => string} */
  const alt = () => {
    const branches = [seq()]
    while (src[i] === '|') {
      i++
      branches.push(seq())
    }
    return (r) => r.pick(branches)(r)
  }
  const seq = () => {
    /** @type {((r: Rng) => string)[]} */
    const parts = []
    while (i < src.length && src[i] !== '|' && src[i] !== ')') {
      const a = atom()
      const q = quant()
      parts.push((r) => {
        const n = q.min + r.int(q.max - q.min + 1)
        let s = ''
        for (let k = 0; k < n; k++) s += a(r)
        return s
      })
    }
    return (/** @type {Rng} */ r) => parts.map((p) => p(r)).join('')
  }
  const quant = () => {
    const c = src[i]
    if (c === '*') return (i++, { min: 0, max: 3 })
    if (c === '+') return (i++, { min: 1, max: 3 })
    if (c === '?') return (i++, { min: 0, max: 1 })
    const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i))
    if (!m) return { min: 1, max: 1 }
    i += m[0].length
    const min = Number(m[1])
    return { min, max: m[2] ? (m[3] ? Number(m[3]) : min + 3) : min }
  }
  /** @returns {(r: Rng) => string} */
  const atom = () => {
    const c = src[i++]
    if (c === '^' || c === '$') return () => ''
    if (c === '(') {
      if (src.startsWith('?:', i)) i += 2
      const a = alt()
      i++ // ')'
      return a
    }
    if (c === '[') {
      if (src[i] === '^') throw new Error(`fromPattern: negated classes are not supported (${re})`)
      /** @type {string[]} */
      const chars = []
      while (src[i] !== ']') {
        let a = src[i++]
        if (a === '\\') a = escape(src[i++]).join('')
        if (src[i] === '-' && src[i + 1] !== ']') {
          const b = src[i + 1]
          i += 2
          for (let k = a.charCodeAt(0); k <= b.charCodeAt(0); k++) chars.push(String.fromCharCode(k))
        } else chars.push(...a)
      }
      i++
      return (r) => r.pick(chars)
    }
    if (c === '\\') {
      const set = escape(src[i++])
      return (r) => r.pick(set)
    }
    if (c === '.') return (r) => r.pick(['a', 'b', 'z'])
    return () => c
  }
  /** @param {string} c */
  const escape = (c) => (c === 'd' ? [...'0123456789'] : c === 'w' ? [...'abcxyz019_'] : [c])
  return alt()(r)
}

// ---------------------------------------------------------------------------------------------------------------
// Values

const WORDS = ['alpha', 'beta', 'Gamma', 'délta', 'ünïcode', 'naïve', 'Ωmega', '日本語', 'emoji😀', 'zeta', 'kappa']
/** [md, plain] */
const MARKUP = [
  ['*em*', 'em'],
  ['`code`', 'code'],
  ['[link](https://example.com)', 'link'],
  ['**bold**', 'bold'],
]
const TOKENS = ['x', 'id-1', 'a b', 'a`b', 'ünï', 'v1.2', 'x_y', 'a|b']
const COMMANDS = ['npm test', 'node --test', 'make all']
const PATHS = ['src/a.js', 'tests/x.test.js', 'docs/ü.md']
const REFS = ['AC-01', 'orders', 'T-02']

/**
 * @param {Rng} r
 * @param {boolean} multiline
 */
function genText(r, multiline) {
  const n = 1 + r.int(4)
  const md = []
  const plain = []
  for (let k = 0; k < n; k++) {
    const [m, p] = k > 0 && r.int(5) === 0 ? r.pick(MARKUP) : [r.pick(WORDS), '']
    md.push(m)
    plain.push(p || m)
  }
  let sep = Array(n - 1).fill(' ')
  if (multiline && n > 1 && r.int(3) === 0) sep[r.int(n - 1)] = '\n'
  const join = (/** @type {string[]} */ xs) => xs.map((x, k) => (k === 0 ? x : sep[k - 1] + x)).join('')
  return { md: join(md), plain: join(plain) }
}

/**
 * @param {any} s
 * @param {Rng} r
 */
function genToken(s, r) {
  if (s.pattern) return fromPattern(s.pattern, r)
  switch (s.kind) {
    case 'oneOf':
      return r.pick(s.values)
    case 'command':
      return r.pick(COMMANDS)
    case 'path':
    case 'paths':
      return r.pick(PATHS)
    case 'ref':
    case 'refs':
      return r.pick(REFS)
    default:
      return r.pick(TOKENS)
  }
}

/** @param {{ min?: number, max?: number }} s @param {Rng} r @param {number} lo */
function count(s, r, lo) {
  const min = Math.max(lo, s.min ?? 0)
  const max = Math.min(s.max ?? min + 3, min + 3)
  return min + r.int(max - min + 1)
}

/**
 * An inline value. `line`: it must fit on one line (a heading or a table cell).
 * @param {any} s
 * @param {Rng} r
 * @param {boolean} line
 * @returns {any}
 */
export function genSpan(s, r, line) {
  switch (s.kind) {
    case 'text':
      if (s.pattern) {
        const v = fromPattern(s.pattern, r)
        return { md: v, plain: v }
      }
      return genText(r, !line)
    case 'tokens':
    case 'paths':
    case 'refs':
      return Array.from({ length: count(s, r, 1) }, () => genToken(s, r))
    case 'inline': {
      /** @type {Record<string, any>} */
      const v = {}
      for (const [k, p] of Object.entries(s.parts)) if (!p.isOptional || r.int(2)) v[k] = genSpan(p, r, line)
      return v
    }
    default:
      return genToken(s, r)
  }
}

/**
 * @param {any} s  a fields() schema
 * @param {Rng} r
 */
function genFields(s, r) {
  /** @type {Record<string, any>} */
  const v = {}
  for (const [k, f] of Object.entries(s.fields)) {
    if (f.isOptional && r.int(5) < 2) continue
    v[k] = f.allowsNone && r.int(3) === 0 ? null : genSpan(f, r, false)
  }
  return v
}

/** @param {Rng} r @param {boolean} paragraphsOnly */
function genProse(r, paragraphsOnly) {
  const blocks = [genText(r, true).md]
  const more = paragraphsOnly
    ? () => r.pick([genText(r, true).md, '<!-- a note -->'])
    : () => r.pick([genText(r, true).md, '- alpha\n- beta', '```\ncode()\n```', '> a quote', '<!-- a note -->'])
  for (let k = r.int(3); k > 0; k--) blocks.push(more())
  return { md: blocks.join('\n\n') }
}

/**
 * Distinct ids for `n` items; gives up (fewer items) when the pattern has too few values.
 * @param {number} n
 * @param {() => any} make
 * @param {(v: any) => string} idOf
 */
function distinct(n, make, idOf) {
  const out = []
  const seen = new Set()
  for (let tries = 0; out.length < n && tries < n * 20; tries++) {
    const v = make()
    if (seen.has(idOf(v))) continue
    seen.add(idOf(v))
    out.push(v)
  }
  return out
}

/** @param {any} parts @param {any} v */
export const idOf = (parts, v) => {
  const first = v[Object.keys(parts)[0]]
  return typeof first === 'object' ? first.plain : first
}

/**
 * A region's value. `opts.paragraphsOnly`: a prose intro before a block body.
 * @param {any} s
 * @param {Rng} r
 * @param {{ paragraphsOnly?: boolean }} [opts]
 * @returns {any}
 */
export function genRegion(s, r, opts = {}) {
  switch (s.kind) {
    case 'prose':
      return genProse(r, opts.paragraphsOnly === true)
    case 'text':
      return genText(r, true)
    case 'fields':
      return genFields(s, r)
    case 'list':
      return Array.from({ length: count(s, r, 1) }, () => genSpan(s.item, r, false))
    case 'checklist':
      return distinct(count(s, r, 1), () => genTask(s, r), (t) => idOf(s.item.parts, t))
    case 'steps':
      return Array.from({ length: 1 + r.int(4) }, () => [r.pick(s.keywords), genText(r, true)])
    case 'table':
      return Array.from({ length: r.int(4) }, () => genRow(s, r))
    case 'code':
      return { lang: s.lang ?? r.pick([null, 'js']), code: r.pick(['', 'x = 1', 'a\nb', 'use ``` here', '  indented', 'one\n\ntwo']) }
    default: // repeat
      return distinct(count(s, r, 0), () => genEntry(s.section, r), (e) => idOf(s.section.heading.inline.parts, e))
  }
}

/** @param {any} s @param {Rng} r */
export function genTask(s, r) {
  return { done: r.int(2) === 1, ...genSpan(s.item, r, false), ...(s.fields && (!s.fields.isOptional || r.int(2)) ? genFields(s.fields, r) : {}) }
}

/** @param {any} s @param {Rng} r */
export function genRow(s, r) {
  /** @type {Record<string, any>} */
  const row = {}
  for (const [k, c] of Object.entries(s.columns)) if (!c.isOptional || r.int(2)) row[k] = genSpan(c, r, true)
  return row
}

/**
 * One entry of a repeat; retried until the section's check passes.
 * @param {any} sec
 * @param {Rng} r
 */
export function genEntry(sec, r) {
  for (;;) {
    /** @type {Record<string, any>} */
    const v = { ...genSpan(sec.heading.inline, r, true) }
    if (sec.fields && (!sec.fields.isOptional || r.int(3))) Object.assign(v, genFields(sec.fields, r))
    if (sec.body && (!sec.body.isOptional || r.int(3))) v.body = genRegion(sec.body, r)
    const msg = sec.check?.(v)
    if (!msg || (Array.isArray(msg) && msg.length === 0)) return v
  }
}

/**
 * A random valid value for a doc() schema.
 * @param {any} schema
 * @param {Rng} r
 */
export function genDoc(schema, r) {
  /** @type {Record<string, any>} */
  const v = { title: genSpan(schema.title, r, true) }
  if (schema.intro && (!schema.intro.isOptional || r.int(2))) {
    v.intro = genRegion(schema.intro, r, { paragraphsOnly: schema.body !== undefined && schema.body.kind !== 'repeat' })
  }
  if (schema.sections) {
    for (const [name, sub] of schema.sections.entries) if (!sub.isOptional || r.int(3)) v[name] = genRegion(sub, r)
  }
  if (schema.body && (!schema.body.isOptional || r.int(3))) v.body = genRegion(schema.body, r)
  return v
}

// ---------------------------------------------------------------------------------------------------------------
// Rendering with variants

/**
 * @typedef {object} Render
 * @property {Rng} r
 * @property {Set<string>} used
 * @property {boolean} plain  no variants: the canonical layout
 */

/** @param {Render} R @param {string} name @param {number} odds  1 in odds */
function maybe(R, name, odds) {
  if (R.plain || R.r.int(odds) !== 0) return false
  R.used.add(name)
  return true
}

/** @param {string} v */
const tok = (v) => (v.includes('`') ? '`` ' + v + ' ``' : '`' + v + '`')

/** @param {string} s */
const nonAscii = (s) => /[^\x00-\x7f]/.test(s)

/**
 * @param {Render} R
 * @param {any} s
 * @param {any} v
 * @param {string} ind  continuation indent
 * @param {boolean} field  inside a field value: tokens may wrap
 * @returns {string}
 */
function span(R, s, v, ind, field) {
  R.used.add(`kind:${s.kind}`)
  switch (s.kind) {
    case 'text': {
      if (nonAscii(v.md)) R.used.add('nonascii')
      const lazy = v.md.includes('\n') && field && maybe(R, 'lazy', 3)
      return lazy ? v.md : v.md.replace(/\n/g, '\n' + ind)
    }
    case 'tokens':
    case 'paths':
    case 'refs':
      return v.map((/** @type {string} */ t, /** @type {number} */ k) => (k === 0 ? '' : field && maybe(R, 'wrap', 3) ? ',\n' + ind : ', ') + tok(t)).join('')
    case 'inline':
      return Object.entries(s.parts)
        .filter(([k]) => v[k] !== undefined)
        .map(([k, p]) => span(R, p, v[k], ind, field))
        .join(' ')
    default:
      return tok(v)
  }
}

/** @param {Render} R */
function bullet(R) {
  if (maybe(R, 'bullet*', 4)) return '*'
  if (maybe(R, 'bullet+', 4)) return '+'
  return '-'
}

/** Joins list items, sometimes loose. @param {Render} R @param {string[]} items @param {string} ind */
function listJoin(R, items, ind) {
  return items.join(items.length > 1 && maybe(R, 'loose', 4) ? '\n\n' + ind : '\n' + ind)
}

/**
 * @param {Render} R
 * @param {any} s  a fields() schema
 * @param {Record<string, any>} v
 * @param {string} ind
 */
function fieldsR(R, s, v, ind) {
  R.used.add('kind:fields')
  const b = bullet(R)
  let keys = Object.keys(s.fields).filter((k) => v[k] !== undefined)
  if (keys.length > 1 && maybe(R, 'reorder', 4)) keys = [...keys].reverse()
  const items = keys.map((k) => {
    const strong = maybe(R, 'strong__', 4) ? '__' : '**'
    const val = v[k] === null ? (R.used.add('none'), '—') : span(R, s.fields[k], v[k], ind + '  ', true)
    return `${b} ${strong}${k}:${strong} ${val}`
  })
  return listJoin(R, items, ind)
}

/** @param {Render} R @param {number} depth @param {string} content */
function headingR(R, depth, content) {
  return '#'.repeat(depth) + ' ' + content + (maybe(R, 'closing#', 4) ? ' ' + '#'.repeat(1 + R.r.int(3)) : '')
}

/**
 * The blocks of a region, with comments mixed in where a structured region allows them.
 * @param {Render} R
 * @param {any} s
 * @param {any} v
 * @returns {string[]}
 */
function regionR(R, s, v) {
  R.used.add(`kind:${s.kind}`)
  /** @type {string[]} */
  let out
  switch (s.kind) {
    case 'prose':
      if (nonAscii(v.md)) R.used.add('nonascii')
      return [v.md]
    case 'text':
      out = [span(R, s, v, '', false)]
      break
    case 'fields':
      out = Object.keys(v).length ? [fieldsR(R, s, v, '')] : []
      break
    case 'list': {
      const b = bullet(R)
      out = [listJoin(R, v.map((/** @type {any} */ x) => `${b} ${span(R, s.item, x, '  ', true)}`), '')]
      break
    }
    case 'checklist': {
      const b = bullet(R)
      const items = v.map((/** @type {any} */ t) => {
        const box = t.done ? (maybe(R, 'taskX', 3) ? 'X' : 'x') : ' '
        let item = `${b} [${box}] ` + span(R, s.item, t, '  ', true)
        const f = s.fields ? Object.keys(s.fields.fields).filter((k) => t[k] !== undefined) : []
        if (f.length) item += '\n  ' + fieldsR(R, s.fields, Object.fromEntries(f.map((k) => [k, t[k]])), '  ')
        return item
      })
      out = [listJoin(R, items, '')]
      break
    }
    case 'steps':
      out = v.map((/** @type {[string, any]} */ [kw, t]) => {
        const strong = maybe(R, 'strong__', 6) ? '__' : '**'
        return `${strong}${kw}${strong} ${span(R, s.text, t, '', false)}`
      })
      break
    case 'table': {
      const cols = Object.keys(s.columns)
      const line = (/** @type {string[]} */ cells) => '| ' + cells.join(' | ') + ' |'
      const delim = cols.map(() => (maybe(R, 'align', 4) ? R.r.pick([':---', '---:', ':---:']) : '---'))
      // A `|` in a cell is escaped, also inside a code span; generated text holds none, so every `|` is in a token.
      const cell = (/** @type {string} */ c) => (c.includes('|') ? (R.used.add('pipe-cell'), c.replaceAll('|', '\\|')) : c)
      const rows = v.map((/** @type {any} */ row) => line(cols.map((c) => (row[c] === undefined ? '' : cell(span(R, s.columns[c], row[c], '', false))))))
      out = [[line(cols), line(delim), ...rows].join('\n')]
      break
    }
    case 'code': {
      const tilde = maybe(R, 'fence~', 3)
      const ch = tilde ? '~' : '`'
      let n = 3
      for (const m of v.code.matchAll(tilde ? /~+/g : /`+/g)) n = Math.max(n, m[0].length + 1)
      const fence = ch.repeat(n)
      out = [fence + (v.lang ?? '') + '\n' + (v.code === '' ? '' : v.code + '\n') + fence]
      break
    }
    default: // repeat
      out = v.map((/** @type {any} */ e) => entryR(R, s.section, e).join('\n\n'))
  }
  // Between or after entries a comment would join an entry's body (part of a prose body's value): only before them.
  if (out.length && maybe(R, 'comment', 4)) {
    out.splice(s.kind === 'repeat' ? 0 : R.r.int(out.length + 1), 0, '<!-- a comment -->')
  }
  return out
}

/**
 * @param {Render} R
 * @param {any} sec
 * @param {Record<string, any>} v
 */
function entryR(R, sec, v) {
  R.used.add('kind:section').add('kind:heading')
  const out = [headingR(R, sec.heading.depth, span(R, sec.heading.inline, v, '', false))]
  if (sec.fields) {
    const f = Object.fromEntries(Object.keys(sec.fields.fields).filter((k) => v[k] !== undefined).map((k) => [k, v[k]]))
    if (Object.keys(f).length) {
      if (maybe(R, 'comment', 6)) out.push('<!-- a comment -->')
      out.push(fieldsR(R, sec.fields, f, ''))
    }
  }
  if (sec.body && v.body !== undefined) out.push(...regionR(R, sec.body, v.body))
  return out
}

/**
 * A document for a value. `plain`: no variants (the canonical layout, "\n" line endings).
 * @param {any} schema
 * @param {Record<string, any>} v
 * @param {Rng} r
 * @param {boolean} [plain]
 */
export function render(schema, v, r, plain = false) {
  /** @type {Render} */
  const R = { r, used: new Set(['kind:doc']), plain }
  /** @type {string[]} */
  const out = []
  if (maybe(R, 'comment', 6)) out.push('<!-- a comment -->')
  out.push(headingR(R, 1, span(R, schema.title, v.title, '', false)))
  if ((!schema.intro || schema.intro.kind === 'text') && maybe(R, 'comment', 6)) out.push('<!-- a comment -->')
  if (v.intro !== undefined) out.push(...regionR(R, schema.intro, v.intro))
  if (schema.sections) {
    R.used.add('kind:sections')
    for (const [name, sub] of schema.sections.entries) {
      if (v[name] === undefined) continue
      out.push(headingR(R, 2, name), ...regionR(R, sub, v[name]))
    }
  }
  if (v.body !== undefined) out.push(...regionR(R, schema.body, v.body))
  let text = out.join('\n\n')
  if (maybe(R, 'blanklines', 3)) text = text.replace(/\n\n(#)/g, '\n\n\n$1')
  text += '\n'
  if (maybe(R, 'crlf', 3)) text = text.replace(/\n/g, '\r\n')
  if (maybe(R, 'bom', 5)) text = '﻿' + text
  return { text, used: R.used }
}

/** Variants and combinators the corpus must reach (SPEC.md 9.3); the meta-test compares against this list. */
export const VARIANTS = [
  'bom', 'crlf', 'bullet*', 'bullet+', 'strong__', 'closing#', 'loose', 'comment', 'nonascii', 'lazy', 'wrap', 'reorder',
  'fence~', 'taskX', 'align', 'blanklines', 'none', 'pipe-cell',
]

// ---------------------------------------------------------------------------------------------------------------
// Paths

/**
 * @typedef {object} PathInfo
 * @property {string} path
 * @property {any} s        the schema at the path ({ kind: 'task' | 'row' | 'step' | 'item' } for array items)
 * @property {any} v        the value there (undefined when absent)
 * @property {'value' | 'absent' | 'new'} state
 * @property {any} parent   the schema of the value that holds it
 */

/** @param {string} p @param {string} k */
const join = (p, k) => (p === '' ? k : `${p}.${k}`)

/**
 * Every path of a document's value, plus absent optional parts and the next new item of each collection.
 * @param {any} schema
 * @param {any} value
 * @returns {PathInfo[]}
 */
export function allPaths(schema, value) {
  /** @type {PathInfo[]} */
  const out = []
  /** @param {string} path @param {any} s @param {any} v @param {any} parent @param {'value' | 'absent' | 'new'} [state] */
  const visit = (path, s, v, parent, state) => {
    out.push({ path, s, v, parent, state: state ?? (v === undefined ? 'absent' : 'value') })
    if (v === undefined || v === null) return
    /** @param {Record<string, any>} kids */
    const keyed = (kids) => {
      for (const [k, c] of Object.entries(kids)) visit(join(path, k), c, v[k], s)
    }
    switch (s.kind) {
      case 'doc': {
        /** @type {Record<string, any>} */
        const kids = { title: s.title }
        if (s.intro) kids.intro = s.intro
        if (s.sections) for (const [n, sub] of s.sections.entries) kids[n] = sub
        if (s.body) kids.body = s.body
        return keyed(kids)
      }
      case 'section':
        return keyed({ ...s.heading.inline.parts, ...(s.fields?.fields ?? {}), ...(s.body ? { body: s.body } : {}) })
      case 'fields':
        return keyed(s.fields)
      case 'inline':
        return keyed(s.parts)
      case 'task':
        return keyed({ done: { kind: 'done' }, ...s.of.item.parts, ...(s.of.fields?.fields ?? {}) })
      case 'row':
        return keyed(s.of.columns)
      case 'repeat':
      case 'checklist': {
        const parts = s.kind === 'repeat' ? s.section.heading.inline.parts : s.item.parts
        const child = s.kind === 'repeat' ? s.section : { kind: 'task', of: s }
        for (const e of v) visit(`${path}[${idOf(parts, e)}]`, child, e, s)
        return out.push({ path: `${path}[NEW]`, s: child, v: undefined, parent: s, state: 'new' })
      }
      case 'list':
      case 'steps':
      case 'table':
      case 'tokens':
      case 'paths':
      case 'refs': {
        const child = s.kind === 'list' ? s.item : s.kind === 'table' ? { kind: 'row', of: s } : { kind: s.kind === 'steps' ? 'step' : 'item', of: s }
        v.forEach((/** @type {any} */ x, /** @type {number} */ i) => visit(`${path}[${i}]`, child, x, s))
        return out.push({ path: `${path}[${v.length}]`, s: child, v: undefined, parent: s, state: 'new' })
      }
    }
  }
  visit('', schema, value, null)
  return out
}

/**
 * A copy of `value` with the node at `path` replaced by `x` (removed when undefined): the test's own reading of the
 * path rules of SPEC.md (section 6), to compute what set() must produce.
 * @param {any} schema
 * @param {any} value
 * @param {string} path
 * @param {any} x
 */
export function assignAt(schema, value, path, x) {
  /** @type {({ key: string } | { id: string })[]} */
  const segs = [...path.matchAll(/([^.[\]]+)|\[([^\]]*)\]/g)].map((m) => (m[1] !== undefined ? { key: m[1] } : { id: m[2] }))
  /** @param {any} s @param {any} v @param {number} k @returns {any} */
  const go = (s, v, k) => {
    if (k === segs.length) return x
    const seg = segs[k]
    if ('key' in seg) {
      const child = childOf(s, seg.key)
      const out = { ...(v ?? {}) }
      const nv = go(child, out[seg.key], k + 1)
      if (nv === undefined) delete out[seg.key]
      else out[seg.key] = nv
      return out
    }
    const arr = [...(v ?? [])]
    if (s.kind === 'repeat' || s.kind === 'checklist') {
      const parts = s.kind === 'repeat' ? s.section.heading.inline.parts : s.item.parts
      const child = s.kind === 'repeat' ? s.section : { kind: 'task', of: s }
      const i = arr.findIndex((e) => idOf(parts, e) === seg.id)
      const nv = go(child, i < 0 ? undefined : arr[i], k + 1)
      if (i < 0) arr.push(nv)
      else if (nv === undefined) arr.splice(i, 1)
      else arr[i] = nv
      return arr
    }
    const i = Number(seg.id)
    const child = s.kind === 'list' ? s.item : s.kind === 'table' ? { kind: 'row', of: s } : null
    const nv = go(child, arr[i], k + 1)
    if (nv === undefined) arr.splice(i, 1)
    else arr[i] = nv
    return arr
  }
  return go(schema, value, 0)
}

/** @param {any} s @param {string} key */
function childOf(s, key) {
  switch (s?.kind) {
    case 'doc':
      return key === 'title' ? s.title : key === 'intro' ? s.intro : key === 'body' ? s.body : s.sections?.entries.find((/** @type {any} */ e) => e[0] === key)?.[1]
    case 'section':
      return key === 'body' ? s.body : s.heading.inline.parts[key] ?? s.fields?.fields[key]
    case 'fields':
      return s.fields[key]
    case 'inline':
      return s.parts[key]
    case 'task':
      return s.of.item.parts[key] ?? s.of.fields?.fields[key]
    case 'row':
      return s.of.columns[key]
    default:
      return null
  }
}

/**
 * A new value for the node at a path: a fresh one for its schema. For an id (the first part of an entry or a task)
 * the value is one no other item uses, so the change keeps the document valid.
 * @param {PathInfo} p
 * @param {any} docValue
 * @param {Rng} r
 */
export function newValueAt(p, docValue, r) {
  const s = p.s
  switch (s.kind) {
    case 'doc':
      return genDoc(s, r)
    case 'done':
      return r.int(2) === 1
    case 'task':
      return withId(genTask(s.of, r), s.of.item.parts, p)
    case 'section':
      return withId(genEntry(s, r), s.heading.inline.parts, p)
    case 'row':
      return genRow(s.of, r)
    case 'step':
      return [r.pick(s.of.keywords), genText(r, true)]
    case 'item':
      return genToken(s.of, r)
    default:
      if (s.readRegion && !s.readSpan) return genRegion(s, r)
      if (p.parent?.kind === 'doc' && p.path === 'intro') return genRegion(s, r, { paragraphsOnly: p.parent.body !== undefined && p.parent.body.kind !== 'repeat' })
      if (p.parent?.kind === 'doc' && p.path === 'title') return genSpan(s, r, true)
      return genSpan(s, r, p.parent?.kind === 'section' || p.parent?.kind === 'row' || p.parent?.kind === 'inline')
  }
}

/**
 * An entry or task keeps the id its path names; a new one gets an id no other item has.
 * @param {Record<string, any>} v
 * @param {any} parts
 * @param {PathInfo} p
 */
function withId(v, parts, p) {
  const key = Object.keys(parts)[0]
  const id = /\[([^\]]*)\]$/.exec(p.path)?.[1]
  if (p.state === 'value' && id !== undefined) v[key] = typeof v[key] === 'object' ? { md: id, plain: id } : id
  return v
}
