// Public entry. Phase 1 exposes only the lower layers; read/check/format/… arrive in later phases.
export { decode, encode, pointAt, lineStartsOf, isSuspicious } from './source.js'
export { parse } from './parse.js'
