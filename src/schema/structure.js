// L3: combinators for the shape of a document: doc, sections, heading, section, repeat. They split the document into
// regions at headings and hand each region to the combinator that reads its content.

import {
  ABSENT, FAIL, Ledger, commentKind, endOf, inlineMd, item, join, normalizeName, plainOf, reportSuspicious, spanOf,
  startOf,
} from '../read.js'
import { suggest } from '../diagnostics.js'
import { expectSchema, make, matchesWhole } from './core.js'
import { checkCount } from './blocks.js'
import { expectCount, inline } from './values.js'

/**
 * @typedef {import('../read.js').Context} Context
 * @typedef {import('../read.js').Region} Region
 * @typedef {import('../read.js').Block} Block
 * @typedef {import('mdast').Heading} Heading
 * @typedef {import('mdast').Root} Root
 */

/** An underlined heading (M-04). @param {Context} ctx @param {Heading} h */
const isSetext = (ctx, h) => !/^ {0,3}#/.test(ctx.slice(startOf(h), endOf(h)))

/** The heading's content as written, for fixes that rewrite the heading. @param {Context} ctx @param {Heading} h */
function headingMd(ctx, h) {
  const span = spanOf(h)
  return inlineMd(ctx, span.start, span.end)
}

/** @param {number} depth @param {string} content */
const atx = (depth, content) => '#'.repeat(depth) + ' ' + content

/**
 * Reports a setext heading or a heading at the wrong depth; both are fixed to an ATX heading at `depth`.
 * @param {Context} ctx
 * @param {Heading} h
 * @param {number} depth
 * @param {string} path
 * @param {string} [content]  replacement content, when it differs from what is written
 */
function checkDepth(ctx, h, depth, path, content = headingMd(ctx, h)) {
  if (isSetext(ctx, h)) {
    ctx.error('setext-heading', path, startOf(h), endOf(h), `write this heading as "${atx(depth, content)}"`, {
      expected: atx(depth, content),
      fix: { replacement: atx(depth, content) },
    })
  } else if (h.depth !== depth) {
    ctx.error('heading-depth', path, startOf(h), endOf(h), `this heading belongs at level ${depth}`, {
      expected: '#'.repeat(depth),
      found: '#'.repeat(h.depth),
      fix: { replacement: atx(depth, content) },
    })
  }
}

/** True for a comment of any kind: such a node is never a title, a section or content of its own. */
const isComment = (/** @type {Context} */ ctx, /** @type {import('mdast').Nodes} */ n) => commentKind(ctx, n) !== null

/** @param {readonly Block[]} nodes @param {number} fallback */
const endOfNodes = (nodes, fallback) => (nodes.length ? endOf(nodes[nodes.length - 1]) : fallback)

// ---------------------------------------------------------------------------------------------------------------
// heading

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Heading} h
 */
function claims(ctx, h) {
  const [, first] = /** @type {[string, any]} */ (Object.entries(this.inline.parts)[0])
  if (!first.pattern) return false
  if (first.tokenLike) {
    const c = h.children[0]
    return c?.type === 'inlineCode' && matchesWhole(first.pattern, c.value)
  }
  return matchesWhole(first.pattern, plainOf(h.children))
}

/**
 * Reads a heading's parts. Errors that come before the item is identified use the parent's path.
 * @this {any}
 * @param {Context} ctx
 * @param {Heading} h
 * @param {string} parentPath
 * @returns {{ value: Record<string, any>, id: string, idStart: number, idEnd: number } | typeof FAIL}
 */
function readHeading(ctx, h, parentPath) {
  const span = spanOf(h)
  const value = this.inline.readSpan(ctx, span, parentPath, {
    partPath: () => parentPath,
    onMissingToken: () => headingToken(ctx, h, this, parentPath),
  })
  if (value === FAIL) return FAIL
  const [key] = Object.keys(this.inline.parts)
  const first = value[key]
  const idNode = h.children[0]
  const isToken = typeof first === 'string'
  return {
    value,
    id: isToken ? first : first.plain,
    idStart: isToken ? startOf(idNode) : span.start,
    idEnd: isToken ? endOf(idNode) : span.end,
  }
}

