// Seeded random numbers for the property tests (mulberry32): the same seed always gives the same documents.

/** @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  /** @param {number} n */
  const int = (n) => Math.floor(next() * n)
  /** @template T @param {T[]} xs */
  const pick = (xs) => xs[int(xs.length)]
  return { next, int, pick }
}
