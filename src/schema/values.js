// L3: combinators for inline content: a field value, a list item, a heading part, a table cell.
// token, tokens, oneOf, command, path, paths, ref, refs, text, inline.

import {
  ABSENT, FAIL, Ledger, afterSpace, endOf, inlineMd, join, plainOf, reportInlineComments, reportSpacing, reportSuspicious, spanOf,
  startOf,
} from '../read.js'
import { suggest } from '../diagnostics.js'
import { expectPattern, expectSchema, make, matchesWhole } from './core.js'

/**
 * @typedef {import('./core.js').Schema} Schema
 * @typedef {import('../read.js').Context} Context
 * @typedef {import('../read.js').Span} Span
 * @typedef {import('mdast').InlineCode} InlineCode
 */

/**
 * Checks one code span against a token schema: no U+FFFD, no suspicious character, not blank, the pattern, the set.
 * @param {Context} ctx
 * @param {any} schema
 * @param {InlineCode} code
 * @param {string} path
 * @returns {string | typeof FAIL}
 */
function checkCode(ctx, schema, code, path) {
  const s = startOf(code)
  const e = endOf(code)
  ctx.region(undefined, path, s, e).kind = 'token'
  if (ctx.corrupt(s, e)) return FAIL
  if (reportSuspicious(ctx, path, s, e) > 0) return FAIL
  const value = code.value.replace(/\r\n?/g, '\n') // line endings as "\n", as everywhere in a value (L7)
  if (value.trim() === '') {
    ctx.error('empty-token', path, s, e, 'the code span holds nothing', { expected: 'a value inside the backticks' })
    return FAIL
  }
  if (schema.pattern && !matchesWhole(schema.pattern, value)) {
    ctx.error('pattern-mismatch', path, s, e, `\`${value}\` does not match ${schema.pattern}`, {
      expected: String(schema.pattern),
      found: value,
    })
    return FAIL
  }
  if (schema.values && !schema.values.includes(value)) {
    const near = suggest(value, schema.values)
    ctx.error('invalid-choice', path, s, e, `\`${value}\` is not one of ${schema.values.map((/** @type {string} */ v) => `\`${v}\``).join(', ')}${near ? `. Did you mean \`${near}\`?` : ''}`, {
      expected: schema.values.join(' | '),
      found: value,
      ...(near && { fix: { replacement: '`' + near + '`' } }),
    })
    return FAIL
  }
  if (LINKS.has(schema.kind)) ctx.links.push({ schema, value, start: s, end: e, path })
  return value
}

/** Token kinds the project layer checks across files: every value read is recorded on the context. */
const LINKS = new Set(['path', 'paths', 'ref', 'refs'])

/**
 * A value that should be a code span and has none. The fix wraps a single word in backticks.
 * @param {Context} ctx
 * @param {Span} span
 * @param {string} path
 */
function missingToken(ctx, span, path) {
  const src = ctx.slice(span.start, span.end)
  const word = span.parts.length === 1 && span.parts[0].type === 'text' && /^[^\s`]+$/.test(src)
  ctx.error('missing-token', path, span.start, span.end, 'expected a value in backticks', {
    expected: '`value`',
    found: src,
    ...(word && { fix: { replacement: '`' + src + '`' } }),
  })
  return FAIL
}

/**
 * Exactly one code span and nothing around it (M-18, M-25).
 * @this {any}
 * @param {Context} ctx
 * @param {Span} span
 * @param {string} path
 */
function readToken(ctx, span, path) {
  const code = /** @type {InlineCode | undefined} */ (span.parts.find((p) => p.type === 'inlineCode'))
  if (!code) return missingToken(ctx, span, path)
  let extra = false
  if (startOf(code) > span.start) {
    ctx.error('token-extra', path, span.start, startOf(code), 'text before the code span is not part of the value')
    extra = true
  }
  if (endOf(code) < span.end) {
    ctx.error('token-extra', path, endOf(code), span.end, 'text after the code span is not part of the value')
    extra = true
  }
  return extra ? FAIL : checkCode(ctx, this, code, path)
}

const tokenProps = { tokenLike: true, readSpan: readToken }

