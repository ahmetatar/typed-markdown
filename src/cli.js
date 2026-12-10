// The tmd command line. run() takes the arguments and an io object and returns the exit code: 0 clean, 1 document
// errors, 2 a usage or config error (`tmd hook` follows the Claude Code hook contract instead, see cmdHook).
// src/bin.js calls it for the real process; tests call it directly.

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve as resolvePath, sep } from 'node:path'
import { CONFIG_NAMES, ConfigError, checkProject, findConfig, loadConfig, projectFiles } from './project.js'
import { read } from './read.js'
import { format, get, set } from './edit.js'
import { DocumentError, example, template } from './print.js'
import { card } from './card.js'
import { styledUsage } from './style.js'

/**
 * @typedef {import('./diagnostics.js').TmdError} TmdError
 * @typedef {import('./style.js').Depth} Depth
 * @typedef {{ cwd: string, out: (s: string) => void, err: (s: string) => void, input: () => Promise<string>, color?: { out: Depth, err: Depth, columns?: number } }} Io
 *   input: standard input; color: how much colour each stream takes (none when absent) and the terminal's width,
 *   used by the help only
 */

/** The file tmd init writes: .mjs, so Node reads it as ESM in a CommonJS package too. */
const INIT_NAME = 'typed-markdown.config.mjs'
const CONFIG_NAMES_TEXT = CONFIG_NAMES.join(' or ')

/** The commands, options and exit codes, from which both the plain USAGE and the styled help are made. */
const HELP = {
  commands: [
    { name: 'check', args: '[paths...] [--json]', about: 'check matched files (all by default), across documents' },
    { name: 'fmt', args: '[--check] [paths...]', about: 'rewrite matched files in canonical form; --check only lists them' },
    { name: 'card', args: '<kind|file>', about: 'the format card for an LLM' },
    { name: 'template', args: '<kind|file>', about: 'an empty document' },
    { name: 'example', args: '<kind|file>', about: 'an example document' },
    { name: 'get', args: '<file> <path>', about: 'print the value at a path as JSON' },
    { name: 'set', args: '<file> <path> <json>', about: 'replace the value at a path' },
    { name: 'init', args: '', about: `write ${INIT_NAME} in the current directory` },
    { name: 'hook', args: '', about: 'Claude Code PostToolUse hook: checks the edited file named on stdin' },
  ],
  /** @type {[string, string][]} */
  options: [['--config <file>', `use this config instead of the nearest ${CONFIG_NAMES_TEXT}`]],
  /** @type {[string, string][]} */
  exits: [['0', 'clean'], ['1', 'document errors'], ['2', 'usage or config error']],
}

export const USAGE = `Usage: tmd <command> [options]

${HELP.commands.map((c) => `  ${`${c.name} ${c.args}`.trimEnd().padEnd(28)}${c.about}`).join('\n')}

Options: ${HELP.options.map(([o, about]) => `${o.padEnd(18)}${about}`).join('\n         ')}
Exit codes: ${HELP.exits.map(([code, about]) => `${code} ${about}`).join(', ')}.
`

/** This package's version, or '' when the package.json next to the CLI is not this package's (a vendored copy). */
function ownVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    return pkg.name === 'typed-markdown' && typeof pkg.version === 'string' ? pkg.version : ''
  } catch {
    return ''
  }
}

/**
 * The help for a stream: USAGE as it is, or with the banner and colours when the stream takes colour.
 * @param {Depth} depth @param {number} [columns]
 */
const help = (depth, columns) => (depth === 0 ? USAGE : styledUsage(depth, HELP, ownVersion(), columns))

/** A usage error: the message goes to stderr and the exit code is 2. */
class UsageError extends Error {}

/**
 * @param {string[]} argv  the arguments after the program name
 * @param {Io} io
 * @returns {Promise<number>}
 */
export async function run(argv, io) {
  try {
    return await dispatch(parseArgs(argv), io)
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      io.err(`tmd: ${e.message}\n`)
      return 2
    }
    io.err(`tmd: internal error: ${/** @type {Error} */ (e)?.stack ?? e}\n`) // a bug; 1 would read as document errors
    return 2
  }
}

/**
 * @typedef {object} Args
 * @property {string | undefined} command
 * @property {string[]} rest
 * @property {boolean} json
 * @property {boolean} check
 * @property {boolean} help
 * @property {string | undefined} config
 */

