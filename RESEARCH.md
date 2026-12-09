# Research: Markdown read by humans, LLMs and code

Web research, 2026-12-08. Search snippets and docs only. No tool was installed or run, so claims are as the sources
state them.

## 1. Heading conventions read by regex (AI spec-driven tools)

| Project | Format | What the machine reads |
|---|---|---|
| **OpenSpec** | `### Requirement:` with `#### Scenario:` under it, SHALL/MUST; changes as ADDED / MODIFIED / REMOVED deltas | `openspec validate --strict`. One guide says a scenario with the wrong heading depth (3 `#`, or a bullet) is **silently** dropped. A third-party spec calls the parser "regex-based extraction with fallback strategies". Issue #666: the heading structure is hardcoded across parsers, validators and generators. |
| **GitHub Spec Kit** | User stories, numbered Given/When/Then scenarios, numbered requirements | No official schema or parser found; the LLM interprets the format. Third-party parsers exist (`speckit-reader`). |
| **Kiro** | `requirements.md` (EARS: `WHEN … THE SYSTEM SHALL …`), `design.md`, `tasks.md` | Builds a dependency graph from `tasks.md` and runs tasks in waves. Requirements are free text. |
| **BMAD** | Story file (Description, criteria, Boundaries); status kept in `sprint-status.yaml` | Criteria are free text. No notation ties tasks to criteria; there is an open issue about it. |

All four share the silent-misread problem; OpenSpec still has it. None ties an acceptance criterion to a specific test
file in a way code can read. The link is left to convention or to the LLM.

## 2. A Markdown superset with a real grammar

- **Cucumber "Markdown with Gherkin" (MDG)**: Gherkin keywords in headings (`# Feature`, `## Scenario`), steps as
  bullets. A strict superset of GFM, so it renders normally on GitHub. Files **must** use `.feature.md`, so ordinary
  `.md` files are never parsed by mistake. Supported only in the JS gherkin parser.
- **Gauge**: `.spec` or `.md` files. Heading = spec or scenario, bullet = executable step, Markdown table = data.
  `gauge validate` and `gauge format` commands.

The structure lives in Markdown's own elements, but the reader is a strict grammar, not a loose regex.

## 3. Commands embedded in standard Markdown syntax

- **Concordion**: the command lives inside a link. The link text is the value a human reads, the command is in the
  link title, and a link target of `-` marks it as a command. The document is converted to XHTML before it runs.
- **Tessl**: `.spec.md` with YAML frontmatter. A `[@test](tests/x.py)` link sits next to the requirement it verifies;
  there are also `[@generate]` and `[@use]`. This is the closest match to linking an acceptance criterion to
  its test file, and as a link it renders cleanly on GitHub.
- **specdown (corca-ai)**: one file is the spec, the test and the report. Executable fenced blocks, doctest-style `$`
  lines, blockquote directives (`> check:name`). It has a dry-run mode that parses and validates without running, and
  an agent skill.

## 4. Tags or directives with a schema

- **Markdoc**: tag and attribute schema built in; an undefined value is a validation error. The only one of the three
  that does this out of the box. Raw `{% %}` shows on GitHub.
- **remark-directive**: parses `:::name{attr}` syntax but doesn't validate names or attributes; you write that check
  as a plugin.
- **MDX**: built on JS and React, with no attribute schema. A prop typo renders as nothing, silently.
- **remark-lint-frontmatter-schema**: JSON Schema for frontmatter only.

## 5. A separate structured format (requirements as code)

**StrictDoc** (`.sdoc`) and **sphinx-needs** (RST objects). They are the strongest at traceability matrices from
requirement to code and test, but the file is no longer Markdown. This is where the rejected `structured-docs`
approach (DESIGN.md) would end up.

## 6. Schema validation of Markdown structure (closest prior art for this project)

- **mdschema** (Go): section order and hierarchy defined in YAML; optional sections, counts, nested children, heading
  depth rules. Can derive a schema from an existing file. Checks the outline, does not extract fields.
- **mdsmith** (Go): checks the heading tree against a schema (missing, extra, out-of-order sections) and the
  frontmatter.
- **outlint-core** (Rust), **rumdl MD043** (Rust): validate the heading outline only.
- **mdvalidate** (Rust): the schema is itself Markdown with pattern matchers; can validate streamed input.
- **mdvalidator**: Markdown → XHTML, then validated against an XSD.
- **markschema / mdshape**: "schema-first: define headings, sections, fields, tables, code blocks; parse and validate".
  Product Hunt listings only, with inconsistent names. Not verified.
