# typed-markdown: design

Why the library is built the way it is: the goal, the approaches already rejected, and the decisions. The user guide
is [README.md](README.md); the rules the code follows are [SPEC.md](SPEC.md).

A small library for Markdown documents that humans and LLMs write and read as plain Markdown, and that
code reads deterministically against a schema: nothing in a structured part is silently dropped or misread.

## Motivation

Tools that keep structured data (owners, statuses, references, commands) in Markdown usually read it with a loose,
hand-rolled reader. Typical silent misreads of such a reader:

- `- Owners:` read as the `Owner` field.
- `#` cutting a frontmatter value short.
- Headings inside code fences or HTML comments read as real headings.
- A misspelt `- Supercedes:` dropped without a word.

## Approaches already tried and rejected

Don't propose these again as they were:

1. **`structured-docs`**: each doc as a pair of md + json files. Rejected as unclean.
2. **`strict-docs`**: one Markdown file read strictly, checked with a parse → render → compare round trip per field
   line. The user didn't like the method.
3. **`markdoc-specs`**: [Markdoc](https://markdoc.dev) tags (`{% name attr=… %}`) validated by a schema,
   with Markdoc 0.7.0 vendored. The user didn't like the result, and the branch was deleted (2026-12-08). A known
   drawback: GitHub and PR diffs show the raw `{% %}` tags.

## Goals

The same document should:

1. Read and be written as plain Markdown by a human, and render cleanly on GitHub and in PR diffs.
2. Be written correctly by an LLM, and when it is wrong, give the LLM an error it can fix by itself.
3. Be read deterministically by code. Nothing is silently dropped or put in the wrong field.
4. Let tools change one field without disturbing the rest of the file.

## Proposal (agreed 2026-12-08, built in 0.1 and 0.2)

**Core guarantee, full coverage:** inside a region the schema defines, every AST node either maps to a schema field or
produces an error with its line number. There is no "unknown, skip it". Each of the four misreads above fails this
rule: keys must match exactly (`Owners` → "unknown field, did you mean `Owner`?"), a real AST puts fenced and
commented headings in their own nodes, and no hand-rolled YAML reader is involved.

**Syntax is plain GFM** with the token rule from "Decided" below. See [examples/features/](examples/features/) for the
format and [SPEC.md](SPEC.md) for the schema API.

**Built from the same schema:**

- a reader that returns typed objects and line-numbered errors;
- a format card and an example document for the LLM, so a rule lives in one place and skills can't drift from the
  code;
- an empty template;
- a formatter that prints one canonical form;
- an edit API (`set(source, schema, 'Details.Owner', 'bo')`) that replaces only that node's lines, using AST
  positions, without re-rendering the document;
- checks across documents: a referenced id exists, a referenced path exists on disk.

**How it differs from `strict-docs`:** it doesn't render and compare; it checks coverage over the AST. Both are still
"strict Markdown reading", so if the objection to `strict-docs` was the writing style itself, this may hit it too.
Settle this before building.

**Hard parts:**

- Markdown ambiguities: softbreaks, lazy continuation, nested lists, `Key:` written instead of `**Key:**`. Each needs
  an explicit accept or error decision.
- Error message quality, which decides whether an LLM can fix its own mistakes.
- Scope creep into a general Markdown schema language. Keep v1 to what the sample docs need: heading
  patterns, key-value lists, lists, code, prose and tables.

## Decided (2026-12-08)

- **What was wrong with Markdoc:** a templating language inside Markdown. The document must stay plain Markdown for
  humans and LLMs, with no extra syntax layer.
- **No text scraping:** code never pulls values out of text with regex or string functions. Every value comes from an
  AST node: a heading, a list item, a `**Key:**` strong node, an inline code span. A text node is compared whole
  (exact match), never split.
- **Consequence, the token rule:** anything code reads as a value (an id, an enum value, a path, a command, a reference)
  is an inline code span; prose and titles are text. So headings are `` ## `ADR-007` Title ``, not `## ADR-007: Title`,
  and lists of tokens are code spans separated by `, `.
- **No YAML frontmatter:** the title is the `#` heading. This removes the frontmatter misread class.
- **Fix suggestions may use text matching, values may not:** the read path only accepts the canonical AST form. A
  suggestion such as `ADR-007: Title` → `` `ADR-007` Title `` may come from text matching, but it only proposes an
  edit, and the result is re-parsed before it counts.
- **Generic:** one npm package (`tmd` CLI + library, zero runtime dependencies, also
  built as a single vendorable `.mjs`). It ships the agent side too: a generic SKILL, a Claude Code plugin (skill +
  check hook), and generators for each schema's format card, template and few-shot example. A consumer project only
  writes a schema file.
- **Schemas are written in JS, with no JSON export:** the engine runs on Node anyway, custom checks are functions,
  and `.d.ts` gives autocomplete. A JSON form would be a second source with no consumer yet.
- Sample docs in this format: [examples/features/](examples/features/). They ship in the package since 0.2.0.

## Settled questions

1. Plain GFM with full coverage: yes, see Decided. The samples became `examples/features/` and ship since 0.2.0.
2. A standalone library, not code inside a consuming tool: standalone and generic, see Decided.
3. The Markdown parser: micromark/mdast, accepted by a spike of offsets, table cell counts and a totality fuzz
   (SPEC.md section 3).
4. The contested format choices (values, heading ids and token lists in backticks, labels as `**Label:**`): kept.
   An evaluation of five models broke none of them in 300 runs ([test/eval/RESULTS.md](test/eval/RESULTS.md)).
5. The npm name `typed-markdown`: published since 0.1.0 (2026-12-09).

## Out of scope for v1

- A general Markdown schema language beyond the combinators in SPEC.md.
- An LSP server or editor extension.
- A JSON or YAML form of schemas.
- YAML frontmatter.
- Runtimes other than Node.