/**
 * One inline code span. `pattern` is compared with the whole value. `example` is used by example() and card().
 * @param {{ pattern?: RegExp, example?: string }} [opts]
 */
export function token(opts = {}) {
  return make('token', { ...tokenProps, pattern: expectPattern(opts.pattern, 'token'), example: opts.example })
}

/**
 * A token from a fixed set. Its example is the first value.
 * @param {string[]} values
 */
export function oneOf(values) {
  if (!Array.isArray(values) || values.length === 0 || !values.every((v) => typeof v === 'string' && v !== '')) {
    throw new TypeError('oneOf: expected a non-empty array of strings')
  }
  return make('oneOf', { ...tokenProps, values: [...values] })
}

/**
 * A token holding a shell command.
 * @param {{ example?: string }} [opts]
 */
export function command(opts = {}) {
  return make('command', { ...tokenProps, example: opts.example })
}

/** @param {unknown} r @param {string} where @returns {'root' | 'file'} */
function expectRelativeTo(r, where) {
  if (r === undefined) return 'root'
  if (r !== 'root' && r !== 'file') throw new TypeError(`${where}: relativeTo must be "root" or "file"`)
  return r
}

/**
 * A token holding a file path. With `exists`, the project layer checks that it names a file or directory, relative to
 * the project root (`relativeTo: 'root'`, the default) or to the document's directory (`'file'`).
 * @param {{ exists?: boolean, relativeTo?: 'root' | 'file', example?: string }} [opts]
 */
export function path(opts = {}) {
  return make('path', { ...tokenProps, exists: opts.exists === true, relativeTo: expectRelativeTo(opts.relativeTo, 'path'), example: opts.example })
}

/**
 * The target of a ref() or refs(): a document kind of the project config, the schema path of a repeat or checklist
 * in that kind's schema whose entry ids count (`field`; when absent the schema must have exactly one), and which
 * documents of the kind count: all of them (`scope: 'project'`) or those in the referring document's directory.
 * @param {unknown} docKind
 * @param {{ field?: string, scope?: 'project' | 'directory' }} opts
 * @param {string} where
 */
function target(docKind, opts, where) {
  if (typeof docKind !== 'string' || docKind === '') throw new TypeError(`${where}: expected a document kind`)
  if (opts.field !== undefined && (typeof opts.field !== 'string' || opts.field === '')) throw new TypeError(`${where}: field must be a schema path`)
  const scope = opts.scope ?? 'project'
  if (scope !== 'project' && scope !== 'directory') throw new TypeError(`${where}: scope must be "project" or "directory"`)
  return { docKind, field: opts.field, scope }
}

/**
 * A token that must equal an id in another document (or the same one). Checked by the project layer.
 * @param {string} docKind
 * @param {{ field?: string, scope?: 'project' | 'directory', example?: string }} [opts]
 */
export function ref(docKind, opts = {}) {
  return make('ref', { ...tokenProps, ...target(docKind, opts, 'ref'), example: opts.example })
}

/**
 * Code spans separated by exactly `, ` or `,` and a line break (M-20).
 * @this {any}
 * @param {Context} ctx
 * @param {Span} span
 * @param {string} path
 */
