# typed-markdown

Working name. A small library for Markdown documents that humans and LLMs write and read as plain Markdown, and that
code reads deterministically against a schema: nothing in a structured part is silently dropped or misread.

Status: phases 1 and 2 of [IMPLEMENTATION.md](IMPLEMENTATION.md) done (source layer, parser, confirmed edge-case
matrix and its fixtures); no reader yet. Findings with sources: [RESEARCH.md](RESEARCH.md).

## Where this comes from

[feature-workflow](../feature-workflow) (`~/Desktop/Repos/feature-workflow`,
[github.com/ahmetatar/feature-workflow](https://github.com/ahmetatar/feature-workflow)) keeps its done criteria in
Markdown: `docs/features/PLAN.md`, `<id>/spec.md` with the acceptance criteria (ACs), and `docs/design/DESIGN.md`. The
`fw` CLI reads these files (`src/lib/docs.js`, `src/lib/design.js`, `src/lib/project.js`), and its reader on `main` is
loose. These silent misreads were verified:

- `- Tests:` was read as the `Test` field.
- `#` cut a frontmatter value short.
- Headings inside code fences or HTML comments were read as ACs.
- A misspelt `- Depends:` was dropped without a word.

## Approaches already tried in feature-workflow and rejected

Don't propose these again as they were:

1. **`structured-docs`**: each doc as a pair of md + json files. Rejected as unclean.
2. **`strict-docs`**: one Markdown file read strictly, checked with a parse → render → compare round trip per field
   line. The user didn't like the method.
3. **`markdoc-specs`**: [Markdoc](https://markdoc.dev) tags (`{% ac id type title test run %}`) validated by a schema,
   with Markdoc 0.7.0 vendored. It covered spec.md, PLAN.md and DESIGN.md. The user didn't like the result, and the
   branch was deleted (2026-12-08). A known drawback: GitHub and PR diffs show the raw `{% %}` tags.

## Goals

The same document should:

1. Read and be written as plain Markdown by a human, and render cleanly on GitHub and in PR diffs.
2. Be written correctly by an LLM, and when it is wrong, give the LLM an error it can fix by itself.
3. Be read deterministically by code. Nothing is silently dropped or put in the wrong field.
4. Let tools change one field without disturbing the rest of the file.

## Proposal (agreed 2026-12-08; plan in [IMPLEMENTATION.md](IMPLEMENTATION.md))

**Core guarantee, full coverage:** inside a region the schema defines, every AST node either maps to a schema field or
produces an error with its line number. There is no "unknown, skip it". Each of the four misreads above fails this
rule: keys must match exactly (`Tests` → "unknown field, did you mean `Test`?"), a real AST puts fenced and commented
headings in their own nodes, and no hand-rolled YAML reader is involved.

**Syntax is plain GFM** with the token rule from "Decided" below. See [samples/features/](samples/features/) for the
format and [IMPLEMENTATION.md](IMPLEMENTATION.md) for the schema API.

**Built from the same schema:**

- a reader that returns typed objects and line-numbered errors;
- a format card and an example document for the LLM, so a rule lives in one place and skills can't drift from the
  code;
- an empty template;
- a formatter that prints one canonical form;
- an edit API (`set(doc, 'AC-01.tests', [...])`) that replaces only that node's lines, using AST positions, without
  re-rendering the document;
- checks across documents: a `depends` id exists, a `tests` path exists on disk.

**How it differs from `strict-docs`:** it doesn't render and compare; it checks coverage over the AST. Both are still
"strict Markdown reading", so if the objection to `strict-docs` was the writing style itself, this may hit it too.
Settle this before building.

**Hard parts:**

- Markdown ambiguities: softbreaks, lazy continuation, nested lists, `Key:` written instead of `**Key:**`. Each needs
  an explicit accept or error decision.
- Error message quality, which decides whether an LLM can fix its own mistakes.
- Scope creep into a general Markdown schema language. Keep v1 to what feature-workflow's three docs need: heading
  patterns, key-value lists, lists, code, prose and tables.

**Suggested shape:** a small JS library with no dependencies, independent of feature-workflow, with feature-workflow as
its first user. It would need an AST: the vendoring and no-`npm install` constraints from feature-workflow still apply
if it ships inside the plugin.

## Test material

`~/Desktop/Repos/feature-workflow/test/example/` is untracked in feature-workflow and was kept when the branch was
deleted:

- `orders-api/docs/features/`: `PLAN.md`, `REFERENCES.md`, and `orders/` and `create-order/` with `spec.md`,
  `tasks.md`, `progress.md`, `lock.json` and `report.*`. These are realistic sample docs to try the reader on.
- `RUN.md`: the transcript of a whole `fw` run.
- `build.mjs`: the script that produced them.

Caveat: these files use the deleted Markdoc format (`{% feature %}`, `{% ac %}`), and `build.mjs` won't run against
`fw` on `main`. Use the docs as content, rewritten into whatever format is chosen here.

## Decided (2026-12-08)

- **What was wrong with Markdoc:** a templating language inside Markdown. The document must stay plain Markdown for
  humans and LLMs, with no extra syntax layer.
- **No text scraping:** code never pulls values out of text with regex or string functions. Every value comes from an
  AST node: a heading, a list item, a `**Key:**` strong node, an inline code span. A text node is compared whole
  (exact match), never split.
- **Consequence, the token rule:** anything code reads as a value (an id, an enum value, a path, a command, a reference)
  is an inline code span; prose and titles are text. So headings are `` ### `AC-01` Title ``, not `### AC-01: Title`,
  and lists of tokens are code spans separated by `, `.
- **No YAML frontmatter:** the title is the `#` heading. This removes the frontmatter misread class.
- **Fix suggestions may use text matching, values may not:** the read path only accepts the canonical AST form. A
  suggestion such as `AC-01: Title` → `` `AC-01` Title `` may come from text matching, but it only proposes an edit,
  and the result is re-parsed before it counts.
- **Generic, not tied to feature-workflow:** one npm package (`tmd` CLI + library, zero runtime dependencies, also
  built as a single vendorable `.mjs`). It ships the agent side too: a generic SKILL, a Claude Code plugin (skill +
  check hook), and generators for each schema's format card, template and few-shot example. A consumer project only
  writes a schema file; feature-workflow is one consumer among others.
- **Schemas are written in JS, with no JSON export:** the engine runs on Node anyway, custom checks are functions,
  and `.d.ts` gives autocomplete. A JSON form would be a second source with no consumer yet.
- Sample docs in this format: [samples/features/](samples/features/). Phase 0 is approving how they look on GitHub.

## Open questions for the next session

1. ~~Is plain GFM with full coverage acceptable?~~ Yes, see Decided. Pending: approval of the samples.
2. ~~A standalone library, or code inside feature-workflow first?~~ Standalone and generic, see Decided.
3. ~~Which Markdown parser?~~ micromark/mdast, accepted by the phase 1 spike (IMPLEMENTATION.md, phase 1 record).

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Security issues:
[SECURITY.md](SECURITY.md). Licensed under the [MIT License](LICENSE); the bundled parser's licenses are in
[src/vendor/LICENSES.md](src/vendor/LICENSES.md).
