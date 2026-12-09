// L7: the project layer. A config names document kinds: which files (`match` globs, relative to the project root) are
// read against which doc() schema. checkProject reads every matched file and adds the checks that need more than one
// file: a ref() token must equal an entry id in a document of the kind it names, and a path() with `exists` must
// name a file or directory in the project. This is the only module that touches the file system; the core bundle
// (src/index.js) imports nothing.

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as combinators from './schema/index.js'
import { readWithRegions } from './read.js'
import { sortErrors, suggest } from './diagnostics.js'
import { childKeys, idOf, parsePath, resolve, step } from './edit.js'
import { tokenMd } from './print.js'

/**
 * @typedef {import('./diagnostics.js').TmdError} TmdError
 * @typedef {import('./read.js').Link} Link
 *
 * @typedef {object} Kind
 * @property {string} name
 * @property {string[]} match   globs relative to the root
 * @property {RegExp[]} res
 * @property {any} schema       a doc() schema
 *
 * @typedef {object} Doc  one matched file
 * @property {string} file      relative to the root, with "/"
 * @property {string[]} kinds   the kinds whose globs match it
 * @property {any} [value]
 * @property {TmdError[]} errors
 * @property {boolean} clean    read with zero errors: its ids are known
 * @property {Link[]} links
 * @property {import('./read.js').Context} [ctx]
 */

export const CONFIG_NAME = 'typed-markdown.config.js'
/** The config file names findConfig looks for. The .mjs form is ESM whatever the package's "type" is. */
export const CONFIG_NAMES = [CONFIG_NAME, 'typed-markdown.config.mjs']

/** A config that cannot be loaded or is not valid. The CLI exits with 2. */
export class ConfigError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message)
    this.name = 'ConfigError'
  }
}

/** A config checked and compiled by normalizeConfig. */
export class Project {
  /** @param {Kind[]} kinds */
  constructor(kinds) {
    this.kinds = kinds
  }

  /** @param {string} name */
  kind(name) {
    return this.kinds.find((k) => k.name === name)
  }

