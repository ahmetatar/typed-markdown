<div align="center">

# typed-markdown

<img src="https://raw.githubusercontent.com/ahmetatar/typed-markdown/main/.github/media/hero.png" alt="tmd check pointing at a misspelt field on line 9 of a Markdown file, with the fix" width="770">

**Plain GitHub Markdown documents, read by code against a schema, with nothing silently dropped or misread.**

[![npm](https://img.shields.io/npm/v/typed-markdown?color=f4a52e&labelColor=1c1712)](https://www.npmjs.com/package/typed-markdown)
[![license](https://img.shields.io/npm/l/typed-markdown?color=f4a52e&labelColor=1c1712)](LICENSE)
[![node](https://img.shields.io/node/v/typed-markdown?color=f4a52e&labelColor=1c1712)](https://nodejs.org)
[![dependencies](https://img.shields.io/badge/dependencies-0-f4a52e?labelColor=1c1712)](package.json)
[![CI](https://github.com/ahmetatar/typed-markdown/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmetatar/typed-markdown/actions/workflows/ci.yml)

</div>

## In ten seconds

A document, as a human or an LLM writes it, with one label misspelt:

```md
# Cache

## Summary

Why we cache order lookups.

## Details

- **Owners:** `ana`
- **Tags:** `orders`, `perf`
```

The schema it should follow:

```js
doc({
  title: text(),
  sections: sections({
    Summary: prose(),
    Details: fields({ Owner: token(), Tags: tokens().optional() }),
  }),
})
```

What the checker says:

```text
$ npx tmd check
docs/notes/cache.md:9:3 unknown-field unknown field "Owners". Did you mean "Owner"?
1 error in 1 file
```

Fixed, the same file reads as typed values:
`{ title: { md: 'Cache', plain: 'Cache' }, Summary: { md: 'Why we cache order lookups.' }, Details: { Owner: 'ana', Tags: ['orders', 'perf'] } }`.

## Why

Tools that keep structured data (owners, statuses, references, commands) in Markdown usually read it with a loose,
hand-rolled reader, and such readers fail quietly:

- `- Owners:` is read as the `Owner` field.
- A misspelt `- Supercedes:` is dropped without a word.
- A heading inside a code fence or an HTML comment is read as a real heading.
- A `#` cuts a frontmatter value short.

typed-markdown reads the document against a schema instead. Every part of a structured region that the schema does
not explain is an error with a line, a column, a stable code and, where one can be computed, a fix. The document
stays ordinary Markdown: no frontmatter, no custom tags, so it renders cleanly on GitHub and in PR diffs.

Anything code reads as a value (an id, a choice, a path, a command, a reference) is an inline code span; titles and
prose are text. The title is the `#` heading.

How it compares:

| | Checks | Reads typed values | Shows as plain Markdown on GitHub |
|---|---|---|---|
| Frontmatter + JSON Schema (`remark-lint-frontmatter-schema`) | the frontmatter only | no | yes |
| Outline checkers (`mdschema`, `mdsmith`, `rumdl` MD043) | the heading outline | no | yes |
| Markdoc | tags and their attributes | from tags | no: raw `{% %}` tags |
| **typed-markdown** | every structured region, labels and values included | yes | yes |

More prior art, with sources: [RESEARCH.md](RESEARCH.md).

## Quick start

```sh
npm install --save-dev typed-markdown
npx tmd init        # writes typed-markdown.config.mjs with one example kind
npx tmd check       # checks every matched file; exit 0 clean, 1 document errors, 2 usage or config error
```

`typed-markdown.config.mjs` (or `typed-markdown.config.js` in a package with `"type": "module"`) maps files to
schemas. Its default export is the config, or a function that receives the combinators:

```js
export default ({ doc, sections, fields, token, tokens, text, prose }) => ({
  kinds: {
    note: {
      match: 'docs/notes/*.md',
      schema: doc({
        title: text(),
        sections: sections({
          Summary: prose(),
          Details: fields({ Owner: token(), Tags: tokens().optional() }),
        }),
      }),
    },
  },
})
```

## With LLM agents

From the same schema, `tmd card note` prints a format card an LLM reads before it writes:

```markdown
# Format: note

Write the document in plain GitHub Markdown with this structure. Only the parts marked "free Markdown" may hold anything else.

## Structure

- The first line is the title: `# ` then text.
- Then these sections, in this order, with exactly these titles:
  - `## Summary`: free Markdown.
  - `## Details`: a bullet list of fields, one per line, in this order:
    - `**Owner:**` then a value in backticks.
    - `**Tags:**` then values in backticks, separated by ", " (optional).
```

(The card goes on with the rules and an example document.) When the model still gets something wrong, the error
says where and how to fix it, and the model fixes it by itself.

### Claude Code plugin


The plugin checks a matched file after every `Write`, `Edit` or `MultiEdit` and shows its errors to the model, and
adds a skill that tells the model to read the format card before writing and to run `tmd check` after. Install it
for the project, so the hook runs only where there is a config:

```sh
claude plugin marketplace add ahmetatar/typed-markdown
claude plugin install typed-markdown@typed-markdown --scope project
```

The hook runs `npx --yes typed-markdown@0.3 hook`: the project's own install when it has one, otherwise the package
from npm. `agent/SKILL.md` is the same skill for other agents.

## Command line

`tmd --help` on a colour terminal (`NO_COLOR` turns the colour off; piped output is always plain):

<img src="https://raw.githubusercontent.com/ahmetatar/typed-markdown/main/.github/media/help.png" alt="tmd --help: a banner written as a small Markdown document, then the commands, options and exit codes" width="740">

| Command | What it does |
|---|---|
| `tmd check [paths...] [--json]` | check matched files, references across documents included |
| `tmd fmt [--check] [paths...]` | rewrite matched files in canonical form; `--check` only lists them |
| `tmd card <kind\|file>` | the format card: structure, rules and an example, for an LLM |
| `tmd template <kind\|file>` | an empty document |
| `tmd example <kind\|file>` | an example document |
| `tmd get <file> <path>` | the value at a path, as JSON |
| `tmd set <file> <path> <json>` | replace the value at a path, leaving the rest of the file alone |
| `tmd hook` | a Claude Code PostToolUse hook: checks the edited file named in the payload on stdin |

`--config <file>` works with every command except `hook`. `tmd check --json` prints the full error objects,
fixes included.

## Example schemas

`examples/` holds schemas, each with documents that read cleanly: an architecture decision record (`adr`), a
request for comments (`rfc`), an operations runbook (`runbook`), and in `features/` a set of four kinds that refer
to each other (a plan, feature specs with acceptance criteria, task lists and progress logs). They ship in the
package; copy one next to your config and name it in a kind:

```js
import adr from './schemas/adr.js' // copied from node_modules/typed-markdown/examples/adr/schema.js

export default (c) => ({ kinds: { adr: { match: 'docs/adr/*.md', schema: adr(c) } } })
```

## Library

```js
import { read, set, card, doc, sections, fields, token, text, prose } from 'typed-markdown'

const schema = doc({ title: text(), sections: sections({ Summary: prose(), Details: fields({ Owner: token() }) }) })

const { value, errors } = read(source, schema)
// value: { title: { md: 'Cache', plain: 'Cache' }, Summary: { md: 'Why we cache.' }, Details: { Owner: 'ana' } }

const { text: updated } = set(source, schema, 'Details.Owner', 'bo') // only that span changes
```

| Function | Returns |
|---|---|
| `read(source, schema, opts?)` | `{ value, errors }`; `source` is a string or a `Uint8Array` |
| `check(source, schema, opts?)` | the errors |
| `get(source, schema, path)` | the value at a path such as `'Acceptance criteria[AC-02].Tests'` |
| `set(source, schema, path, value)` | `{ text, edits }`; throws `DocumentError` if the result would not read cleanly |
| `format(source, schema)` | the canonical form |
| `print(schema, value)` | the canonical document of a value |
| `card(schema, { name }?)`, `example(schema)`, `template(schema)` | Markdown text |
| `parse(text)` | the mdast tree, with exact offsets |

`typed-markdown/project` holds the project layer the CLI uses: `loadConfig`, `findConfig`, `checkProject` and the
cross-document checks (`ref`, `refs`, `path({ exists })`).

**Combinators:** `doc`, `sections`, `section`, `heading`, `repeat`, `fields`, `inline`, `token`, `tokens`, `oneOf`,
`command`, `path`, `paths`, `ref`, `refs`, `text`, `prose`, `list`, `checklist`, `steps`, `table`, `code`, each with
`.optional()` and `.none()` (an explicit `—` for "no value").

Every error code, with an example and its fix: [docs/errors.md](docs/errors.md).

## Vendoring

`dist/typed-markdown.mjs` is the library and its Markdown parser in one file that imports nothing,
`dist/project.mjs` is the same with the project layer (`checkProject`, `loadConfig`, ...) in one file that imports
only Node built-ins, and `dist/cli.mjs` is the CLI in one file that imports only Node built-ins. Copy one into a
project that does not want a dependency.

## More

- [DESIGN.md](DESIGN.md): why it is built this way, and the approaches rejected on the way.
- [RESEARCH.md](RESEARCH.md): prior art.
- [SPEC.md](SPEC.md): the rules the code and the tests follow.
- [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md),
  [SECURITY.md](SECURITY.md).

MIT License. The bundled parser's and type declarations' licenses are in `dist/LICENSES.md` and
`dist/types/vendor/LICENSES.md`.