function readTokens(ctx, span, path) {
  const parts = span.parts
  const codeAt = parts.flatMap((p, i) => (p.type === 'inlineCode' ? [i] : []))
  if (codeAt.length === 0) return missingToken(ctx, span, path)
  let ok = true
  const first = codeAt[0]
  if (first > 0) {
    ctx.error('token-extra', path, span.start, startOf(parts[first]), 'text before the first code span is not part of the value')
    ok = false
  }
  for (let k = 1; k < codeAt.length; k++) {
    const between = parts.slice(codeAt[k - 1] + 1, codeAt[k])
    const sep = between.length === 1 && between[0].type === 'text' ? between[0].value.replace(/\r\n?/g, '\n') : null
    if (sep !== ', ' && sep !== ',\n') {
      const s = endOf(parts[codeAt[k - 1]])
      const e = startOf(parts[codeAt[k]])
      ctx.error('token-separator', path, s, e, 'tokens are separated by ", "', {
        expected: ', ',
        found: ctx.slice(s, e),
        fix: { replacement: ', ' },
      })
      ok = false
    }
  }
  const last = codeAt[codeAt.length - 1]
  if (last < parts.length - 1) {
    const s = endOf(parts[last])
    const tail = parts.slice(last + 1)
    if (tail.length === 1 && tail[0].type === 'text' && /^,\s*$/.test(tail[0].value)) {
      ctx.error('token-separator', path, s, span.end, 'the list ends with a separator', { found: ',', fix: { replacement: '' } })
    } else {
      ctx.error('token-extra', path, s, span.end, 'text after the last code span is not part of the value')
    }
    ok = false
  }
  /** @type {string[]} */
  const values = []
  for (const i of codeAt) {
    const v = checkCode(ctx, this, /** @type {InlineCode} */ (parts[i]), path)
    if (v === FAIL) ok = false
    else values.push(v)
  }
  if (!ok) return FAIL
  const { min, max } = this
  if ((min !== undefined && values.length < min) || (max !== undefined && values.length > max)) {
    ctx.error('item-count', path, span.start, span.end, countMessage(values.length, min, max, 'token'), {
      expected: countRange(min, max),
      found: String(values.length),
    })
    return FAIL
  }
  return values
}

/**
 * @param {number} n
 * @param {number | undefined} min
 * @param {number | undefined} max
 * @param {string} noun
 */
export function countMessage(n, min, max, noun) {
  return `${n} ${n === 1 ? noun : noun.endsWith('y') ? noun.slice(0, -1) + 'ies' : noun + 's'}; expected ${countRange(min, max)}`
}

/** @param {number | undefined} min @param {number | undefined} max */
export function countRange(min, max) {
  if (min !== undefined && max !== undefined) return min === max ? `exactly ${min}` : `${min} to ${max}`
  return min !== undefined ? `at least ${min}` : `at most ${max}`
}

/** @param {unknown} n @param {string} where */
export function expectCount(n, where) {
  if (n !== undefined && !(Number.isInteger(n) && /** @type {number} */ (n) >= 0)) {
    throw new TypeError(`${where}: counts must be non-negative integers`)
  }
  return /** @type {number | undefined} */ (n)
}

/**
 * Code spans separated by `, `.
 * @param {{ min?: number, max?: number, pattern?: RegExp, example?: string[] }} [opts]
 */
export function tokens(opts = {}) {
  return make('tokens', {
    readSpan: readTokens,
    min: expectCount(opts.min, 'tokens'),
    max: expectCount(opts.max, 'tokens'),
    pattern: expectPattern(opts.pattern, 'tokens'),
    example: opts.example,
  })
}

/**
 * Several file paths, as path().
 * @param {{ exists?: boolean, relativeTo?: 'root' | 'file', min?: number, max?: number, example?: string[] }} [opts]
 */
export function paths(opts = {}) {
  return make('paths', {
    readSpan: readTokens,
    min: expectCount(opts.min, 'paths'),
    max: expectCount(opts.max, 'paths'),
    exists: opts.exists === true,
    relativeTo: expectRelativeTo(opts.relativeTo, 'paths'),
    example: opts.example,
  })
}

/**
 * Several references, as ref().
 * @param {string} docKind
 * @param {{ field?: string, scope?: 'project' | 'directory', min?: number, max?: number, example?: string[] }} [opts]
 */
export function refs(docKind, opts = {}) {
  return make('refs', {
    readSpan: readTokens,
    ...target(docKind, opts, 'refs'),
    min: expectCount(opts.min, 'refs'),
    max: expectCount(opts.max, 'refs'),
    example: opts.example,
  })
}

/**
 * Inline content as `{ md, plain }`; with `pattern`, plain is compared whole against it.
 * @this {any}
 * @param {Context} ctx
 * @param {Span} span
 * @param {string} path
 */
function readText(ctx, span, path) {
  ctx.region(undefined, path, span.start, span.end)
  const md = inlineMd(ctx, span.start, span.end)
  const plain = plainOf(span.parts)
  if (this.pattern && !matchesWhole(this.pattern, plain)) {
    ctx.error('pattern-mismatch', path, span.start, span.end, `"${plain}" does not match ${this.pattern}`, {
      expected: String(this.pattern),
      found: plain,
    })
    return FAIL
  }
  return { md, plain }
}