  /** The names of the kinds whose globs match a file. @param {string} file  relative to the root, with "/" */
  kindsOf(file) {
    return this.kinds.filter((k) => k.res.some((re) => re.test(file))).map((k) => k.name)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// config

/**
 * The config file in `dir` or the nearest directory above it. A directory with both names is a ConfigError.
 * @param {string} dir  absolute
 * @returns {string | undefined}
 */
export function findConfig(dir) {
  let d = dir
  for (;;) {
    const found = CONFIG_NAMES.filter((n) => existsSync(join(d, n)))
    if (found.length > 1) throw new ConfigError(`${d} has both ${found.join(' and ')}; keep one`)
    if (found.length === 1) return join(d, found[0])
    if (dirname(d) === d) return undefined
    d = dirname(d)
  }
}

/**
 * Imports a config file. Its directory is the project root.
 * @param {string} file  absolute
 * @returns {Promise<{ project: Project, root: string }>}
 */
export async function loadConfig(file) {
  if (!existsSync(file)) throw new ConfigError(`no config file at ${file}`)
  /** @type {any} */
  let mod
  try {
    mod = await import(pathToFileURL(file).href)
  } catch (e) {
    throw new ConfigError(`${file}: ${/** @type {Error} */ (e).message}`)
  }
  if (!('default' in mod)) throw new ConfigError(`${file}: the config has no default export`)
  return { project: normalizeConfig(mod.default), root: dirname(file) }
}

/**
 * Checks a config and compiles its globs. The config is `{ kinds: { name: { match, schema } } }`, or a function that
 * takes the combinators and returns one (so a config works with a bundled CLI and no node_modules).
 * @param {unknown} config
 * @returns {Project}
 */
export function normalizeConfig(config) {
  if (config instanceof Project) return config
  let raw = /** @type {any} */ (config)
  if (typeof raw === 'function') {
    try {
      raw = raw(combinators)
    } catch (e) {
      throw new ConfigError(`the config function threw: ${/** @type {Error} */ (e).message}`)
    }
  }
  if (!raw || typeof raw !== 'object' || !raw.kinds || typeof raw.kinds !== 'object' || Array.isArray(raw.kinds)) {
    throw new ConfigError('the config must be { kinds: { <name>: { match, schema } } }')
  }
  /** @type {Kind[]} */
  const kinds = []
  for (const [name, k] of Object.entries(raw.kinds)) {
    if (name === '') throw new ConfigError('a kind needs a name')
    if (!k || typeof k !== 'object') throw new ConfigError(`kind "${name}": expected { match, schema }`)
    const match = typeof k.match === 'string' ? [k.match] : k.match
    if (!Array.isArray(match) || match.length === 0 || !match.every((m) => typeof m === 'string' && m !== '')) {
      throw new ConfigError(`kind "${name}": match must be a glob or a non-empty array of globs`)
    }
    if (!k.schema || k.schema.kind !== 'doc') throw new ConfigError(`kind "${name}": schema must be a doc()`)
    kinds.push({ name, match, res: match.map((m) => globToRegExp(m, name)), schema: k.schema })
  }
  const project = new Project(kinds)
  for (const k of kinds) {
    for (const s of schemaNodes(k.schema)) {
      if (s.kind !== 'ref' && s.kind !== 'refs') continue
      const t = project.kind(s.docKind)
      if (!t) throw new ConfigError(`kind "${k.name}": a ${s.kind}() names the unknown kind "${s.docKind}"`)
      collection(t, s.field)
    }
  }
  return project
}

/**
 * Every combinator node in a schema, each once.
 * @param {any} schema
 * @returns {any[]}
 */
function schemaNodes(schema) {
  const seen = new Set()
  /** @type {any[]} */
  const out = []
  /** @param {any} x */
  const walk = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return
    seen.add(x)
    if (typeof x.kind === 'string') out.push(x)
    for (const v of Object.values(x)) walk(v)
  }
  walk(schema)
  return out
}

/**
 * The repeat or checklist of a kind whose entry ids a ref() counts, as parsed path segments. Without `field`, the
 * kind's schema must hold exactly one at the top: a `##` section or the document's body.
 * @param {Kind} kind
 * @param {string | undefined} field
 * @returns {{ segs: import('./edit.js').Segment[], coll: any }}
 */
function collection(kind, field) {
  const isColl = (/** @type {any} */ s) => s?.kind === 'repeat' || s?.kind === 'checklist'
  if (field !== undefined) {
    let s = kind.schema
    let segs
    try {
      segs = parsePath(field)
      for (const seg of segs) s = step(s, seg, field).s
    } catch {
      segs = undefined
    }
    if (!segs || !isColl(s)) throw new ConfigError(`kind "${kind.name}" has no repeat or checklist at "${field}"`)
    return { segs, coll: s }
  }
  const found = Object.entries(/** @type {Record<string, any>} */ (childKeys(kind.schema)))
    .filter(([, c]) => isColl(c))
    .map(([k]) => k)
  if (found.length !== 1) {
    throw new ConfigError(`kind "${kind.name}" has ${found.length === 0 ? 'no repeat or checklist' : `several (${found.join(', ')})`}: give the ref a field`)
  }
  return collection(kind, found[0])
}

// ---------------------------------------------------------------------------------------------------------------
// files

/**
 * A glob as an anchored regular expression over a path relative to the root, with "/". `*` matches within one
 * segment, `**` any number of whole segments (none included), `?` one character other than "/". Every other
 * character is literal.
 * @param {string} glob
 * @param {string} [kind]  for messages
 */
export function globToRegExp(glob, kind = '') {
  if (glob.startsWith('/') || glob.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new ConfigError(`kind "${kind}": the glob "${glob}" must be a relative path without empty, "." or ".." segments`)
  }
  const segs = glob.split('/')
  let re = ''
  segs.forEach((seg, i) => {
    const last = i === segs.length - 1
    if (seg === '**') {
      re += last ? '.*' : '(?:[^/]+/)*'
      return
    }
    if (seg.includes('**')) throw new ConfigError(`kind "${kind}": "**" must be a whole segment in "${glob}"`)
    for (const c of seg) re += c === '*' ? '[^/]*' : c === '?' ? '[^/]' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (!last) re += '/'
  })
  return new RegExp(`^${re}$`)
}

/**
 * Every file under the root, relative to it with "/", sorted. Directories named node_modules and every name that
 * starts with "." are skipped; symbolic links are not followed.
 * @param {string} root
 * @returns {string[]}
 */
export function listFiles(root) {
  /** @type {string[]} */
  const out = []
  /** @param {string} rel */
  const walk = (rel) => {
    for (const d of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (d.name.startsWith('.') || d.name === 'node_modules') continue
      const p = rel ? `${rel}/${d.name}` : d.name
      if (d.isDirectory()) walk(p)
      else if (d.isFile()) out.push(p)
    }
  }
  walk('')
  return out.sort((a, b) => (a < b ? -1 : 1)) // paths are unique: never equal
}

/**
 * The files of the project that one or more kinds match.
 * @param {unknown} config
 * @param {string} root
 * @returns {{ file: string, kinds: string[] }[]}
 */
export function projectFiles(config, root) {
  const project = normalizeConfig(config)
  return listFiles(root)
    .map((file) => ({ file, kinds: project.kindsOf(file) }))
    .filter((f) => f.kinds.length > 0)
}

/**
 * True when `rel` names a file or directory under the root, with the exact case of every name (so the answer does
 * not depend on the file system's case sensitivity).
 * @param {string} root
 * @param {string} rel  normalised, relative, with "/"
 */
function existsExact(root, rel) {
  if (rel === '.') return true
  let dir = root
  for (const seg of rel.split('/')) {
    let names
    try {
      names = readdirSync(dir)
    } catch {
      return false // a file where a directory was expected
    }
    if (!names.includes(seg)) return false
    dir = join(dir, seg)
  }
  return true
}

// ---------------------------------------------------------------------------------------------------------------
// check

const START = { line: 1, column: 1, offset: 0 }

/**
 * Reads every matched file and checks references and paths across them. Returns the errors of `opts.files` (all
 * matched files by default), sorted by file, then by position; every error has a `file`. Throws a ConfigError for an
 * invalid config.
 * @param {unknown} config  a config object, a config function or a Project
 * @param {string} root     absolute
 * @param {{ files?: string[] }} [opts]  relative to the root, with "/"
 * @returns {TmdError[]}
 */
export function checkProject(config, root, opts = {}) {
  const project = normalizeConfig(config)
  const docs = readProject(project, root)
  for (const d of docs) checkLinks(project, root, docs, d)
  const only = opts.files && new Set(opts.files)
  return docs.filter((d) => !only || only.has(d.file)).flatMap((d) => sortErrors(d.errors))
}

/**
 * @param {Project} project
 * @param {string} root
 * @returns {Doc[]}
 */
function readProject(project, root) {
  return projectFiles(project, root).map(({ file, kinds }) => {
    if (kinds.length > 1) {
      /** @type {TmdError} */
      const err = {
        code: 'ambiguous-match',
        file,
        range: { start: START, end: START },
        path: '',
        message: `the file is matched by ${kinds.length} kinds: ${kinds.map((k) => `"${k}"`).join(', ')}; each file needs exactly one`,
        found: kinds.join(', '),
      }
      return { file, kinds, errors: [err], clean: false, links: [] }
    }
    const kind = /** @type {Kind} */ (project.kind(kinds[0]))
    const { result, ctx } = readWithRegions(readFileSync(join(root, file)), kind.schema, { file })
    return { file, kinds, value: result.value, errors: result.errors, clean: result.errors.length === 0, links: ctx.links, ctx }
  })
}

/**
 * @param {Project} project
 * @param {string} root
 * @param {Doc[]} docs
 * @param {Doc} d
 */
function checkLinks(project, root, docs, d) {
  const ctx = d.ctx
  if (!ctx) return
  /**
   * @param {string} code @param {Link} l @param {string} message
   * @param {{ found?: string, fix?: string }} [extra]
   */
  const report = (code, l, message, extra = {}) => {
    /** @type {TmdError} */
    const err = { code, file: d.file, range: { start: ctx.point(l.start), end: ctx.point(l.end) }, path: l.path, message }
    if (extra.found !== undefined) err.found = extra.found
    if (extra.fix !== undefined) err.fix = { range: err.range, replacement: extra.fix }
    d.errors.push(err)
  }
  const dir = posix.dirname(d.file)
  for (const l of d.links) {
    const s = l.schema
    if (s.kind === 'path' || s.kind === 'paths') {
      if (!s.exists) continue
      const base = s.relativeTo === 'file' ? dir : '.'
      const rel = posix.normalize(posix.join(base, l.value))
      if (l.value.startsWith('/') || /^[A-Za-z]:/.test(l.value) || rel === '..' || rel.startsWith('../')) {
        report('missing-path', l, `"${l.value}" is outside the project`, { found: l.value })
      } else if (!existsExact(root, rel)) {
        const where = s.relativeTo === 'file' ? `in ${dir}/` : 'in the project'
        report('missing-path', l, `"${l.value}" does not exist ${where}`, { found: l.value })
      }
      continue
    }
    const kind = /** @type {Kind} */ (project.kind(s.docKind))
    const targets = docs.filter((t) => t.kinds.includes(kind.name) && (s.scope === 'project' || posix.dirname(t.file) === dir))
    if (targets.some((t) => !t.clean)) {
      continue // a target that did not read cleanly: its ids are not known, so nothing is reported
    }
    const ids = new Set(targets.flatMap((t) => idsOf(kind, s.field, t.value)))
    if (ids.has(l.value)) continue
    const scope = s.scope === 'directory' ? ` in ${dir}/` : ''
    if (targets.length === 0) {
      report('dangling-ref', l, `no "${kind.name}" document${scope} to hold "${l.value}"`, { found: l.value })
      continue
    }
    const near = suggest(l.value, ids)
    report('dangling-ref', l, `no "${kind.name}" entry${scope} has the id "${l.value}"${near ? `. Did you mean "${near}"?` : ''}`, {
      found: l.value,
      ...(near !== undefined && { fix: tokenMd(near) }),
    })
  }
}

/**
 * The entry ids of a document's collection.
 * @param {Kind} kind
 * @param {string | undefined} field
 * @param {any} value
 * @returns {string[]}
 */
function idsOf(kind, field, value) {
  const { segs, coll } = collection(kind, field)
  const parts = coll.kind === 'repeat' ? coll.section.heading.inline.parts : coll.item.parts
  const entries = resolve(kind.schema, value, segs, field ?? '') ?? []
  return entries.map((/** @type {any} */ e) => idOf(parts, e))
}