/** @param {string[]} argv @returns {Args} */
function parseArgs(argv) {
  /** @type {Args} */
  const a = { command: undefined, rest: [], json: false, check: false, help: false, config: undefined }
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]
    if (x === '--json') a.json = true
    else if (x === '--check') a.check = true
    else if (x === '--help' || x === '-h') a.help = true
    else if (x === '--config') {
      if (i + 1 >= argv.length) throw new UsageError('--config needs a file')
      a.config = argv[++i]
    } else if (x.startsWith('-') && x !== '-') throw new UsageError(`unknown option ${x}`)
    else if (a.command === undefined) a.command = x
    else a.rest.push(x)
  }
  return a
}

/** @param {Args} a @param {Io} io @returns {Promise<number>} */
async function dispatch(a, io) {
  if (a.help) {
    io.out(help(io.color?.out ?? 0, io.color?.columns))
    return 0
  }
  if (a.command === undefined) {
    const depth = io.color?.err ?? 0
    // On a terminal the banner says what tmd is; the plain form keeps the usage error's "tmd: " prefix.
    if (depth > 0) {
      io.err(help(depth, io.color?.columns))
      return 2
    }
    throw new UsageError(`no command\n\n${USAGE}`)
  }
  const allowed = /** @type {Record<string, string[]>} */ ({ check: ['json'], fmt: ['check'] })[a.command] ?? []
  if (a.json && !allowed.includes('json')) throw new UsageError(`--json is an option of check only`)
  if (a.check && !allowed.includes('check')) throw new UsageError(`--check is an option of fmt only`)
  switch (a.command) {
    case 'init':
      arity(a, 0, 0)
      return init(io)
    case 'check':
      return cmdCheck(a, await open(a, io), io)
    case 'fmt':
      return cmdFmt(a, await open(a, io), io)
    case 'card':
    case 'template':
    case 'example':
      arity(a, 1, 1)
      return cmdSchema(a, await open(a, io), io)
    case 'get':
      arity(a, 2, 2)
      return cmdGet(a, await open(a, io), io)
    case 'set':
      arity(a, 3, 3)
      return cmdSet(a, await open(a, io), io)
    case 'hook':
      arity(a, 0, 0)
      if (a.config !== undefined) throw new UsageError('hook finds the config from the edited file; --config is not an option')
      return cmdHook(io)
    default:
      throw new UsageError(`unknown command "${a.command}"\n\n${USAGE}`)
  }
}

/** @param {Args} a @param {number} min @param {number} max */
function arity(a, min, max) {
  if (a.rest.length < min || a.rest.length > max) {
    const want = min === max ? `${min}` : `${min} to ${max}`
    throw new UsageError(`${a.command} takes ${want} argument${max === 1 ? '' : 's'}, got ${a.rest.length}\n\n${USAGE}`)
  }
}

/**
 * @typedef {object} Opened
 * @property {import('./project.js').Project} project
 * @property {string} root
 * @property {{ file: string, kinds: string[] }[]} files  matched files
 */

/** @param {Args} a @param {Io} io @returns {Promise<Opened>} */
async function open(a, io) {
  const file = a.config !== undefined ? resolvePath(io.cwd, a.config) : findConfig(io.cwd)
  if (file === undefined) throw new UsageError(`no ${CONFIG_NAMES_TEXT} in ${io.cwd} or above; run tmd init`)
  const { project, root } = await loadConfig(file)
  return { project, root, files: projectFiles(project, root) }
}

/**
 * A path argument relative to the project root, with "/".
 * @param {Opened} o
 * @param {Io} io
 * @param {string} arg
 */
function relPath(o, io, arg) {
  const abs = resolvePath(io.cwd, arg)
  const rel = relative(o.root, abs)
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new UsageError(`${arg} is outside the project (${o.root})`)
  if (!existsSync(abs)) throw new UsageError(`${arg} does not exist`)
  return { abs, rel: rel.split(sep).join('/') }
}

/**
 * The matched files the arguments name: every matched file by default, the matched files under a directory, or a
 * file, which some kind must match.
 * @param {Opened} o
 * @param {Io} io
 * @param {string[]} args
 */
