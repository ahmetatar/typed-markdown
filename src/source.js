// L0: bytes → text. Strips a BOM, finds the dominant line ending, maps offsets to lines and columns, and lists
// characters that look like something else (NBSP, zero-width, bidi controls). It never throws and never decides
// whether a character is an error: the reader does that per region (matrix M-01, M-02, M-03).

/**
 * @typedef {'\n' | '\r\n' | '\r'} LineEnding
 *
 * @typedef {{ line: number, column: number, offset: number }} Point
 *   `line` and `column` are 1-based; `column` and `offset` count UTF-16 code units, as the parser's positions do.
 *
 * @typedef {{ offset: number, codePoint: number }} SuspiciousChar
 *
 * @typedef {{ code: 'invalid-utf8', offset: number }} SourceIssue
 *   Raised for every U+FFFD in the text: either the bytes were not valid UTF-8, or the text already held a
 *   replacement character, which is just as likely a corruption.
 *
 * @typedef {object} Source
 * @property {string} text         Text without the BOM. Parser offsets are offsets into this string.
 * @property {boolean} bom         The input started with U+FEFF.
 * @property {LineEnding} eol      The dominant line ending ('\n' when there is none).
 * @property {number[]} lineStarts Offset at which each line starts; lineStarts[0] is 0.
 * @property {SuspiciousChar[]} suspicious
 * @property {SourceIssue[]} issues
 */

const BOM = 0xfeff
const REPLACEMENT = 0xfffd

/**
 * Characters that render like a space or like nothing. A label, token or heading that holds one looks right on
 * GitHub but does not match the schema (M-03).
 * @param {number} cp
 */
export function isSuspicious(cp) {
  return (
    cp === 0x00a0 || // no-break space
    cp === 0x00ad || // soft hyphen
    cp === 0x180e || // Mongolian vowel separator
    (cp >= 0x2000 && cp <= 0x200f) || // typographic spaces, zero-width, LRM/RLM
    (cp >= 0x2028 && cp <= 0x202f) || // line/paragraph separators, bidi embeddings, narrow NBSP
    (cp >= 0x205f && cp <= 0x206f) || // medium math space, word joiner, invisible operators, bidi isolates
    cp === 0x3000 || // ideographic space
    cp === BOM || // only reaches here when it is not the first character
    (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) || // C0 controls other than tab and line endings
    (cp >= 0x7f && cp <= 0x9f) // DEL and C1 controls
  )
}

/**
 * @param {string | Uint8Array} input
 * @returns {Source}
 */
export function decode(input) {
  let text = typeof input === 'string' ? input : new TextDecoder('utf-8', { ignoreBOM: true }).decode(input)
  const bom = text.charCodeAt(0) === BOM
  if (bom) text = text.slice(1)

  /** @type {SuspiciousChar[]} */
  const suspicious = []
  /** @type {SourceIssue[]} */
  const issues = []
  let lf = 0
  let crlf = 0
  let cr = 0

  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 0x0a) {
      lf++
    } else if (c === 0x0d) {
      if (text.charCodeAt(i + 1) === 0x0a) {
        crlf++
        i++
      } else {
        cr++
      }
    } else if (c === REPLACEMENT) {
      issues.push({ code: 'invalid-utf8', offset: i })
    } else if (isSuspicious(c)) {
      suspicious.push({ offset: i, codePoint: c })
    }
  }

  /** @type {LineEnding} */
  let eol = '\n'
  if (crlf > lf && crlf >= cr) eol = '\r\n'
  else if (cr > lf && cr > crlf) eol = '\r'

  return { text, bom, eol, lineStarts: lineStartsOf(text), suspicious, issues }
}

/**
 * Offset at which each line starts. A line ends at LF, CRLF or a lone CR, as in CommonMark.
 * @param {string} text
 * @returns {number[]}
 */
export function lineStartsOf(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 0x0d && text.charCodeAt(i + 1) === 0x0a) i++
    if (c === 0x0a || c === 0x0d) starts.push(i + 1)
  }
  return starts
}

/**
 * The line and column of an offset. Offsets past the end clamp to the end; an offset inside a CRLF pair belongs to
 * the line the pair ends.
 * @param {Pick<Source, 'text' | 'lineStarts'>} source
 * @param {number} offset
 * @returns {Point}
 */
export function pointAt(source, offset) {
  const o = Math.max(0, Math.min(offset, source.text.length))
  const starts = source.lineStarts
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= o) lo = mid
    else hi = mid - 1
  }
  return { line: lo + 1, column: o - starts[lo] + 1, offset: o }
}

/**
 * The text as it is stored on disk: BOM restored. Edits keep the BOM (M-01).
 * @param {Source} source
 * @param {string} [text] replacement text, defaults to source.text
 */
export function encode(source, text = source.text) {
  return source.bom ? '\uFEFF' + text : text
}