/**
 * Inline content (a title, a short value). As a region (a document's intro) it is exactly one paragraph. `example`
 * is Markdown.
 * @param {{ pattern?: RegExp, example?: string }} [opts]
 */
export function text(opts = {}) {
  return make('text', { readSpan: readText, readRegion: readTextRegion, pattern: expectPattern(opts.pattern, 'text'), example: opts.example })
}

/**
 * Exactly one paragraph read as text().
 * @this {any}
 * @param {Context} ctx
 * @param {import('../read.js').Block[]} nodes
 * @param {import('../read.js').Region} region
 */
function readTextRegion(ctx, nodes, region) {
  const before = ctx.errors.length
  const led = new Ledger(ctx, region)
  const rest = led.sift(nodes)
  const first = rest[0]
  if (!first) return ctx.errors.length === before ? ABSENT : FAIL
  led.close(rest.slice(1))
  if (first.type !== 'paragraph') {
    led.unexpected(first)
    return FAIL
  }
  const span = spanOf(first)
  if (reportInlineComments(ctx, span, region.path)) return FAIL
  return this.readSpan(ctx, span, region.path)
}

/**
 * A token followed by a text, as in `` **State:** `in-progress` AC-01 passes `` or a heading `` `AC-01` Title ``.
 * Every part but the last is token-like; the last may also be a text, which takes the rest.
 * @this {any}
 * @param {Context} ctx
 * @param {Span} span
 * @param {string} path
 * @param {{ onMissingToken?: (span: Span) => typeof FAIL, partPath?: (key: string) => string }} [opts]
 */
function readInline(ctx, span, path, opts = {}) {
  /** @type {Record<string, any>} */
  const value = {}
  let parts = span.parts
  let at = span.start
  const entries = /** @type {[string, any][]} */ (Object.entries(this.parts))
  const partPath = opts.partPath ?? ((/** @type {string} */ key) => join(path, key))
  for (let k = 0; k < entries.length; k++) {
    const [key, sub] = entries[k]
    const rest = { parts, start: at, end: span.end }
    if (parts.length === 0) {
      if (sub.isOptional) continue
      ctx.error('empty-value', partPath(key), at, span.end, `"${key}" is missing`, { expected: key })
      return FAIL
    }
    if (!sub.tokenLike) {
      const v = sub.readSpan(ctx, rest, partPath(key))
      if (v === FAIL) return FAIL
      value[key] = v
      break
    }
    const code = parts[0]
    if (code.type !== 'inlineCode') return opts.onMissingToken ? opts.onMissingToken(rest) : missingToken(ctx, rest, partPath(key))
    const v = checkCode(ctx, sub, code, partPath(key))
    if (v === FAIL) return FAIL
    value[key] = v
    const next = afterSpace(ctx, parts.slice(1), endOf(code), span.end)
    if (next.span.parts.length > 0 && k === entries.length - 1) {
      ctx.error('token-extra', partPath(key), endOf(code), span.end, 'text after the code span is not part of the value')
      return FAIL
    }
    if (next.gap) {
      reportSpacing(ctx, partPath(key), next.gap, 'a token')
      return FAIL
    }
    parts = next.span.parts
    at = next.span.start
  }
  return value
}

/**
 * @param {Record<string, unknown>} parts  token-like parts, then optionally a text
 * @param {string} where
 */
export function inlineParts(parts, where) {
  if (!parts || typeof parts !== 'object' || Object.keys(parts).length === 0) {
    throw new TypeError(`${where}: expected an object of parts`)
  }
  const entries = Object.entries(parts).map(([k, s]) => /** @type {[string, any]} */ ([k, expectSchema(s, `${where}.${k}`)]))
  entries.forEach(([k, s], i) => {
    if (!s.readSpan) throw new TypeError(`${where}.${k}: expected an inline combinator`)
    if (!s.tokenLike && i !== entries.length - 1) throw new TypeError(`${where}.${k}: only the last part may be a text`)
  })
  return Object.fromEntries(entries)
}

/**
 * A field value or list item made of a token, then a text.
 * @param {Record<string, any>} parts
 */
export function inline(parts) {
  return make('inline', { parts: inlineParts(parts, 'inline'), readSpan: readInline })
}