- **@loopstack/markdown-parser**: maps structured Markdown to JS objects from a JSON Schema.
- **md-to-data**: deterministic parsing of LLM Markdown replies (tables, lists, key-value, checkboxes) into typed JSON.

**The gap:** no tool found combines all four of plain-GFM syntax, typed field extraction, a **full coverage**
guarantee ("unrecognised content in a structured region is an error"), and tooling for the writer's side (an LLM
format card, a template, a formatter, field-level edits).

## Sources

- OpenSpec: [GitHub](https://github.com/Fission-AI/openspec), [user manual](https://forceinjection.github.io/OpenSpec-practise/docs-en/openspec-user-manual.html), [parsing spec](https://cdn.jsdelivr.net/npm/openlore@2.1.0/examples/openspec-cli/openspec/specs/parsing/spec.md), [issue #666](https://gh.r-mj.com/Fission-AI/OpenSpec/issues/666)
- Spec Kit: [Microsoft Learn](https://learn.microsoft.com/en-us/training/modules/spec-driven-development-github-spec-kit-enterprise-developers/5-write-effective-spec-file), [spec template](https://cdn.jsdelivr.net/npm/aidesigner@3.2.0/.dev/lib/spec-kit-templates/spec-template.md), [agent evaluation post](https://timetobuildbob.github.io/blog/spec-driven-development-meets-agent-evaluation)
- Kiro: [concepts](https://kiro.dev/docs/specs/concepts), [requirements-first](https://kiro.dev/docs/specs/feature-specs/requirements-first/), [EARS](https://en.wikipedia.org/wiki/Easy_Approach_to_Requirements_Syntax)
- BMAD: [ticket tree](https://docs.bmad-method.org/reference/ticket-tree/), [issue #1002](https://github.com/bmad-code-org/BMAD-METHOD/issues/1002)
- Tessl: [spec format](https://tessl.io/registry/tessl-labs/spec-driven-development/files/spec-format.md), [styleguide](https://tessl.io/registry/tessl-labs/spec-driven-development/files/spec-styleguide.md), [launch post](https://tessl.io/blog/tessl-launches-spec-driven-framework-and-registry/)
- Cucumber: [MARKDOWN_WITH_GHERKIN](https://github.com/cucumber/gherkin/blob/main/MARKDOWN_WITH_GHERKIN.md)
- Gauge: [writing specifications](https://docs.gauge.org/writing-specifications)
- Concordion: [Markdown grammar](https://concordion.github.io/concordion/latest/spec/specificationType/markdown/MarkdownGrammar.html), [instrumenting](https://concordion.org/instrumenting/java/markdown/)
- specdown: [syntax](https://corca-ai.github.io/specdown/syntax.html), [internals](https://corca-ai.github.io/specdown/internals.html)
- Markdoc, MDX, remark: [Redocly: evaluating Markdoc](https://redocly.com/learn/markdoc/evaluating-markdoc), [Markdoc FAQ](https://markdoc-7xakomu66.vercelapp.stripe.dev/docs/faq), [remark-directive](https://www.npmjs.com/package/remark-directive), [remark-lint-frontmatter-schema](https://npmjs.com/package/remark-lint-frontmatter-schema)
- StrictDoc and sphinx-needs: [StrictDoc user guide](https://strictdoc.readthedocs.io/en/latest/strictdoc_01_user_guide.html), [sphinx-needs notes](https://mess.readthedocs.io/en/latest/SystemEngineering/RequirementsTraceability/notes/index.html)
- Markdown schema tools: [mdschema](https://github.com/jackchuka/mdschema), [mdsmith](https://pkg.go.dev/github.com/jeduden/mdsmith/internal/schema), [outlint-core](https://docs.rs/outlint-core), [rumdl MD043](https://docs.rs/crate/rumdl/0.2.4/source/docs/md043.md), [mdvalidate](https://docs.rs/crate/mdvalidate/0.2.5), [mdvalidator](https://github.com/gitzain/mdvalidator), [markschema](https://www.producthunt.com/p/markschema/markschema), [@loopstack/markdown-parser](https://npmjs.com/package/@loopstack/markdown-parser), [md-to-data](https://pypi.org/project/markdown-to-data)
- Other: [TradeMe spec-check](https://github.com/TradeMe/spec-check)
