---
name: typed-markdown
description: Write and fix Markdown documents that code reads against a typed-markdown schema, in a project with a typed-markdown.config.mjs or typed-markdown.config.js. Use before creating or editing a document one of its kinds matches, when `tmd check` or the typed-markdown hook reports errors, or to change one field of such a document. Triggers - "write an ADR / RFC / spec / runbook" in such a project, "typed-markdown", "tmd check fails", "does not read cleanly against its schema".
---

# typed-markdown

The config maps files (`match` globs) to kinds, and each kind has a schema. A matched file must follow its kind's
format exactly: anything in a structured part that the schema does not explain is an error.

Run the commands below as `npx tmd …` when the project has `typed-markdown` installed, otherwise as
`npx --yes typed-markdown@0.2 …`. Exit codes: 0 clean, 1 document errors, 2 usage or config error.

## Steps

1. **Learn the format.** `tmd card <kind>` (or `tmd card <file>` for an existing file) prints the structure, the
   rules and an example. Read it before writing; the kind is the config entry whose `match` covers the file.
2. **Start a new document** from `tmd template <kind>`: it has every heading and required label. Fill in every part
   and remove the comments that only describe a part.
3. **Check.** `tmd check <file>` after every write. Each error has `file:line:column`, a code and a message.
   `tmd check <file> --json` also gives `fix` when one can be computed: replace the error's `range` with
   `fix.replacement`. Check again until it exits 0.
4. **Change one value** of an existing document with `tmd set <file> <path> <json>` (for example
   `tmd set docs/adr/0002.md Status.Status '"accepted"'`), and read one with `tmd get <file> <path>`. Only that value's
   lines change.
5. **Normalise** with `tmd fmt <file>` when asked for the canonical form.

## Rules

- Anything code reads as a value (an id, a choice, a date, a path, a command, a reference) goes in backticks; titles
  and prose do not.
- Fix an error where it is. Do not make it go away by moving content into a free-Markdown part, by deleting required
  content, or by editing the schema or the config, unless the user asked to change the format.
- When the typed-markdown hook reports that a file "does not read cleanly against its schema", fix those errors
  before going on.
