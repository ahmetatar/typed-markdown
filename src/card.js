// L5: the format card for an LLM: the rules of a schema in words, then its example document. `describe*` also
// writes the template's comments (print.js), so a rule is worded in one place.

import { countRange } from './schema/values.js'
import { example } from './print.js'

/** @param {string} v */
const code = (v) => '`' + v + '`'

/** What a path is relative to. @param {{ relativeTo: 'root' | 'file' }} s */
const relative = (s) => `relative to ${s.relativeTo === 'file' ? "this file's directory" : 'the project root'}`

/** @param {{ min?: number, max?: number }} s */
function counted(s) {
  return s.min === undefined && s.max === undefined ? '' : ` (${countRange(s.min, s.max)})`
}

/**
 * What an inline value looks like.
 * @param {any} s
 * @returns {string}
 */
export function describeValue(s) {
  const pattern = s.pattern ? ` matching ${s.pattern}` : ''
  switch (s.kind) {
    case 'token':
      return `a value in backticks${pattern}`
    case 'oneOf':
      return `one of ${s.values.map(code).join(', ')}, in backticks`
    case 'command':
      return 'a shell command in backticks'
    case 'path':
      return `a file path in backticks, ${relative(s)}`
    case 'ref':
      return `the id of a ${s.docKind} entry, in backticks`
    case 'tokens':
      return `values in backticks${pattern}, separated by ", "${counted(s)}`
    case 'paths':
      return `file paths in backticks, ${relative(s)}, separated by ", "${counted(s)}`
    case 'refs':
      return `ids of ${s.docKind} entries in backticks, separated by ", "${counted(s)}`
    case 'text':
      return s.pattern ? `text${pattern}` : 'text'
    default: // inline
      return Object.values(s.parts).map(describeValue).join(', then ')
  }
}

/**
 * One line per field, in schema order.
 * @param {any} f  a fields() schema
 * @param {string} ind
 */
function fieldLines(f, ind) {
  return Object.entries(f.fields).map(
    ([label, sub]) =>
      `${ind}- ${code(`**${label}:**`)} then ${describeValue(sub)}${sub.allowsNone ? ', or — when there is none' : ''}` +
      `${sub.isOptional ? ' (optional)' : ''}.`,
  )
}

/**
 * A region's content: the first line says what it is, the others (already indented by `ind`) detail its parts.
 * @param {any} s
 * @param {string} ind
 * @returns {string[]}
 */
function region(s, ind) {
  switch (s.kind) {
    case 'prose':
      return ['free Markdown.']
    case 'text':
      return [`one paragraph of ${describeValue(s)}.`]
    case 'fields':
      return ['a bullet list of fields, one per line, in this order:', ...fieldLines(s, ind)]
    case 'list':
      return [`a bullet list${counted(s)}; each item is ${describeValue(s.item)}.`]
    case 'checklist':
      return [
        `a task list${counted(s)}; each task is "- [ ] " ("- [x] " when done), then ${describeValue(s.item)}.`,
        ...(s.fields
          ? [`${ind}- Under each task, indented by two spaces${s.fields.isOptional ? ' (optional)' : ''}: a bullet list of fields, in this order:`, ...fieldLines(s.fields, ind + '  ')]
          : []),
      ]
    case 'steps':
      return [`paragraphs, one per step, each starting with one of ${s.keywords.map((/** @type {string} */ k) => `**${k}**`).join(', ')}, then text.`]
    case 'table':
      return [
        `a table with exactly these columns: | ${Object.keys(s.columns).join(' | ')} |. One row per item:`,
        ...Object.entries(s.columns).map(([col, c]) => `${ind}- ${col}: ${describeValue(c)}${c.isOptional ? ' (may be empty)' : ''}.`),
      ]
    case 'code':
      return [`one fenced code block${s.lang ? ` with the language ${code(s.lang)}` : ''}.`]
    default: // repeat
      return [`entries${counted(s)}, each:`, ...sectionLines(s.section, ind)]
  }
}

/**
 * @param {any} sec  a section() schema
 * @param {string} ind
 */
function sectionLines(sec, ind) {
  const out = [`${ind}- A ${code('#'.repeat(sec.heading.depth))} heading: ${describeValue(sec.heading.inline)}.`]
  if (sec.fields) {
    out.push(`${ind}- Then${sec.fields.isOptional ? ' (optional)' : ''} a bullet list of fields, in this order:`, ...fieldLines(sec.fields, ind + '  '))
  }
  if (sec.body) {
    const [head, ...more] = region(sec.body, ind + '  ')
    out.push(`${ind}- Then${sec.body.isOptional ? ' (optional)' : ''}: ${head}`, ...more)
  }
  return out
}

/**
 * A region's content in one line, for a template comment.
 * @param {any} s
 */
export function describeRegion(s) {
  return region(s, '')
    .map((l) => l.trim().replace(/^- /, ''))
    .join(' ')
}

/**
 * The structure of a document, as a nested bullet list.
 * @param {any} schema  a doc() schema
 */
export function describe(schema) {
  const out = [`- The first line is the title: ${code('# ')} then ${describeValue(schema.title)}.`]
  /** @param {string} label @param {any} s */
  const part = (label, s) => {
    const [head, ...more] = region(s, '  ')
    out.push(`- ${label}${s.isOptional ? ' (optional)' : ''}: ${head}`, ...more)
  }
  if (schema.intro) part('Then the intro', schema.intro)
  if (schema.sections) {
    out.push('- Then these sections, in this order, with exactly these titles:')
    for (const [name, sub] of schema.sections.entries) {
      const [head, ...more] = region(sub, '    ')
      out.push(`  - ${code('## ' + name)}${sub.isOptional ? ' (optional)' : ''}: ${head}`, ...more)
    }
  }
  if (schema.body) part('Then', schema.body)
  return out.join('\n')
}

/** True when some field in the schema takes `—`. @param {any} s @returns {boolean} */
function allowsNone(s) {
  if (!s || typeof s !== 'object') return false
  return s.allowsNone === true || Object.values(s).some(allowsNone)
}

/**
 * The format card: what the document looks like, the rules every document follows, and the example document.
 * @param {any} schema  a doc() schema
 * @param {{ name?: string }} [opts]
 */
export function card(schema, opts = {}) {
  const doc = example(schema)
  let n = 3
  for (const m of doc.matchAll(/`+/g)) n = Math.max(n, m[0].length + 1)
  const fence = '`'.repeat(n)
  const rules = [
    '- Write ids, choices, paths, commands and references in backticks, as in `AC-01`. Separate several with ", ".',
    '- Write a field as a list item "- **Label:** value": the label in bold with the colon inside, then one space.',
    '- A heading with an id starts with the id in backticks, then one space and the title.',
    '- Put one blank line between blocks. An HTML comment on a line of its own is ignored.',
    '- When you edit a document, change only what you were asked to change, and copy every other line as it is.',
    ...(allowsNone(schema) ? ['- Where a field allows none, write — (an em dash) as its whole value.'] : []),
  ]
  return [
    `# Format${opts.name ? `: ${opts.name}` : ''}`,
    'Write the document in plain GitHub Markdown with this structure. Only the parts marked "free Markdown" may hold anything else.',
    '## Structure',
    describe(schema),
    '## Rules',
    rules.join('\n'),
    '## Example',
    `${fence}markdown\n${doc}${fence}`,
  ].join('\n\n') + '\n'
}