function selectFiles(o, io, args) {
  if (args.length === 0) return o.files
  /** @type {Set<string>} */
  const picked = new Set()
  for (const arg of args) {
    const { abs, rel } = relPath(o, io, arg)
    if (statSync(abs).isDirectory()) {
      for (const f of o.files) if (rel === '' || f.file.startsWith(rel + '/')) picked.add(f.file)
    } else {
      if (!o.files.some((f) => f.file === rel)) throw new UsageError(`${arg}: no kind in the config matches this file`)
      picked.add(rel)
    }
  }
  return o.files.filter((f) => picked.has(f.file))
}

/**
 * The one matched file an argument names, with its schema; an ambiguous file prints its error.
 * @param {Opened} o
 * @param {Io} io
 * @param {string} arg
 */
function oneFile(o, io, arg) {
  const { abs, rel } = relPath(o, io, arg)
  const f = o.files.find((x) => x.file === rel)
  if (!f) throw new UsageError(`${arg}: no kind in the config matches this file`)
  if (f.kinds.length > 1) return { abs, rel, schema: undefined, errors: checkProject(o.project, o.root, { files: [rel] }) }
  return { abs, rel, schema: /** @type {any} */ (o.project.kind(f.kinds[0])).schema, kind: f.kinds[0], errors: [] }
}

// ---------------------------------------------------------------------------------------------------------------
// output

/** @param {TmdError} e */
export function errorLine(e) {
  return `${e.file}:${e.range.start.line}:${e.range.start.column} ${e.code} ${e.message}`
}

/**
 * @param {Io} io
 * @param {TmdError[]} errors
 */
function printErrors(io, errors) {
  for (const e of errors) io.out(errorLine(e) + '\n')
  const files = new Set(errors.map((e) => e.file)).size
  io.out(`${errors.length} error${errors.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}\n`)
}

/** @param {TmdError[]} errors @param {string} file */
const withFile = (errors, file) => errors.map((e) => ({ ...e, file }))

// ---------------------------------------------------------------------------------------------------------------
// commands

/** @param {Args} a @param {Opened} o @param {Io} io */
function cmdCheck(a, o, io) {
  const files = selectFiles(o, io, a.rest).map((f) => f.file)
  const errors = checkProject(o.project, o.root, { files })
  if (a.json) io.out(JSON.stringify({ errors }, null, 2) + '\n')
  else if (errors.length > 0) printErrors(io, errors)
  return errors.length > 0 ? 1 : 0
}

/** @param {Args} a @param {Opened} o @param {Io} io */
function cmdFmt(a, o, io) {
  /** @type {TmdError[]} */
  const errors = []
  /** @type {string[]} */
  const changed = []
  for (const f of selectFiles(o, io, a.rest)) {
    if (f.kinds.length > 1) {
      errors.push(...checkProject(o.project, o.root, { files: [f.file] }))
      continue
    }
    const schema = /** @type {any} */ (o.project.kind(f.kinds[0])).schema
    const abs = join(o.root, f.file)
    const bytes = readFileSync(abs)
    const r = read(bytes, schema, { file: f.file })
    if (r.errors.length > 0) {
      errors.push(...r.errors)
      continue
    }
    const out = Buffer.from(format(bytes, schema), 'utf8')
    if (out.equals(bytes)) continue
    changed.push(f.file)
    if (!a.check) writeFileSync(abs, out)
  }
  for (const f of changed) io.out(`${a.check ? 'not formatted' : 'formatted'}: ${f}\n`)
  if (errors.length > 0) printErrors(io, errors)
  return errors.length > 0 || (a.check && changed.length > 0) ? 1 : 0
}

/** @param {Args} a @param {Opened} o @param {Io} io */
function cmdSchema(a, o, io) {
  const arg = a.rest[0]
  let kind = o.project.kind(arg)
  if (!kind) {
    const f = oneFile(o, io, arg)
    if (!f.schema) {
      printErrors(io, f.errors)
      return 1
    }
    kind = /** @type {any} */ (o.project.kind(/** @type {string} */ (f.kind)))
  }
  const k = /** @type {import('./project.js').Kind} */ (kind)
  const text = a.command === 'card' ? card(k.schema, { name: k.name }) : a.command === 'template' ? template(k.schema) : example(k.schema)
  io.out(text)
  return 0
}

