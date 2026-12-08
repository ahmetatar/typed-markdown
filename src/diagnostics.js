// L4: error objects, near-miss suggestions and ordering. Every code is documented in docs/errors.md.

/**
 * @typedef {import('./source.js').Point} Point
 * @typedef {{ start: Point, end: Point }} Range
 * @typedef {{ range: Range, replacement: string }} Fix
 *
 * @typedef {object} TmdError
 * @property {string} code      stable, see docs/errors.md
 * @property {string} [file]
 * @property {Range} range
 * @property {string} path      schema path of the innermost region the reader identified; the root is ""
 * @property {string} message
 * @property {string} [expected]
 * @property {string} [found]
 * @property {Fix} [fix]
 */

/**
 * Edit distance (insert, delete, substitute; each costs 1). Case counts: `owner` is one edit from `Owner`.
 * @param {string} a
 * @param {string} b
 */
export function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/** Largest edit distance at which a name is suggested (M-14). */
export const NEAR = 2

/**
 * The candidate closest to `name`, when it is at most NEAR edits away; ties go to the earlier candidate.
 * @param {string} name
 * @param {Iterable<string>} candidates
 * @returns {string | undefined}
 */
export function suggest(name, candidates) {
  let best
  let bestDistance = NEAR + 1
  for (const c of candidates) {
    const d = distance(name, c)
    if (d < bestDistance) {
      best = c
      bestDistance = d
    }
  }
  return best
}

/**
 * Errors in document order: by start offset, then end offset, then code and path, so the order never depends on the
 * order in which the reader found them (G4).
 * @param {TmdError[]} errors
 */
export function sortErrors(errors) {
  return errors.sort(
    (a, b) =>
      a.range.start.offset - b.range.start.offset ||
      a.range.end.offset - b.range.end.offset ||
      (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  )
}