/**
 * A heading whose id is plain text (M-08). The fix puts the first word in backticks when it matches the id's
 * pattern (text matching is allowed here: it only builds a suggestion, G3).
 * @param {Context} ctx
 * @param {Heading} h
 * @param {any} spec  the heading() schema
 * @param {string} path
 */
function headingToken(ctx, h, spec, path) {
  const [, idSchema] = /** @type {[string, any]} */ (Object.entries(spec.inline.parts)[0])
  const md = headingMd(ctx, h)
  const m = /^([^\s`*_[\]<>]+?)[:.,;]*\s+(?:[-–—:]\s+)?(\S[\s\S]*)$/.exec(md)
  const fixable = m && (!idSchema.pattern || matchesWhole(idSchema.pattern, m[1]))
  ctx.error('heading-token', path, startOf(h), endOf(h), 'the heading must start with its id in backticks', {
    expected: '`id` Title',
    found: md,
    ...(fixable && { fix: { replacement: atx(spec.depth, '`' + m[1] + '` ' + m[2]) } }),
  })
  return FAIL
}

/**
 * A heading at `depth` holding, in order, a token and a text (or a text alone), as in `### \`AC-01\` Title`.
 * @param {number} depth
 * @param {Record<string, any>} parts
 */
export function heading(depth, parts) {
  if (!Number.isInteger(depth) || depth < 2 || depth > 6) throw new TypeError('heading: depth must be 2 to 6')
  return make('heading', { depth, inline: inline(parts), claims, read: readHeading })
}

// ---------------------------------------------------------------------------------------------------------------
// section

/**
 * Reads one section: its heading (already identified), then an optional fields list, then the body.
 * @this {any}
 * @param {Context} ctx
 * @param {Heading} h
 * @param {{ value: Record<string, any>, id: string }} head
 * @param {Block[]} nodes  the content after the heading
 * @param {Region} parent
 */
function readSectionBody(ctx, h, head, nodes, parent) {
  const before = ctx.errors.length
  const path = item(parent.path, head.id)
  const end = endOfNodes(nodes, endOf(h))
  const region = ctx.region(parent, path, startOf(h), end)
  checkDepth(ctx, h, this.heading.depth, path)
  const { hasList, fieldNodes, bodyNodes } = splitEntry.call(this, ctx, nodes)
  /** @type {Record<string, any>} */
  const value = { ...head.value }
  if (this.fields && (hasList || !this.fields.isOptional)) {
    const v = this.fields.readRegion(ctx, fieldNodes, ctx.region(region, path, startOf(h), end))
    if (v !== FAIL) Object.assign(value, v)
  }
  if (this.body) {
    const bodyPath = join(path, 'body')
    const bodyRegion = ctx.region(region, bodyPath, bodyNodes.length ? startOf(bodyNodes[0]) : end, end)
    const v = this.body.readRegion(ctx, bodyNodes, bodyRegion)
    if (v === ABSENT) {
      if (!this.body.isOptional && !region.swallowed) {
        ctx.error('empty-value', bodyPath, end, end, 'this section has no body', { expected: describeBody(this.body) })
      }
    } else if (v !== FAIL) {
      value.body = v
    }
  } else {
    const led = new Ledger(ctx, region)
    led.close(led.sift(bodyNodes))
  }
  if (this.check && ctx.errors.length === before) {
    const problems = this.check(value)
    for (const msg of [problems].flat()) {
      if (typeof msg === 'string' && msg !== '') ctx.error('check-failed', path, startOf(h), endOf(h), msg)
    }
  }
  return value
}

/**
 * Splits a section's content: the comments before a fields list and the list (when the schema has fields and the
 * first block after them is a list), then the body. Shared by the reader and the writer.
 * @this {any}  a section() schema
 * @param {Context} ctx
 * @param {Block[]} nodes
 */
export function splitEntry(ctx, nodes) {
  let k = 0
  while (k < nodes.length && isComment(ctx, nodes[k])) k++
  const hasList = this.fields && nodes[k]?.type === 'list'
  return { hasList: Boolean(hasList), fieldNodes: hasList ? nodes.slice(0, k + 1) : [], bodyNodes: hasList ? nodes.slice(k + 1) : nodes }
}

/** @param {any} body */
function describeBody(body) {
  return body.kind === 'steps' ? `steps starting with ${body.keywords.map((/** @type {string} */ k) => `**${k}**`).join(', ')}` : body.kind
}

/**
 * A heading and the content up to the next heading of the same or lower depth: an optional fields list, then a body.
 * `check(value)` returns a message (or several) when the section's parts disagree with each other.
 * @param {{ heading: any, fields?: any, body?: any, check?: (value: any) => string | string[] | undefined | null, example?: unknown }} spec
 */
export function section(spec) {
  if (!spec || typeof spec !== 'object') throw new TypeError('section: expected { heading, fields?, body? }')
  const h = expectSchema(spec.heading, 'section.heading')
  if (h.kind !== 'heading') throw new TypeError('section: heading must be a heading() schema')
  const f = spec.fields === undefined ? undefined : expectSchema(spec.fields, 'section.fields')
  if (f && f.kind !== 'fields') throw new TypeError('section: fields must be a fields() schema')
  const b = spec.body === undefined ? undefined : expectSchema(spec.body, 'section.body')
  if (b && !b.readRegion) throw new TypeError('section: body must be a block combinator')
  if (spec.check !== undefined && typeof spec.check !== 'function') throw new TypeError('section: check must be a function')
  return make('section', { heading: h, fields: f, body: b, check: spec.check, example: spec.example, readBody: readSectionBody })
}

// ---------------------------------------------------------------------------------------------------------------
// repeat

/**
 * Consecutive sections of one kind, split at their headings. Ids are unique (M-31); order and gaps are free (M-32).
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Region} region
 */
function readRepeat(ctx, nodes, region) {
  const sec = this.section
  const { lead, groups } = groupEntries.call(this, ctx, nodes)
  const led = new Ledger(ctx, region)
  led.close(led.sift(lead))
  /** @type {any[]} */
  const out = []
  /** @type {Set<string>} */
  const ids = new Set()
  for (const g of groups) {
    const head = sec.heading.read(ctx, g.h, region.path)
    if (head === FAIL) continue
    if (ids.has(head.id)) {
      ctx.error('duplicate-id', item(region.path, head.id), head.idStart, head.idEnd, `the id "${head.id}" is used twice`)
      continue
    }
    ids.add(head.id)
    out.push(sec.readBody(ctx, g.h, head, g.nodes, region))
  }
  const n = groups.length
  const extra = this.max !== undefined && n > this.max ? groups[this.max].h : undefined
  checkCount(ctx, region, n, this, 'entry', extra ? [startOf(extra), endOf(extra)] : [region.end, region.end])
  return out
}

/**
 * Splits a repeat's region at its entry headings: what comes before the first entry, then one group per entry.
 * Shared by the reader and the writer.
 * @this {any}  a repeat() schema
 * @param {Context} ctx
 * @param {Block[]} nodes
 */
export function groupEntries(ctx, nodes) {
  const sec = this.section
  const depth = sec.heading.depth
  /** @param {Block} n */
  const isEntry = (n) => n.type === 'heading' && (n.depth === depth || sec.heading.claims(ctx, n))
  const first = nodes.findIndex(isEntry)
  const lead = first < 0 ? nodes : nodes.slice(0, first)
  /** @type {{ h: Heading, nodes: Block[] }[]} */
  const groups = []
  for (const n of first < 0 ? [] : nodes.slice(first)) {
    if (isEntry(n)) groups.push({ h: /** @type {Heading} */ (n), nodes: [] })
    else groups[groups.length - 1].nodes.push(n)
  }
  return { lead, groups }
}

/**
 * Consecutive sections of one kind; the value is an array, each item addressable by its id.
 * @param {any} sectionSchema
 * @param {{ min?: number, max?: number }} [opts]
 */
export function repeat(sectionSchema, opts = {}) {
  const s = /** @type {any} */ (expectSchema(sectionSchema, 'repeat'))
  if (s.kind !== 'section') throw new TypeError('repeat: expected a section() schema')
  return make('repeat', {
    section: s,
    min: expectCount(opts.min, 'repeat'),
    max: expectCount(opts.max, 'repeat'),
    readRegion: readRepeat,
    /** @param {Context} ctx @param {Heading} h */
    claims: (ctx, h) => s.heading.claims(ctx, h),
  })
}

// ---------------------------------------------------------------------------------------------------------------
// sections

/**
 * Named `##` sections, exact titles, in schema order.
 * @param {Record<string, any>} map
 */
export function sections(map) {
  if (!map || typeof map !== 'object' || Object.keys(map).length === 0) throw new TypeError('sections: expected an object of sections')
  const entries = Object.entries(map).map(([name, s]) => {
    const sub = expectSchema(s, `sections.${name}`)
    if (!sub.readRegion) throw new TypeError(`sections.${name}: expected a block combinator`)
    return /** @type {[string, any]} */ ([name, sub])
  })
  return make('sections', { entries })
}

/**
 * Splits the content after the title into the part before the first section and one group per section heading.
 * A `##` heading starts a section unless the current section's repeat claims it as a misplaced entry (M-07). A
 * heading at another level starts one when its title is a section name, outside free regions.
 * @param {Context} ctx
 * @param {Block[]} nodes
 * @param {Map<string, any>} named
 */
export function splitSections(ctx, nodes, named) {
  /** @type {Block[]} */
  const zone = []
  /** @type {{ h: Heading, name: string, nodes: Block[] }[]} */
  const groups = []
  for (const n of nodes) {
    const cur = groups[groups.length - 1]
    if (n.type === 'heading') {
      const name = normalizeName(plainOf(n.children))
      const sub = cur && named.get(cur.name)
      let boundary
      if (n.depth <= 2) boundary = named.has(name) || !(n.depth === 2 && sub?.claims?.(ctx, n))
      else boundary = named.has(name) && sub?.kind !== 'prose'
      if (boundary) {
        groups.push({ h: n, name, nodes: [] })
        continue
      }
    }
    ;(cur ? cur.nodes : zone).push(n)
  }
  return { zone, groups }
}

/**
 * @this {any}
 * @param {Context} ctx
 * @param {{ h: Heading, name: string, nodes: Block[] }[]} groups  from splitSections
 * @param {Region} root
 * @param {Record<string, any>} value
 * @param {number} docEnd
 */
function readNamedSections(ctx, groups, root, value, docEnd) {
  /** @type {Map<string, any>} */
  const named = new Map(this.sections.entries)
  const names = [...named.keys()]
  /** @type {Set<string>} */
  const seen = new Set()
  let last = -1
  // A heading holding U+FFFD cannot be named (M-35 reports it); its content is not checked, and since it may be the
  // section that seems missing, nothing is reported missing.
  let unreadable = false
  for (const g of groups) {
    const h = g.h
    if (ctx.corrupt(startOf(h), endOf(h))) {
      unreadable = true
      continue
    }
    const odd = reportSuspicious(ctx, '', startOf(h), endOf(h))
    let name = g.name
    if (!named.has(name)) {
      if (h.depth === 1) {
        ctx.error('unexpected-node', '', startOf(h), endOf(h), 'a document has one "#" heading, its title', { found: '#' })
        continue
      }
      const near = suggest(name, names.filter((n) => !seen.has(n)))
      if (odd === 0) {
        ctx.error('unknown-section', '', startOf(h), endOf(h), `unknown section "${name}"${near ? `. Did you mean "${near}"?` : ''}`, {
          expected: names.join(', '),
          found: name,
          ...(near && { fix: { replacement: atx(2, near) } }),
        })
      }
      if (!near) continue
      name = near
    } else {
      checkDepth(ctx, h, 2, name)
    }
    if (seen.has(name)) {
      ctx.error('duplicate-section', name, startOf(h), endOf(h), `the section "${name}" appears twice`)
      continue
    }
    seen.add(name)
    const idx = names.indexOf(name)
    if (idx < last) {
      ctx.error('section-order', name, startOf(h), endOf(h), `"${name}" comes before "${names[last]}"`, { expected: names.join(', ') })
      continue
    }
    last = idx
    const sub = named.get(name)
    const end = endOfNodes(g.nodes, endOf(h))
    const region = ctx.region(root, name, g.nodes.length ? startOf(g.nodes[0]) : end, end)
    const v = sub.readRegion(ctx, g.nodes, region)
    if (v === ABSENT) {
      if (!sub.isOptional && !region.swallowed) ctx.error('empty-value', name, startOf(h), endOf(h), `the section "${name}" is empty`)
    } else if (v !== FAIL) {
      value[name] = v
    }
  }
  if (!root.swallowed && !unreadable) {
    for (const [name, sub] of named) {
      if (seen.has(name) || sub.isOptional) continue
      ctx.error('missing-section', name, docEnd, docEnd, `the required section "## ${name}" is missing`, { expected: `## ${name}` })
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// doc

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Root} tree
 * @param {Region} root
 */
function readDoc(ctx, tree, root) {
  const kids = /** @type {Block[]} */ (tree.children)
  const docEnd = endOfNodes(kids, 0)
  root.end = Math.max(root.end, docEnd)
  /** @type {Record<string, any>} */
  const value = {}
  const led = new Ledger(ctx, root)
  let i = 0
  while (i < kids.length && isComment(ctx, kids[i])) i++
  const lead = kids.slice(0, i)
  const t = kids[i]
  let titleEnd = 0
  if (t?.type === 'heading' && t.depth === 1) {
    i++
    titleEnd = endOf(t)
    readTitle.call(this, ctx, t, value)
  } else {
    ctx.error('missing-section', 'title', 0, 0, 'the document starts with its "# Title" heading', { expected: '# Title' })
  }
  led.close(led.sift(lead))
  // What comes before the first section or entry: the intro, if the schema has one.
  const body = this.body
  const blockBody = body && body.kind !== 'repeat'
  const split = splitDoc.call(this, ctx, kids.slice(i))
  const groups = split.groups
  let rest = split.rest
  const after = readIntro.call(this, ctx, split.zone, root, value, titleEnd)
  if (blockBody) rest = after
  else led.close(led.sift(after))
  // After the zone: an unclosed fence or comment in it swallows the sections, which are then not reported missing.
  if (this.sections) readNamedSections.call(this, ctx, groups, root, value, docEnd)

  if (body) {
    const end = endOfNodes(rest, docEnd)
    const region = ctx.region(root, 'body', rest.length ? startOf(rest[0]) : end, end)
    const v = body.readRegion(ctx, rest, region)
    if (v === ABSENT) {
      if (!body.isOptional && !region.swallowed) ctx.error('empty-value', 'body', end, end, 'the document has no body')
    } else if (v !== FAIL) {
      value.body = v
    }
  }
  return value
}

/**
 * @this {any}
 * @param {Context} ctx
 * @param {Heading} t
 * @param {Record<string, any>} value
 */
function readTitle(ctx, t, value) {
  checkDepth(ctx, t, 1, 'title')
  if (ctx.corrupt(startOf(t), endOf(t))) return
  if (reportSuspicious(ctx, '', startOf(t), endOf(t)) > 0) return
  const span = spanOf(t)
  if (span.parts.length === 0) {
    ctx.error('empty-value', 'title', startOf(t), endOf(t), 'the title is empty')
    return
  }
  const v = this.title.readSpan(ctx, span, 'title')
  if (v !== FAIL) value.title = v
}

/**
 * Reads the intro from the content before the first section and returns what is left of it.
 * @this {any}
 * @param {Context} ctx
 * @param {Block[]} zone
 * @param {Region} root
 * @param {Record<string, any>} value
 * @param {number} titleEnd
 * @returns {Block[]}
 */
function readIntro(ctx, zone, root, value, titleEnd) {
  const intro = this.intro
  if (!intro) return zone
  const taken = introNodes.call(this, ctx, zone)
  const end = endOfNodes(taken, titleEnd)
  const region = ctx.region(root, 'intro', taken.length ? startOf(taken[0]) : end, end)
  const v = taken.length ? intro.readRegion(ctx, taken, region) : ABSENT
  if (v === ABSENT) {
    if (!intro.isOptional) ctx.error('missing-section', 'intro', titleEnd, titleEnd, 'the document needs an intro paragraph after its title')
  } else if (v !== FAIL) {
    value.intro = v
  }
  return zone.slice(taken.length)
}

/**
 * Splits what follows the title: the zone before the first section or entry, the named sections' groups, and the
 * nodes of a repeat body. A block body takes the whole zone (minus the intro). Shared by the reader and the writer.
 * @this {any}  a doc() schema
 * @param {Context} ctx
 * @param {Block[]} rest
 * @returns {{ zone: Block[], groups: { h: Heading, name: string, nodes: Block[] }[], rest: Block[] }}
 */
export function splitDoc(ctx, rest) {
  if (this.sections) return { ...splitSections(ctx, rest, new Map(this.sections.entries)), rest: [] }
  if (this.body && this.body.kind !== 'repeat') return { zone: rest, groups: [], rest: [] }
  const first = rest.findIndex((n) => n.type === 'heading')
  return { zone: first < 0 ? rest : rest.slice(0, first), groups: [], rest: first < 0 ? [] : rest.slice(first) }
}

/**
 * The intro's nodes at the start of the zone: one paragraph (after comments) for text(); for prose(), the
 * paragraphs and comments before the first other block when a block body follows, else the whole zone.
 * @this {any}  a doc() schema
 * @param {Context} ctx
 * @param {Block[]} zone
 */
export function introNodes(ctx, zone) {
  const intro = this.intro
  if (!intro) return []
  let taken = zone
  if (intro.kind === 'text') {
    let k = 0
    while (k < zone.length && isComment(ctx, zone[k])) k++
    taken = zone[k]?.type === 'paragraph' ? zone.slice(0, k + 1) : []
  } else if (this.body && this.body.kind !== 'repeat') {
    const k = zone.findIndex((n) => n.type !== 'paragraph' && !isComment(ctx, n))
    taken = k < 0 ? zone : zone.slice(0, k)
  }
  return taken
}

/**
 * The whole file: a `#` title, an optional intro, then named sections or a body.
 * @param {{ title: any, intro?: any, sections?: any, body?: any }} spec
 */
export function doc(spec) {
  if (!spec || typeof spec !== 'object') throw new TypeError('doc: expected { title, intro?, sections?, body? }')
  const title = expectSchema(spec.title, 'doc.title')
  if (title.kind !== 'text') throw new TypeError('doc: title must be text()')
  const intro = spec.intro === undefined ? undefined : expectSchema(spec.intro, 'doc.intro')
  if (intro && intro.kind !== 'text' && intro.kind !== 'prose') throw new TypeError('doc: intro must be text() or prose()')
  const secs = spec.sections === undefined ? undefined : expectSchema(spec.sections, 'doc.sections')
  if (secs && secs.kind !== 'sections') throw new TypeError('doc: sections must be a sections() schema')
  const body = spec.body === undefined ? undefined : expectSchema(spec.body, 'doc.body')
  if (body && !body.readRegion) throw new TypeError('doc: body must be a block combinator')
  if (secs && body) throw new TypeError('doc: give sections or body, not both')
  return make('doc', { title, intro, sections: secs, body, readDoc })
}