/**
 * Runs get or set on one file: document errors exit 1, a bad path exits 2.
 * @param {Args} a
 * @param {Opened} o
 * @param {Io} io
 * @param {(bytes: Buffer, schema: any, abs: string) => number} fn
 */
function onFile(a, o, io, fn) {
  const f = oneFile(o, io, a.rest[0])
  if (!f.schema) {
    printErrors(io, f.errors)
    return 1
  }
  try {
    return fn(readFileSync(f.abs), f.schema, f.abs)
  } catch (e) {
    if (e instanceof DocumentError) {
      io.err(`tmd: ${e.message}\n`)
      if (e.errors.length > 0) printErrors(io, withFile(e.errors, f.rel))
      return 1
    }
    if (e instanceof TypeError) throw new UsageError(e.message)
    throw e
  }
}

/** @param {Args} a @param {Opened} o @param {Io} io */
function cmdGet(a, o, io) {
  return onFile(a, o, io, (bytes, schema) => {
    const v = get(bytes, schema, a.rest[1])
    if (v !== undefined) io.out(JSON.stringify(v, null, 2) + '\n')
    return 0
  })
}

/** @param {Args} a @param {Opened} o @param {Io} io */
function cmdSet(a, o, io) {
  /** @type {unknown} */
  let value
  try {
    value = JSON.parse(a.rest[2])
  } catch (e) {
    throw new UsageError(`the value is not JSON: ${/** @type {Error} */ (e).message}`)
  }
  return onFile(a, o, io, (bytes, schema, abs) => {
    const { text } = set(bytes, schema, a.rest[1], value)
    writeFileSync(abs, text)
    return 0
  })
}

/**
 * A Claude Code PostToolUse hook. stdin holds the payload; tool_input.file_path (relative to the payload's cwd) is
 * the edited file. The config is found from the file's directory upwards. A file with no config above it, or that
 * no kind matches (a deleted file or a directory included), is not ours: exit 0, no output. Otherwise the file is checked like `tmd check <file>`
 * (references see every document; only this file's errors are reported). Errors, and a config error, go to stderr
 * with exit 2, which Claude Code shows to the model. Input that is not a payload exits 1, shown to the user only.
 * @param {Io} io
 */
async function cmdHook(io) {
  const text = await io.input()
  /** @type {string} */
  let file
  try {
    const p = JSON.parse(text)
    if (p === null || typeof p !== 'object' || Array.isArray(p)) throw new Error('not a JSON object')
    const f = p.tool_input?.file_path
    if (f === undefined) return 0
    if (typeof f !== 'string') throw new Error('tool_input.file_path is not a string')
    file = resolvePath(typeof p.cwd === 'string' ? p.cwd : io.cwd, f)
  } catch (e) {
    io.err(`tmd hook: the input is not a hook payload: ${/** @type {Error} */ (e).message}\n`)
    return 1
  }
  const config = findConfig(dirname(file))
  if (config === undefined) return 0
  const { project, root } = await loadConfig(config)
  const rel = relative(root, file).split(sep).join('/')
  if (!projectFiles(project, root).some((f) => f.file === rel)) return 0
  const errors = checkProject(project, root, { files: [rel] })
  if (errors.length === 0) return 0
  io.err(`typed-markdown: ${rel} does not read cleanly against its schema\n`)
  printErrors({ ...io, out: io.err }, errors)
  return 2
}

export const CONFIG_TEMPLATE = `// typed-markdown config: which files are read against which schema. The function gets the combinators.
/** @param {typeof import('typed-markdown')} c */
export default ({ doc, sections, fields, token, text, prose }) => ({
  kinds: {
    note: {
      match: 'docs/notes/*.md',
      schema: doc({
        title: text(),
        sections: sections({
          Summary: prose(),
          Details: fields({ Owner: token() }),
        }),
      }),
    },
  },
})
`

/** @param {Io} io */
function init(io) {
  const existing = CONFIG_NAMES.find((n) => existsSync(join(io.cwd, n)))
  if (existing !== undefined) throw new UsageError(`${existing} already exists`)
  writeFileSync(join(io.cwd, INIT_NAME), CONFIG_TEMPLATE)
  io.out(`wrote ${INIT_NAME}\n`)
  return 0
}
