# typed-markdown

Plain GitHub Markdown documents, read by code against a schema, with nothing silently dropped or misread.

A document stays ordinary Markdown: it renders cleanly on GitHub and in PR diffs, and humans and LLMs write it as
they would any other. A schema says which headings, fields and lists it holds. The reader returns typed values, and
every part of a structured region that the schema does not explain is an error with a line, a column, a stable code
and, where one can be computed, a fix. A misspelt `- **Owners:**`, a heading inside a code fence, an id written
without backticks: each is reported, never skipped.

From the same schema the library also prints a format card for an LLM, an example document, an empty template and
the canonical form, and edits one field in place without touching the rest of the file.

Status: 0.x. The format and the API may still change. Node 20 or later, zero runtime dependencies.

## A document

```md
# Cache

## Summary

Why we cache order lookups.

## Details

- **Owner:** `ana`
- **Tags:** `orders`, `perf`
```

Anything code reads as a value (an id, a choice, a path, a command, a reference) is an inline code span; titles and
prose are text. There is no frontmatter: the title is the `#` heading.

## Command line

```sh
npm install --save-dev typed-markdown
npx tmd init        # writes typed-markdown.config.mjs with one example kind
npx tmd check       # checks every matched file; exit 0 clean, 1 document errors, 2 usage or config error
```

`typed-markdown.config.mjs` (or `typed-markdown.config.js` in a package with `"type": "module"`) maps files to
schemas. Its default export is the config, or a function that receives the
combinators:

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

With the document above saved as `docs/notes/cache.md` and `**Owner:**` misspelt as `**Owners:**`:

```text
$ npx tmd check
docs/notes/cache.md:9:3 unknown-field unknown field "Owners". Did you mean "Owner"?
1 error in 1 file
```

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

## Claude Code plugin

The plugin checks a matched file after every `Write`, `Edit` or `MultiEdit` and shows its errors to the model, and
adds a skill that tells the model to read the format card before writing and to run `tmd check` after. Install it
for the project, so the hook runs only where there is a config:

```sh
claude plugin marketplace add ahmetatar/typed-markdown
claude plugin install typed-markdown@typed-markdown --scope project
```

The hook runs `npx --yes typed-markdown@0.1 hook`: the project's own install when it has one, otherwise the package
from npm. `agent/SKILL.md` is the same skill for other agents.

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

`dist/typed-markdown.mjs` is the library and its Markdown parser in one file that imports nothing, and
`dist/cli.mjs` is the CLI in one file that imports only Node built-ins. Copy either into a project that does not want
a dependency.

## More

- [DESIGN.md](DESIGN.md): why it is built this way, and the approaches rejected on the way.
- [RESEARCH.md](RESEARCH.md): prior art.
- [IMPLEMENTATION.md](IMPLEMENTATION.md): the build plan and its records.
- [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md),
  [SECURITY.md](SECURITY.md).

MIT License. The bundled parser's and type declarations' licenses are in `dist/LICENSES.md` and
`dist/types/vendor/LICENSES.md`.
