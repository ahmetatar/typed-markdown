// L3: what every combinator shares. A combinator returns a plain object: `kind`, its options, the modifiers and the
// readers for the kind of content it matches. `.optional()` and `.none()` return a modified copy; a schema is never
// changed in place.

/**
 * @typedef {import('../read.js').Context} Context
 * @typedef {import('../read.js').Span} Span
 * @typedef {import('../read.js').Region} Region
 * @typedef {import('../read.js').Block} Block
 *
 * @typedef {object} Schema
 * @property {string} kind
 * @property {boolean} isOptional  may be absent
 * @property {boolean} allowsNone  `—` is read as null (M-17)
 * @property {boolean} [tokenLike] reads one inline code span
 * @property {(ctx: Context, span: Span, path: string) => any} [readSpan]  inline content → value or FAIL
 * @property {(ctx: Context, nodes: Block[], region: Region) => any} [readRegion]  blocks → value, FAIL or ABSENT
 * @property {() => Schema} optional
 * @property {() => Schema} none
 */

/**
 * @template {object} T
 * @param {string} kind
 * @param {T} props
 * @returns {Schema & T}
 */
export function make(kind, props) {
  const node = /** @type {Schema & T} */ ({ kind, isOptional: false, allowsNone: false, ...props })
  node.optional = () => make(kind, { ...props, ...flags(node), isOptional: true })
  node.none = () => make(kind, { ...props, ...flags(node), allowsNone: true })
  return node
}

/** @param {Schema} s */
const flags = (s) => ({ isOptional: s.isOptional, allowsNone: s.allowsNone })

/**
 * @param {unknown} s
 * @param {string} where
 * @returns {Schema}
 */
export function expectSchema(s, where) {
  if (!s || typeof s !== 'object' || typeof (/** @type {any} */ (s).kind) !== 'string') {
    throw new TypeError(`${where}: expected a schema built with a combinator`)
  }
  return /** @type {Schema} */ (s)
}

/** @param {unknown} p @param {string} where @returns {RegExp | undefined} */
export function expectPattern(p, where) {
  if (p === undefined) return undefined
  if (!(p instanceof RegExp)) throw new TypeError(`${where}: pattern must be a RegExp`)
  return p
}

/**
 * True when `value` as a whole matches `pattern` (G3: a value is compared whole, never searched).
 * @param {RegExp} pattern
 * @param {string} value
 */
export function matchesWhole(pattern, value) {
  const re = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''))
  const m = re.exec(value)
  return m !== null && m.index === 0 && m[0].length === value.length
}
