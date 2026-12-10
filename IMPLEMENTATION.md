# Implementation plan

The plan agreed on 2026-12-08. Why each decision was made: [DESIGN.md](DESIGN.md) ("Decided"). The target format:
[examples/features/](examples/features/) (`samples/features/` until 2026-12-10; the records before phase 6 use that
name).

Work through the phases in order. A phase is done only when the definition of done (section 7.5) and its own exit checks pass. Decisions marked
**proposed** are a starting point: the user confirms or changes them in phase 2, and the outcome is recorded here.

## 1. What the library guarantees

1. **G1 Plain Markdown.** Documents are GFM with no extra syntax. Nothing is added to a document for the machine's sake.
2. **G2 Full coverage.** In a structured region, every AST node maps to a schema field or yields an error with a line and
   column. Nothing is skipped silently. The one declared exception: HTML comments (proposed, see the matrix).
3. **G3 No text scraping.** Values come only from AST nodes. A text node or code span is compared whole (exact match or an
   anchored pattern on its whole content), never split or searched. Text matching is allowed only to build a fix
   suggestion, and a suggestion counts only after the edited document re-parses cleanly.
4. **G4 Determinism.** The same bytes and schema always give the same value and the same errors, sorted by offset.
5. **G5 Lens laws** for the edit API, proven by property tests:
   - GetPut: writing back an unchanged value changes zero bytes.
   - PutGet: after `set(path, v)`, reading `path` gives `v`, and every other path reads as before.
6. **G6 Every error is actionable.** Each one has a stable code, a location, what was expected, what was found, and a
   concrete fix when one can be computed.

## 2. Packaging

- One npm package (working name `typed-markdown`, CLI `tmd`; npm name availability not checked yet).
- ESM JavaScript, JSDoc types, `.d.ts` generated with `tsc` as a dev dependency. Node 20+.
- **Zero runtime dependencies.** The Markdown parser is bundled in.
- Build outputs:
  - `dist/typed-markdown.mjs`: library and parser in one file, for vendoring.
  - `dist/cli.mjs`: the `tmd` CLI with the library and the project layer; it imports only `node:` built-ins.
  - `dist/types/`: the declarations, with mdast's types bundled in `dist/types/vendor/`.
  - The npm package runs `src/` itself (see "Packaging before phase 6" in section 8); the two bundles ship for
    vendoring.
- The agent side ships in the same package: a generic `SKILL.md`, a Claude Code plugin (skill + check hook) and
  example schemas.
- Consumers either import the library and pass schemas in code (a tool that owns its format)
  or write `typed-markdown.config.js` and use the CLI (a project that owns its format).

### Repository layout

```
src/
  source.js        L0: bytes → text, BOM/line endings/suspicious characters, offset map
  parse.js         L1: wraps the bundled parser, returns mdast with offsets
  vendor/          parser bundle entry (built by scripts/bundle-parser.mjs)
  schema/          L3: combinators (doc, section, heading, fields, token, …)
  read.js          L2: region walk + consumption ledger → { value, errors }
  diagnostics.js   L4: error objects, codes, suggestions, rendering (human + JSON)
  print.js         canonical printer (fmt, template, example)
  edit.js          L6: get/set as range edits, re-parse check
  card.js          L5: format card for LLMs
  project.js       L7: config loading, file → schema matching, cross-document refs (the only module using node:fs)
  cli.js           tmd: run(argv, io) → exit code
  bin.js           the executable: run() on process.argv
agent/
  SKILL.md         generic: card → write → check → fix
  claude-plugin/   plugin.json, skills/, hooks/hooks.json (PostToolUse → tmd hook)
examples/          schemas + documents: adr, rfc, runbook, features (plan, spec, tasks, progress)
test/
  fixtures/        <area>/<ID>-<name>.md + .expected.json (matrix rows, regressions); real/ (examples);
                   combinators/ (C-<combinator>, rules no matrix row covers); schemas/
  laws/            property tests (7.3) and the totality fuzz
  meta/            traceability and error-catalogue tests
  projects/        project fixtures: <name>/typed-markdown.config.js, documents, expected.json
  cli/             tmd end to end (spawns src/bin.js)
  dist/            the built bundle in an empty directory
  agent/           SKILL.md commands and the plugin hook
  eval/            LLM evaluation harness (phase 7)
  mutants.json     planted bugs and the test that must catch each
scripts/           bundle-parser.mjs, build.mjs, mutate.mjs
```

## 3. Parser

**Proposed:** `mdast-util-from-markdown` + `micromark-extension-gfm` + `mdast-util-gfm`, bundled with esbuild into the
dist file. These are CommonMark-conformant, MIT-licensed, and give `position.start/end.offset` on every node. Do not
write our own parser; CommonMark conformance is where most Markdown edge cases live.

Spike in phase 1, before committing to it:

- Offsets are exact for headings, list items, strong, inline code, paragraphs and tables, with CRLF input.
- Table rows: GFM pads or drops cells when a row's cell count differs from the header. Confirm that the source still
  lets us count cells, so we can raise an error instead.
- Bundle size and the license files to ship.

If the spike fails, stop and discuss alternatives (markdown-it tokens, or a different mdast builder) before going on.

## 4. Public API (draft)

```js
read(source, schema, opts?)      // → { value, errors }   source: string | Uint8Array
check(source, schema, opts?)     // → errors
print(schema, value)             // → string, the canonical document of a value; verified by re-reading
format(source, schema)           // → string, canonical form; throws if the document has errors
get(source, schema, path)        // → value at path, e.g. 'Acceptance criteria[AC-02].Tests'
set(source, schema, path, value) // → { text, edits }; re-reads and verifies PutGet before returning
template(schema)                 // → empty document with placeholders, valid apart from required-value errors
example(schema)                  // → document built from the schema's example values; must read with zero errors
card(schema, { name }?)          // → format card for an LLM: rules + the example
checkProject(config, root, { files }?) // → errors across all matched files, including cross-document refs
```

The project layer is a second entry, `typed-markdown/project` (`checkProject`, `loadConfig`, `findConfig`,
`normalizeConfig`, `projectFiles`, `listFiles`, `globToRegExp`, `ConfigError`), so the core stays free of imports.

**Error object:**

```js
{
  code: 'unknown-field',                  // stable, documented in docs/errors.md
  file: 'docs/features/x/spec.md',
  range: { start: { line, column, offset }, end: { … } },
  path: 'Acceptance criteria[AC-02]',     // schema path, when known
  message: 'unknown field "Test". Did you mean "Tests"?',
  expected: '**Tests:**', found: '**Test:**',
  fix: { range, replacement },            // optional; always verified by re-parse
}
```

**CLI:** `tmd check [files] [--json]`, `tmd fmt [--check] [files]`, `tmd card <file|schema>`,
`tmd template <schema>`, `tmd example <schema>`, `tmd get <file> <path>`, `tmd set <file> <path> <json>`,
`tmd init`, and `--config <file>` for every command. Exit codes: 0 clean, 1 document errors, 2 usage or config error.

## 5. Combinators (v1, closed set)

| Combinator | Matches | Value |
|---|---|---|
| `doc({ title, intro?, sections })` | the whole file | object |
| `heading(depth, { … })` | one heading; children in order: `token()` then `text()` | object |
| `section({ heading, fields?, body?, check?, example? })` | heading + content up to the next heading of the same or lower depth | object |
| `sections({ 'Name': schema, … })` | named `##` sections, exact titles, schema order | object |
| `repeat(section, { min?, max? })` | consecutive sections of one kind; ids unique | array (also addressable by id) |
| `fields({ Label: schema, … })` | a bullet list of `**Label:** value` items | object keyed by label |
| `token({ pattern? })` | exactly one inline code span | string |
| `tokens({ min?, max? })` | code spans separated by exactly `, ` | string[] |
| `oneOf([...])` | a token from a fixed set | string |
| `command()`, `path({ exists?, relativeTo? })`, `paths(...)` | tokens with extra checks; `relativeTo` is `'root'` (default) or `'file'` | string / string[] |
| `ref(docKind, { field?, scope? })`, `refs(...)` | tokens that must equal an entry id in a document of another kind (or the same); `scope` is `'project'` (default) or `'directory'` | string / string[] |
| `text()` | inline content (a title, a short value) | `{ md, plain }` |
| `prose()` | any block content (a free region) | `{ md }` |
| `list(item, { min? })` | a bullet list, each item read by `item` | array |
| `checklist(item)` | a task list (`- [ ]` / `- [x]`), item may have nested fields | array of `{ done, … }` |
| `inline({ key: schema, … })` | a field value or list item made of a `token()` then a `text()`, like a heading | object |
| `steps(keywords)` | paragraphs that each start with a strong keyword | `[keyword, text][]` |
| `table({ Column: schema, … })` | a GFM table with exactly these headers | array of row objects |
| `code({ lang? })` | one fenced code block; `lang` must match when given | `{ lang, code }` |

Modifiers: `.optional()`, `.none()` (allows `—` as an explicit empty value). Each combinator implements four
operations from one definition: `read`, `print`, `describe` (for the card) and `locate` (for edits).

## 6. Edge-case matrix (proposed decisions)

Phase 2 turns every row into fixtures for both sides (7.2). Confirmed by the user on 2026-12-08, with the changes
to M-20, M-21, M-26 and M-28 and the new row M-34 recorded in the phase 2 record. M-35 was added and confirmed in phase 3 (2026-12-08). "fix" means the error carries a computed fix.

| ID | Case | Decision |
|---|---|---|
| M-01 | UTF-8 BOM | accept, strip; edits keep it |
| M-02 | CRLF or mixed line endings | accept; edits use the file's dominant style |
| M-03 | NBSP or zero-width character in a label, token or heading | error + fix |
| M-04 | Setext heading where a structured heading is expected | error + fix (ATX) |
| M-05 | ATX closing `#`s | accept; fmt removes |
| M-06 | Heading inside a fence, HTML block, comment, blockquote or list | not a heading (AST); in a structured region it is an unexpected node → error |
| M-07 | Wrong heading depth | error + fix |
| M-08 | `` ### AC-01: Title `` (id not a code span) | error + fix |
| M-09 | Content between the title and the first section | error unless `intro` is declared |
| M-10 | Unknown, missing, duplicate or out-of-order `##` section | error (fix for a near-miss name) |
| M-11 | `**Key**:`, `Key:`, `*Key:*` | error + fix to `**Key:**` |
| M-12 | `__Key:__` | accept (same AST); fmt normalises to `**` |
| M-13 | Label differs in case or number (`Test` / `Tests`) | error + "did you mean" |
| M-14 | Unknown label | error; suggestion when edit distance ≤ 2 |
| M-15 | Duplicate label | error |
| M-16 | Fields in a different order than the schema | accept; fmt reorders |
| M-17 | Empty value | error unless the field is optional and absent; `—` only with `.none()` |
| M-18 | Token value with extra text around the code span | error |
| M-19 | Empty code span | error |
| M-20 | Token list separator other than `, ` or `,` + line break, trailing comma | error + fix; `,` + line break is accepted, fmt joins the line |
| M-21 | A second bullet list right after a fields list (merges into one list in CommonMark, even across a blank line) | error that says why; no fix (a different marker would be undone by fmt, M-22) |
| M-22 | `*` or `+` bullet markers | accept; fmt uses `-` |
| M-23 | Ordered list where a bullet list is expected | error |
| M-24 | Loose vs tight list | accept |
| M-25 | Lazy continuation line | read as the AST does; any text that ends up in a token value → error |
| M-26 | Indented code block in a structured region | error, also where `code()` is expected; fix to a fence where `code()` is expected |
| M-27 | Two steps on consecutive lines (one paragraph, softbreak before a strong keyword) | error + fix (blank line) |
| M-28 | HTML comment | accept as a block of its own anywhere, no value (templates use them); text after `-->` on the same line → error; a comment inside a field value → error |
| M-29 | Other raw HTML, footnotes, link reference definitions in a structured region | error |
| M-30 | Table row with a different cell count than the header | error |
| M-31 | Duplicate id in a `repeat` | error |
| M-32 | Gaps or unsorted ids in a `repeat` | accept |
| M-33 | Content in a free region (`prose()`) | accept anything |
| M-34 | Unclosed fence or HTML comment in a structured region (it swallows the rest of the file) | error |
| M-35 | U+FFFD in the text (invalid UTF-8 bytes, or a replacement character already there; a string input cannot tell them apart) | error anywhere in the file, `prose()` included; no fix; a run of consecutive U+FFFD is one error; `set` and `format` refuse such a file |

## 7. Tests and definition of done

The tests are the specification. They are written before the code they test, and every phase's exit is a list of
checks that each pass or fail; there is no "mostly done".

### 7.1 Rules for every test

1. **Expected values are written by hand** from the rule in this document (guarantees, combinators, matrix), never
   pasted from the library's output. A fixture's expected file is written before the code that reads it exists.
2. **A failing test is a question.** Before changing a test, show that the test is wrong (the rule says otherwise, or
   a parser quirk reproduced in isolation). Record the reason in the commit message.
3. **Assertions are exact.** Values are deep-equal; error lists are compared as whole lists (no missing and no extra
   errors), not with "contains".
4. **Every test traces to a rule:** a guarantee (G1–G6, section 1), a matrix row (M-xx), a regression (R-xx), a
   combinator, an API function or a CLI command. The trace is in the test or fixture name.
5. **Tests are independent and deterministic:** no shared state, no network, no clock. Random generators take a seed,
   CI runs fixed seeds, and every failure prints the seed that reproduces it.

### 7.2 Test suites

| Suite | Location | What it proves |
|---|---|---|
| **Fixtures** | `test/fixtures/<area>/<ID>-<name>.md` + `.expected.json` | One rule each. The expected file holds either `value` (exact) or `errors`: for each error `code`, `path`, `start` and `end` line/column, and `fix.replacement` when the rule says "fix". Message text is not asserted here. |
| **Matrix pairs** | fixtures | Every matrix row has both sides: the deviant input (error, or accepted with its exact value) and the canonical input (zero errors, same value). |
| **Fix verification** | generated from fixtures | For every expected error with a fix: apply the fix, re-read, the error is gone and no new error appears. |
| **Regressions** | `test/fixtures/regressions/` | R-01 `- Tests:` read as `Test`; R-02 `#` cutting a value short; R-03 headings in fences or HTML comments read as ACs; R-04 misspelt `- Depends:` dropped. Each must produce the error the rules require. |
| **Real documents** | `examples/` | Each document reads with zero errors and a hand-written expected value. |
| **Laws** | `test/laws/` | Property tests over generated documents (7.3). |
| **Totality fuzz** | `test/laws/total.test.js` | `read` never throws on arbitrary input (random bytes, invalid UTF-8, mutated valid documents); errors are sorted by offset and every range lies inside the file. |
| **Error catalogue** | `test/meta/errors.test.js` | Every error code raised in `src/` is documented in `docs/errors.md` with an example and appears in at least one fixture; every documented code is raised somewhere. |
| **Traceability** | `test/meta/trace.test.js` | Every matrix row M-xx and regression R-xx has its fixtures; every fixture names an existing row. |
| **CLI** | `test/cli/` | Spawns `tmd`: exact exit codes, exact `--json` output, human output has `file:line:column` for every error. |
| **Package** | `test/dist/` | Copies `dist/typed-markdown.mjs` into an empty temp directory with no `node_modules`, imports it, and runs the fixture suite against it. `package.json` has no `dependencies`. |
| **Agent side** | `test/agent/` | Every `tmd` command named in `SKILL.md` exists; the hook script, fed a recorded PostToolUse payload, runs the check only for matched files and reports errors in the hook's output format. |
| **Mutation** | `test/mutants.json` + `scripts/mutate.mjs` (7.4) | The suites catch real bugs. |

### 7.3 Laws (property tests)

The generator builds random valid documents and values for a schema, and must reach every combinator and every
"accept" variant in the matrix (BOM, CRLF, `*`/`+` markers, `__` strong, closing `#`s, loose lists, HTML comments,
non-ASCII text). A meta-test fails if a generated corpus misses any of them, so no law can pass vacuously.

| Law | Statement |
|---|---|
| L1 GetPut | `set(doc, p, get(doc, p))` changes zero bytes, for every path `p`. |
| L2 PutGet | after `set(doc, p, v)`, `get(p)` equals `v` and every other path reads as before. |
| L3 Locality | bytes outside the node range that `set` replaced are identical, including line endings. |
| L4 Coverage | inserting a random block or inline node into a structured region of a valid document gives at least one error whose range covers the inserted node. This is guarantee G2 as a property. |
| L5 Format idempotent | `format(format(d)) === format(d)`. |
| L6 Format preserves value | `read(format(d)).value` deep-equals `read(d).value`. |
| L7 Line-ending invariance | the LF and CRLF versions of a document read to the same value and the same error codes and lines. |
| L8 Determinism | reading the same input twice gives deep-equal results. |
| L9 Example and template | `example(s)` reads with zero errors; `template(s)` gives only required-value errors, for every example schema. |

Each law runs at least 1000 generated documents per CI run with fixed seeds, plus a run with a fresh seed that is
printed.

### 7.4 Mutation check

- `test/mutants.json` lists planted bugs: file, the exact text to replace, the replacement, and the test expected to
  fail. `scripts/mutate.mjs` applies each one, runs the suite, checks that the named test fails, and restores the
  file. It runs in CI.
- Every module with logic (`source`, `read`, each combinator, `diagnostics`, `print`, `edit`, `project`, `cli`) has
  mutants from each class that its code contains: an operator or boundary, a return forced to a constant or empty, a
  deleted statement or call, a condition forced to true or false.
- A mutant that survives is a gap: add the test that kills it, or record in `mutants.json` why it is equivalent
  (no behaviour can tell it apart).

### 7.5 Definition of done (every phase)

A phase is done when all of these hold. The phase report in the commit or PR lists each one with its result.

1. `npm test` passes: every suite that exists by then, including `test/dist/` from phase 1 on.
2. `npx tsc --noEmit` on the JSDoc types passes.
3. `node scripts/mutate.mjs` passes: every mutant for the phase's modules is killed or documented as equivalent.
4. Coverage from `node --test --experimental-test-coverage`: every uncovered line or branch in `src/` is listed in the
   phase report with a reason. No unexplained gaps.
5. Traceability and error-catalogue meta-tests pass.
6. No test was weakened or deleted without the reason in a commit message (7.1, rule 2).
7. The report states what is not tested and which fixtures were invented rather than taken from real documents.
8. Decisions taken during the phase are recorded in this file.

## 8. Phases

Each phase lists its own exit checks on top of 7.5.

### Phase 1: skeleton and parser spike

- `package.json`, build scripts, `node:test`, `src/source.js`, `src/parse.js`, `test/dist/` harness,
  `scripts/mutate.mjs`.
- Exit:
  - For headings, list items, strong, inline code, paragraphs, tables, HTML comments and fences, a test asserts that
    the source slice at the node's offsets equals a hand-written string, for LF and CRLF input.
  - A test shows whether a table row's real cell count can be recovered when it differs from the header. If it can't,
    stop and discuss before phase 2.
  - `parse` passes the totality fuzz (never throws).
  - Bundle size and shipped license files recorded here.

#### Phase 1 record (2026-12-08)

Parser accepted: `mdast-util-from-markdown` 2.1.0, `micromark-extension-gfm` 3.0.0, `mdast-util-gfm` 3.1.0, pinned
exactly as dev dependencies. `scripts/bundle-parser.mjs` bundles them (esbuild 0.28.2) into `src/vendor/mdast.js`,
which is checked in, so `src/` runs with no `node_modules`.

- **Bundle size:** `src/vendor/mdast.js` 250,154 bytes; `dist/typed-markdown.mjs` 250,118 bytes, 50,925 gzipped
  (`gzip -9`). Most of it is the HTML named-entity table that CommonMark requires.
- **Licenses:** 41 packages end up in the bundle, all MIT. Their license texts are generated into
  `src/vendor/LICENSES.md` and copied to `dist/LICENSES.md`.
- **Offsets:** exact for headings, list items, strong, inline code, paragraphs, tables, table rows, HTML comments and
  fences, for LF, CRLF and BOM + CRLF input (`test/cases/parse.cases.js`). Offsets and columns count UTF-16 code
  units.
- **Table cell counts:** recoverable. mdast keeps a row's real cells: `| 1 |` under a two-column header gives one
  cell, `| 1 | 2 | 3 |` gives three. M-30 can be an AST check.
- **Totality fuzz:** `decode` + `parse` never threw on 3000 documents per run (random bytes, Markdown-heavy random
  text, mutated `samples/`), plus a fresh seed per run; also run by hand for seeds 100–300. The fuzz also checks that
  every position is in range, agrees with our offset map, that inline code and strong slices start and end with their
  delimiters, and that children lie inside their parent without overlapping.

Decisions taken (the fuzz found each problem; each has a test):

1. **Post-parse transforms are dropped.** The only one, the GFM autolink-literal transform, rewrites text by regex
   and creates `link` nodes without positions (`www.`). Autolink literals the tokenizer recognises still become
   positioned links (`www.example.com`, `https://a.b/c`).
2. **Line and column come from our own offset map** (`source.js`), not from the parser. The parser's are wrong after
   a task checkbox followed by a line ending (`- [x]\nb`). Only offsets are taken from the parser.
3. **A second U+FEFF.** `decode` strips the BOM; micromark then skips one more leading U+FEFF and counts offsets
   from after it. `parse` shifts positions back onto the text.
4. **Block ranges are normalised.** When an unclosed fence or HTML comment inside a container is closed by the end of
   the container, micromark lets the block run into the next sibling (`1. ```\n1.` gave the first item 0..9, past
   the second item's start at 7) or keep the next line's container prefix (`- ```\n  - c`). `parse` clamps every
   node to its parent's end and its next sibling's start, and cuts trailing lines that hold only a container prefix
   from block ranges. A blockquote keeps its own trailing `>` lines; inline nodes are not trimmed.

Layout additions: unit tests live in `test/unit/`; suites shared by `test/unit` and `test/dist` live in
`test/cases/`. `npm test` builds `dist/` first. `scripts/mutate.mjs` gives each mutant 60 s; a timeout (an endless
loop) counts as caught. `dist/cli.mjs` and `dist/index.d.ts` are not built yet (phases 5 and 8).

For phase 2 review (not decided): an unclosed fence or HTML comment in a structured region is probably an author
mistake, but the AST does not mark it as unclosed. Whether to detect it, and how without scraping text, is a
candidate matrix row.

Definition of done (7.5) for phase 1:

1. `npm test`: 100 tests pass, including `test/dist/` against the bundle copied into an empty directory.
2. `npx tsc --noEmit` passes (TypeScript 7.0.2, `checkJs`, `strict`).
3. `node scripts/mutate.mjs`: 43 mutants for `source.js` and `parse.js`, all killed except two recorded as equivalent
   (each a guard that keeps `end >= start`; the fuzz passes with them applied for seeds 1–60).
4. Coverage of `src/source.js` and `src/parse.js`: 100% lines, branches and functions. `src/index.js` only
   re-exports; it runs through `test/dist/`.
5. Traceability and error-catalogue meta-tests: not applicable yet; they start in phase 2.
6. No test was weakened or deleted.
7. Not tested: `scripts/bundle-parser.mjs` and `scripts/build.mjs` themselves (their output is tested through
   `test/dist/`); line-ending invariance of whole reads (L7, phase 3). Invented inputs: every test input in phase 1
   is invented apart from the `samples/` documents the fuzz mutates.
8. Decisions above. The npm name `typed-markdown` is unclaimed (`npm view` gave 404 on 2026-12-08).

### Phase 2: matrix and fixtures

- Write every fixture from 7.2 for the matrix, the regressions and the real documents, plus the traceability and
  catalogue meta-tests. Write `docs/errors.md` with the codes the fixtures use.
- Exit:
  - **The user has confirmed every matrix decision** (section 6). Rows changed in review are updated here first.
  - Traceability meta-test passes: every M-xx and R-xx has fixtures, both sides for every row.
  - The fixture suite runs and every fixture fails because the reader is missing, not because of a broken fixture.

#### Phase 2 record (2026-12-08)

**Matrix confirmed** by the user, with five changes now in section 6 and 5: M-20 also accepts `,` + line break
(wrapped lists); M-21 has no fix (a blank line does not split the lists, and another marker would be undone by fmt);
M-26 rejects indented code everywhere, fixing it to a fence where `code()` is expected; M-28 accepts a comment only
as a block of its own (text after `-->` on its line, and a comment inside a field value, are errors); new row M-34,
an unclosed fence or comment in a structured region. `code({ lang? })` is added to the combinators.

**Fixtures:** 101 in `test/fixtures/<area>/` (34 matrix rows, both sides each, and R-01 to R-04) and 4 real-document
fixtures in `test/fixtures/real/` that name their file in `samples/`. Each `.expected.json` holds `side`
(`deviant` or `canonical`), `schema`, and either `value` or `errors`. Fixture schemas live in
`test/fixtures/schemas/` as `export default (c) => c.doc(…)`, so they load before the combinators exist.
`test/cases/fixtures.cases.js` runs them against `src/` and against the bundle; until `read` exists every read and
fix-verification test is `todo` and fails on its first assertion, "no reader" (250 todo tests, all with that
message). `test/meta/fixtures.test.js` checks the fixture files alone: shape, ranges inside the file, errors sorted,
schemas built only from the closed combinator set.

**Meta-tests:** `test/meta/trace.test.js` (matrix rows are read from section 6, regressions from 7.2) and
`test/meta/errors.test.js` against the new `docs/errors.md` (28 codes). The "every code raised in `src/` is
documented" check is `todo` until the reader exists: `src/source.js` raises `invalid-utf8`, which has no matrix row
yet; phase 3 decides how it surfaces and adds the row with the user.

Decisions taken (API details the fixtures needed; phase 3 implements them):

1. **Values are flat.** A section's value merges its heading parts, its field labels and `body`; a document's value
   merges `title`, `intro`, `body` and its named sections. So `Acceptance criteria[AC-02].Tests` is a plain property
   path. An optional part that is absent is left out; `—` under `.none()` is `null`.
2. **Value shapes:** `text()` → `{ md, plain }`, where `md` is the source slice with line endings as `\n` and
   `plain` the text with code spans unwrapped; `prose()` → `{ md }`, comments included; `steps()` →
   `[keyword, text][]`; `checklist()` items → `{ done, …parts, …fields }`; `code()` → `{ lang, code }`.
3. **Exactly one space** separates a label, a keyword or a heading token from what follows; it is not part of the
   value.
4. **New in the combinator set:** `inline({ … })` for a field value or list item made of a token and a text (as in
   `` **State:** `in-progress` AC-01 passes ``), and `text({ pattern })` for a text compared whole against an
   anchored pattern (the progress date heading). `doc()` also takes `body` (content that is not named `##` sections,
   such as tasks.md's checklist), and `intro: text()` means exactly one paragraph.
5. **Error ranges** use mdast's convention (end is just after the last character). Errors about something missing
   have an empty range at the end of the region where it belongs. A fix replaces the error's range unless it gives
   its own (only `steps-merged` does).
6. **Paths:** the innermost region the reader identified; repeated items by id (`Entries[E-01]`); the root is `""`.
7. **One error per cause.** A node with an error is not checked further, and a near-miss name with a fix stands in
   for the name it suggests (no extra `missing-*` error).

Definition of done (7.5) for phase 2:

1. `npm test`: 508 tests, 257 pass, 0 fail, 251 todo (250 read and fix-verification tests waiting for the reader,
   1 catalogue check of `src/`).
2. `npx tsc --noEmit` passes.
3. `node scripts/mutate.mjs`: 49 mutants, 0 survived. Phase 2 adds no `src/` module; the 6 new mutants break a
   fixture, a schema or the catalogue and are each caught by the meta-tests.
4. Coverage of `src/`: 100% lines, branches and functions (unchanged; phase 2 adds tests only).
5. Traceability passes; the catalogue passes except the `todo` above.
6. No test was weakened or deleted.
7. Not tested: whether the fixtures' values and ranges are right can only be shown by the reader; they were chosen by
   hand from the rules, and a scratch script only turned the chosen source text into line and column numbers.
   Every fixture except the four real documents is invented.
8. Found and fixed on the way: `.gitignore`'s `dist/` also ignored `test/dist/`, so the phase 1 package suite was
   never committed. It is now `/dist/`.

### Phase 3: reader

- Combinators, region walk, consumption ledger, diagnostics, suggestions, cross-field `check`.
- Exit:
  - All fixtures, fix-verification, regression and real-document tests pass.
  - Laws L4, L7, L8 and the totality fuzz pass for `read`.
  - Error catalogue meta-test passes.

#### Phase 3 record (2026-12-08)

**M-35 confirmed** by the user: U+FFFD is an error anywhere in the file, `prose()` included; no fix; a run of
consecutive U+FFFD is one error; `set` and `format` will refuse such a file (phase 4). Fixtures: 3 in
`test/fixtures/source/`, one with real invalid bytes.

**Code layout.** `src/read.js` holds the shared machinery: the context (errors, regions with their paths, U+FFFD
runs, suspicious characters), the `Ledger` (the consumption ledger: a region reader takes every node it reads or
reports, and `close` reports the rest as `unexpected-node`), comment and fence classification, and `read`/`check`.
`src/diagnostics.js` holds edit distance, suggestions and the error order. The combinators live in `src/schema/`
(`core.js`, `values.js` for inline content, `blocks.js` for block regions, `structure.js` for doc, sections,
heading, section, repeat). Each carries its reader: `readSpan` for inline content, `readRegion` for blocks;
`print`, `describe` and `locate` come with phase 4.

**New error codes** (documented in `docs/errors.md`): `spacing`, `missing-token`, `pattern-mismatch`,
`invalid-choice`, `item-count`, `step-keyword`, `task-format`, `table-header`, `code-lang`, `check-failed`.
`missing-section` also covers a missing `# Title` (path `title`) and a missing required intro (path `intro`);
`empty-value` also covers a required section, body, step, list item or table cell with nothing in it.

**Combinator fixtures.** Codes that no matrix row covers are tested by fixtures in `test/fixtures/combinators/`,
named `C-<combinator>-<case>` (15 fixtures, new fixture schema `checks.js`). The traceability meta-test accepts an
id there when it names a combinator of the closed set (rule 4 of 7.1: a test may trace to a combinator).

Decisions taken (each has a fixture or a test in `test/cases/read.cases.js`):

1. **Names with suspicious characters** are matched as their fix would leave them (a space-like character becomes a
   space, an invisible one is removed, then trimmed); only `suspicious-char` is raised, and the value is left out.
2. **A near-miss with a fix stands in** (`label-format`, `unknown-field`, `unknown-section`): the content is read
   under the suggested name. Without a fix, the content is not checked: an unknown section's content and an unknown
   field's value raise nothing more.
3. **A section whose heading has an error** (`heading-token`, `duplicate-section`, `section-order`,
   `duplicate-id`) is skipped, but counts for `item-count`.
4. **Nothing is reported missing** (`missing-field`, `missing-section`, `item-count`, `empty-value`) in a region
   that an unclosed fence or comment swallowed, nor in any region around it. A field label or section heading
   holding U+FFFD suppresses the missing errors of its fields list or of the document's sections in the same way.
5. **Exactly one space** (phase 2, rule 3) is enforced with `spacing` after a label, a step keyword and a heading
   or inline token.
6. **A heading at the wrong depth** is recognised in two cases only: a `##` heading that the current section's
   repeat claims (its id token has a pattern, and the heading's first code span matches it; M-07), and a deeper
   heading whose title is a section name, outside `prose()`.
7. **`section({ check })`** gets the section's value and returns a message or a list of messages; it runs only when
   the section had no other error. Each message is a `check-failed` error on the heading.
8. **`read` input** is a string or a `Uint8Array`. `{ path }` (section 4) comes with the project layer in phase 5:
   `src/` must not import `node:fs`, because the bundle imports nothing.
9. **Line endings** in token and code values are `"\n"`, as in `md` and `plain` (found by the L7 law). `text()`'s
   `md` drops the indentation of continuation lines, which CommonMark does not count as content.
10. **A prose intro before a block body** (`doc({ intro: prose(), body: list(…) })`) takes the paragraphs before
    the first other block.
11. **L4 as a check.** Inserting a block (after a non-heading block that ends its region) or inline content (after a
    token value that ends its line) must give an error that overlaps the inserted text, or leave the document
    reading cleanly with a changed value (G2: a node "maps to a schema field or yields an error"; a bullet added to
    a list of texts is a new item). A node that lands in a free region does not count. Until the generator of 7.3
    exists (phase 4), the laws run on the fixtures and on mutated fixtures.
12. **Tooling.** `scripts/mutate.mjs`'s baseline counted a file in which no test matched as one test, so a mutant
    with a wrong test name could not fail. It now counts the tests whose name holds the mutant's `name`; three new
    mutants had a wrong fixture area in their name and were corrected. `rng` moved to `test/laws/rng.js` so the
    laws can share it.

Open: `token({ unique })` is accepted but not checked yet (unique within a document or across documents: to decide
with `ref()` in phase 5). `path({ exists })` and `ref()` are checked by the project layer (phase 5).

Definition of done (7.5) for phase 3:

1. `npm test`: 670 tests pass, 0 todo, including `test/dist/` against the bundle.
2. `npx tsc --noEmit` passes.
3. `node scripts/mutate.mjs`: 146 mutants (97 new for `diagnostics.js`, `read.js` and `schema/`), 0 survived.
4. Coverage of `src/`: lines 99.96%, branches 99.68%, functions 100%. Not covered, each unreachable with the
   parser's output: `describeNode`'s `default` in `read.js` (every block type a region can hold has its own case);
   `afterSpace`'s branch for content that is only spaces (CommonMark strips trailing spaces from paragraphs,
   headings and cells); `join`'s branch for the root path (no field or body region sits at the root).
5. Traceability and error-catalogue meta-tests pass; the catalogue test now finds codes raised as
   `ctx.error('<code>', …)`.
6. No test was weakened or deleted. Changed: the catalogue scan (finds more), the traceability test (accepts
   `C-` fixtures), the totality fuzz (also runs `read` against every fixture schema and mutates fixtures too).
7. Not tested: error message wording (only spot checks of `expected`, `found` and one message); `unique`, `exists`
   and `ref()` (not implemented). Invented: the 3 M-35 fixtures, the 15 combinator fixtures and every case in
   `test/cases/read.cases.js`.
8. Decisions above.

### Phase 4: writer side

- `print`, `format`, `template`, `example`, `card`, `get`, `set`, and the generator from 7.3.
- Exit:
  - Generator coverage meta-test passes.
  - Laws L1–L9 all pass.
  - `set` refuses (throws, writes nothing) when its result would not re-read cleanly; a test forces this case.
  - `card` output for each example schema contains its example document verbatim, and that document reads with zero
    errors.

#### Phase 4 record (2026-12-09)

**Canonical form** (approved by the user before the build). `format` normalises structure and leaves content alone:

- ATX headings, one space after the hashes, no closing hashes. Labels `**Key:**` (`__` becomes `**`), one space
  after. Bullets `-`. Tasks `[x]` lowercase.
- Fields in schema order; `repeat` entries and list items in source order, never sorted.
- Token lists on one line, separated by `, `. A token's fence is the shortest run of backticks not inside it,
  padded with a space when CommonMark would otherwise strip or merge one.
- Exactly one blank line between blocks, one final newline, no trailing spaces on structured lines. The BOM is kept;
  the file's dominant line ending is used (M-02).
- Structured lists are tight; steps are one paragraph each, with a blank line between them. Continuation lines are
  indented to the content column (2 after `- `, 3 after `1. `).
- Code fences use backticks, one more than the longest run inside, at least three; the info string is the language
  only; the code is verbatim.
- `text()` Markdown is kept as written (no rewrapping); `prose()` regions and comments are kept byte for byte.
- Tables are not column-aligned: `| a | b |`, delimiter `| --- |` with the alignment colons kept. This conflicts with
  Prettier's table alignment; a project that runs Prettier puts its typed documents in `.prettierignore`.

**API decisions.**

1. `print(schema, value)` is public: `example` and `format` are built on it, and it is the inverse `read` needs for
   tests. `card` takes `{ name }` for its title. Section 4 is updated.
2. The operations live in modules (`print.js`, `edit.js`, `card.js`) that walk the schema, not as combinator
   methods: the combinators stay readers only, and the writer reuses the reader's split helpers
   (`splitEntry`, `groupEntries`, `splitSections`, `splitDoc`, `introNodes`, now exported from `structure.js`) so
   both sides see the same layout.
3. `example` options: `token`, `command`, `path`, `ref`, `tokens`, `paths`, `text`, `prose`, `code` and `section`
   (one value or an array) take `{ example }`. Without one, a placeholder is used (`value`, `command`,
   `path/to/file`, `id`, `Text`, `Text.`); a token with a pattern and no example is a schema error, and so are
   repeat examples with equal ids. A field with `.none()` and no example prints `—`.
4. **Paths.** A key runs to the next `.` or `[`. In a repeat or checklist `[x]` is an id; in list, steps, table,
   tokens and paths it is an index from 0. `""` is the whole document. A key the schema does not have is a
   `TypeError`; `get` of a value that is absent gives `undefined`. `set` by index may change an item, append one
   right after the last, or remove one; an index past that is a `TypeError`. `set` with `undefined` removes.
5. `get`, `format` and `set` refuse a document with errors (M-35 included): they throw `DocumentError`, whose
   `errors` lists them. `set` also throws `DocumentError` when its result would have errors or would read back as
   a value other than the one asked for; nothing is returned then.
6. In values given to `set` and `print`, a string stands for `{ md }` (text and prose), so `set(…, 'Goal', 'x')`
   works; `plain` is derived on read.
7. `set` edits: a changed value replaces only its own span, in canonical form, in the file's line ending. Removed
   items take their lines with them; new items go after the previous kept item. An entry whose id changes in place
   (old id gone, new id new, same position) is patched where it is, not removed and re-added. When kept entries
   change order, the collection is rewritten in canonical form; if that would drop an HTML comment, `set` refuses.
   A removed fields list takes the comments just before it. `set` does not call `format`.
8. `template` writes every heading, the label of every required field, and a comment for every other region (the
   optional fields are listed in one comment). It reads with only `empty-value`, `missing-field`,
   `missing-section` and `item-count` errors (L9).
9. The card has four sections: title, Structure (from the schema), Rules (four, plus the em-dash rule when some
   field allows none), Example (the example document in a fence one longer than any backtick run in it).

**Generator** (`test/laws/gen.js`). It generates a value for any schema and renders it with variants (BOM, CRLF,
`*` and `+` bullets, `__` labels, closing hashes, loose lists, comments outside prose, non-ASCII, lazy and wrapped
continuations, reordered fields, `~~~` fences, `[X]`, table alignment, extra blank lines, `—`). The coverage
meta-test fails if a combinator or a variant is never used. New fixture schema `kitchen.js` covers the combinators
and options the other fixture schemas do not use. The reader laws (L4, L7, L8) now also run on 200 generated
documents.

**Bugs the generator found.**

- `parse.js`: after `- [ ]` followed by CRLF, mdast-util-gfm-task-list-item leaves a `"\n"` text node that LF input
  does not have, so the two line endings read differently (L7). The node is dropped; test in `parse.cases.js`.
- `set`: the continuation indent of an item was taken from the spaces after the bullet only; with a tab it was
  wrong and the new lines left the item. It is now the CommonMark content column (tabs to stops of 4).

**L4 domain.** A block put before the title (after comments that lead the file) takes the title's place: the
reader reports the title missing at the start of the file, or the original `#` heading as a second one. The error
is right but does not overlap the inserted block, so such spots are not counted. Fixture documents never start
with a comment, so this case only appeared with generated documents; no previously checked spot is dropped.

Definition of done (7.5) for phase 4:

1. `npm test`: 814 tests pass, 0 todo, including `test/dist/` (the writer suite also runs against the bundle).
   Laws L1–L9 pass on fixed seeds 1–4 and fresh seeds; seeds 20–75 were also run by hand with no failure.
2. `npx tsc --noEmit` passes.
3. `node scripts/mutate.mjs`: 166 mutants (20 new for `print.js`, `edit.js` and `card.js`), 0 survived.
4. Coverage of `src/`: lines 99.97%, branches 99.82%, functions 100%. `print.js`, `edit.js` and `card.js` are fully
   covered. The gaps are the three in `read.js` explained in the phase 3 record. Two unreachable branches found by
   coverage were removed: `template`'s self-check (L9 checks it) and an array guard in path resolution.
5. Meta-tests pass (traceability, catalogue, generator coverage).
6. No test was weakened or deleted. Changed: L4's domain (above); the reader laws' corpus (now with generated
   documents).
7. Not tested: the card's wording beyond one full expected card; `set` on documents larger than the fixtures.
   Invented: every case in `test/cases/write.cases.js` and the `kitchen` schema.
8. Decisions above.

### Phase 5: project and CLI

- Config loading, `match` globs, `ref()` and `path({ exists })` across documents, all `tmd` commands, `--json`.
- Exit:
  - CLI suite passes, including every exit code (0, 1, 2).
  - A dangling `ref`, a missing `path`, and a file matched by two schemas each give their documented error.
  - `tmd check` on `samples/` and `examples/` exits 0; on a copy with one planted error per code it reports exactly
    those errors.

#### Phase 5 record (2026-12-09)

**Design** (approved by the user before the build).

1. **Config.** `typed-markdown.config.js` (or `.mjs`, since 0.1.1); the project root is its directory, found from the working directory
   upwards or given with `--config`. The default export is `{ kinds: { <name>: { match, schema } } }` or a function
   that takes the combinators and returns it, so a config works with the bundled CLI and no `node_modules`. The kind
   name is what `ref()` names. An invalid config is a `ConfigError` (exit 2).
2. **Globs.** Our own matcher, relative to the root: `*` within a segment, `**` whole segments (none included), `?`
   one character; no braces, no negation; `match` may be an array. An absolute glob or one with empty, `.` or `..`
   segments is a config error. The file walk skips `node_modules` and every name that starts with `.`, and does not
   follow symbolic links.
3. **A file matched by two kinds** is `ambiguous-match`, a document error at the start of the file; it is not read.
4. **`ref(kind, { field, scope })` and the new `refs()`.** The ids are those of the entries of the repeat or
   checklist at `field` (a schema path) in the target kind's schema; without `field` the schema must have exactly
   one at the top. `scope: 'project'` (default) counts every document of the kind, `'directory'` those in the
   referring document's directory. A missing id is `dangling-ref`, with a fix when an id is at most two edits away.
   A target document that does not read cleanly (or is ambiguous) makes its ids unknown, and refs into it are not
   reported.
5. **`path({ exists, relativeTo })`**: `'root'` (default) or `'file'`. A path that does not exist, or leaves the
   project (absolute, a drive letter, above the root), is `missing-path`. Names are compared with their exact case,
   so the result does not depend on the file system.
6. **`token({ unique })` removed**: nothing used it; repeat and checklist ids are already unique (M-31).
7. **`read({ path })` dropped**: `src/project.js` is the only module that touches the file system, and it is a
   second entry (`typed-markdown/project`); the core bundle still imports nothing.
8. **CLI.** `check` reads every matched file (refs need their targets) and reports those the arguments name: all by
   default, the matched files under a directory, or a file some kind must match (else exit 2). Human output is
   `file:line:column code message` per error and a count; `--json` prints `{ "errors": [...] }` with the library's
   error objects. `fmt` writes in place and leaves a file with errors alone (exit 1); `--check` writes nothing and
   exits 1 when a file would change. `card`, `template` and `example` take a kind name or a matched file. `get`
   prints JSON, nothing for an absent value. `set` writes in place; a `DocumentError` prints its message and errors
   and exits 1; bad JSON or a bad path exits 2. `set` and `fmt` do not run the cross-document checks. `init` writes
   a config with one example kind and refuses to overwrite one. An unexpected exception is an internal error, exit
   2, so it is never mistaken for document errors.
9. **Samples.** The repository's own `typed-markdown.config.js` reads `samples/features/` with the fixture schemas.
   `Depends` in the plan is `refs('plan')`; `Covers` in tasks is `refs('spec', { scope: 'directory' })`, so
   `samples/features/orders/spec.md` was added (invented; consistent with the orders tasks and progress).
   The samples name test files that do not exist, so `Tests` has no `exists` there.

**Other decisions.**

- `ref` and `refs` values are recorded while reading (`ctx.links`: schema, value, range, path); the project layer
  checks them after every file is read. The reader itself stays single-file.
- The CLI cannot remove a value with `set`: JSON has no `undefined`, and `null` is the `—` of a `.none()` field.
- `examples/` arrives in phase 6, so the exit check "`tmd check` on `examples/` exits 0" moves to phase 6.
- Four codes cannot be planted in the samples, whose schemas have no table, code block or section check:
  `table-header`, `table-cells`, `code-lang`, `check-failed`. Their fixtures cover them; a test checks that every
  documented code is planted or on this list.

**Found after the build, fixed on 2026-12-09** (phase 1 code): the totality fuzz with fresh seed 1599522490 found a
parser range bug. In `[^1]: \n\n\t> \nx\n` micromark ends the footnote definition at offset 6 but puts its child, an
empty blockquote, at 9..9, outside its parent. Decided with the user: clamp, not drop. `parse` now clamps a node's
start to its parent's end (and its next sibling's start), as it already did for the end, so such a child is kept,
empty, at the parent's end. A parse case and the mutant `parse-child-start-unclamped` cover it; the seed passes.

Definition of done (7.5) for phase 5:

1. `npm test`: 939 tests, including the CLI suite three times (in-process, `src/bin.js` spawned, `dist/cli.mjs`
   spawned alone in an empty directory). All pass on the fixed seeds; one run's fresh seed hit the parser bug above (since fixed: 941 tests).
2. `npx tsc --noEmit` passes.
3. `node scripts/mutate.mjs`: 208 mutants (42 new for `project.js`, `cli.js` and the link recording in
   `values.js`), 0 survived.
4. Coverage of `src/`: lines 99.98%, branches 99.85%, functions 100%. `project.js` and `cli.js` are fully covered.
   The gaps are the three in `read.js` from the phase 3 record. `bin.js` (four lines) runs only in spawned
   processes, which coverage does not see; the spawned CLI suites exercise it. One of `edit.js`'s `whole` callbacks
   (a checklist whose tasks change order) was reached only by some generated documents, so coverage depended on the
   seed; a unit case now reaches it. Two unreachable branches were removed: the equal case of `listFiles`'s sort
   (paths are unique) and the exit of `findConfig`'s endless loop.
5. Meta-tests pass. The catalogue test also reads the project fixtures' codes and finds codes raised as
   `report('<code>', …)`.
6. No test was weakened or deleted. Changed: `COMBINATORS` and the generator know `refs`; the `kitchen` schema has a
   `refs` field; the `plan` and `tasks` fixture schemas use `refs` (same values) with examples.
7. Not tested: Windows path separators in CLI arguments; symbolic links (not followed); a config edited while one
   process runs (the CLI loads it once). Invented: the three project fixtures, `samples/features/orders/spec.md`,
   the planted edits and every CLI case.
8. Decisions above.

### Packaging before phase 6 (2026-12-09)

Decided with the user: the plugin uses the published npm package instead of carrying a copy of `dist/cli.mjs`, so
the package comes first. The parts of phase 8 that the package needs were done here; the user-facing parts that
depend on phase 6 and 7 (examples, agent side) come with a later release.

**Decisions.**

1. **The package runs `src/`.** `exports` maps `.` to `src/index.js` and `./project` to `src/project.js`, and `bin`
   is `src/bin.js`, so the library, the project layer and the CLI are one module graph with no duplicated code.
   The single-file bundles `dist/typed-markdown.mjs` and `dist/cli.mjs` ship for vendoring. `files` lists `src/`
   (without the parser bundle's build entry and its dev-only types), `dist/`, `docs/`, and `CHANGELOG.md`.
   Section 8's phase 8 list ("only `dist/`, `agent/`, `examples/`, docs, licenses") is changed accordingly.
2. **Types.** `tsc -p tsconfig.build.json` writes `dist/types/` in `npm run build`. The declarations name mdast's
   types (`parse` returns an mdast tree); the build copies `@types/mdast` and `@types/unist` into
   `dist/types/vendor/` with their licenses and points the imports there, so a consumer needs no `@types` package
   and passes `skipLibCheck: false`.
3. **`tmd hook`** (phase 6 design, approved): a Claude Code PostToolUse hook. It reads the payload on stdin and
   checks `tool_input.file_path` (relative to the payload's `cwd`) like `tmd check <file>`. The config is found from
   the file's directory upwards. No `file_path`, no config, or a file no kind matches (deleted files and
   directories included): exit 0, no output. Errors and config errors: stderr, exit 2 (Claude Code shows them to
   the model). Input that is not a payload: exit 1 (shown to the user only). Only the edited file's errors are
   reported; references from other files that the edit breaks (a renamed id) are not.
4. **README split.** The design document moved to `DESIGN.md`; `README.md` is the user guide npm shows. CLAUDE.md,
   CONTRIBUTING.md, RESEARCH.md and this file point to `DESIGN.md`.
5. **Version 0.1.0**, published to npm on 2026-12-09 with the user's approval; tag `v0.1.0`.

**Tests.** The CLI suite has seven `hook` cases (in-process, `src/bin.js`, `dist/cli.mjs`). `test/dist/pack.test.js`
packs the tarball, compares its file list with a hand-written one, installs it offline into an empty project, and
runs the installed `tmd check` and `tmd hook`, both entries, and `tsc` on a TypeScript consumer with no `@types`.
It also runs `npm pkg fix` on a copy of `package.json` and expects no change: `npm publish` (npm 11) dropped the
`bin` entry `./src/bin.js` as "invalid" while `npm pack` kept it, so the first publish attempt would have shipped no
`tmd`. The entry is now `src/bin.js`.
Mutants: 13 for `cmdHook`, all killed; two recorded as equivalent (the unmatched-file early return, which only saves
reading the project; stdin decoding of a multi-byte character split across chunks).

### 0.1.1: the config in a CommonJS package (2026-12-09)

**Found after the 0.1.0 publish**, installing the package into a new project: npm 11's `npm init -y` writes
`"type": "commonjs"`, so Node loads the `typed-markdown.config.js` that `tmd init` writes (ESM, `export default`) as
CommonJS and every command exits 2 with `Unexpected token 'export'`. Without a `"type"` field it loads, with a
`MODULE_TYPELESS_PACKAGE_JSON` warning on every run. The CLI suite missed it: its temporary directories have no
`package.json`.

**Fix** (asked for by the user). `findConfig` also finds `typed-markdown.config.mjs`, which Node reads as ESM whatever
the package's type; a directory with both names is a `ConfigError`. `tmd init` writes `.mjs` and refuses when either
name exists. `CONFIG_NAME` stays `typed-markdown.config.js`; `CONFIG_NAMES` lists both. New CLI cases: init in a
`"type": "commonjs"` package then `check` exits 0, init next to an existing `.js`, both names. Three new mutants,
all killed (227 in total).

### Phase 6: agent side and genericity

- `agent/SKILL.md`, `agent/claude-plugin/`, example schemas for ADR, RFC, runbook and spec-with-ACs.
- Exit:
  - Agent-side suite passes.
  - Every example schema was written with no change to `src/`. If one needed a change, it was discussed first and the
    decision is recorded here.
  - The plugin installs locally and, in a real Claude Code session, an edit that breaks a matched file shows the
    check's errors to the model. Recorded as a manual check with the date.

#### Phase 6 record (2026-12-10)

**Design** (approved by the user before the build).

1. **Layout.** `agent/SKILL.md` is the one source of the skill; `agent/claude-plugin/skills/typed-markdown/SKILL.md`
   is a byte-identical copy (a test fails when they differ). The plugin is `agent/claude-plugin/` with
   `.claude-plugin/plugin.json` and `hooks/hooks.json`; the repository root's `.claude-plugin/marketplace.json` lists
   it, so `claude plugin marketplace add ahmetatar/typed-markdown` installs it. `claude plugin validate` passes for
   both. `plugin.json`'s version is the package's (tested).
2. **Hook command:** `npx --yes typed-markdown@0.1 hook` after `Write|Edit|MultiEdit`, timeout 60 s. npx uses the
   project's own install when it satisfies the range, otherwise the package from npm. In a project with no config the
   hook exits 0 silently, but npx still starts on every edit, so the README tells users to install the plugin with
   `--scope project`. The range follows the package's minor version (tested).
3. **SKILL.md:** card → template → write → `tmd check` (applying `--json` fixes) → `tmd set` / `tmd get` for one
   value → `tmd fmt`. Rules: values in backticks; fix an error where it is, never by moving content into a free part,
   deleting required content or editing the schema or config unless asked; fix what the hook reports before going on.
4. **Examples** in `examples/<name>/`: `schema.js` (`export default (c) => doc(…)`, the config's function form) and
   documents. They ship in the package as starting points to copy; nothing is exported for them. The repository's
   config has a kind per example, so `tmd check` covers `examples/` (the exit check moved here from phase 5).
   - `adr`: title, `## Status` fields (`Status` choice, `Date`, `Deciders`, `Supersedes` / `Superseded by` paths
     relative to the file and checked for existence), then `Context`, `Decision`, `Consequences` prose. Two ADRs, one
     superseding the other.
   - `rfc`: `Summary`, `Details` fields (`Status`, `Authors`, `Created`, `Related` paths), `Motivation`, `Design`,
     `Alternatives` list, `Rollout` table, `Open questions` checklist.
   - `runbook`: intro paragraph, `Details` fields, `Symptoms` list, `Steps` as a repeat of `` ### `S1` `` sections
     with `Run` (command) and `Expect` fields and optional prose, `Rollback` (`sh` code), `Escalation` table.
   - The spec with acceptance criteria is `examples/features/` (below), not a schema of its own.

**One examples folder** (asked for by the user, 2026-12-10). `samples/features/` and `examples/` were two folders
for the same kind of thing, and the planned `spec-with-acs` example was a trimmed copy of the samples' spec. They are
now one: `samples/features/` moved to `examples/features/` with its documents unchanged, and its four schemas moved
from `test/fixtures/schemas/` to `examples/features/schemas/` (only the header comment and the JSDoc type changed).
`spec-with-acs` was dropped. So `examples/` holds `adr/`, `rfc/` and `runbook/` (a `schema.js` and documents each)
and `features/` (four kinds that refer to each other, the format's original samples). All of it ships in the
package. A schema module in `examples/` is named by its path without `.js` (`examples/adr/schema`,
`examples/features/schemas/spec`) in fixtures and in `schemaNames()`.

**Genericity.** All four schemas were written with no change to `src/`. Two limits shaped them, and neither was
worked around in `src/`: `doc()`'s title is `text()` only, so an ADR cannot be `` # `ADR-007` Title `` (its number
stays in the file name, as adr-tools does); and `ref()` only names entries of a repeat or checklist, so one ADR
names another by path (`path({ exists, relativeTo: 'file' })`), not by id.

**Tests.**

- `test/agent/agent.test.js`: SKILL.md's frontmatter; every `tmd` command it names exists in the CLI usage, and it
  names exactly card, check, fmt, get, set and template; its npx fallback names the package's minor version; its
  `tmd set` example works on an example ADR; the plugin copy is identical; `plugin.json`, `hooks.json` (the matcher
  takes Write, Edit and MultiEdit and not Read, Bash, NotebookEdit) and `marketplace.json`. The hook, fed recorded
  PostToolUse payloads in a copy of `examples/`: clean documents and an unmatched file exit 0 silently; a misspelt
  label and a superseded ADR that is gone each give their exact stderr and exit 2.
- Real documents: `D-adrmemory`, `D-adrpostgres`, `D-rfc`, `D-runbook`, with hand-written values; all passed on
  the first run (as did `D-acspec`, removed with `spec-with-acs`). The traceability test requires a fixture for
  every document in `examples/`.
- `schemaNames()` in `test/cases/fixtures.cases.js` lists the fixture schemas and every schema module in
  `examples/`, so the laws (L1–L9 and the generator), the totality fuzz, the card test and the schema
  meta-test run on the examples too.
- The planted-error project is a copy of `examples/`, so `table-header`, `table-cells` and `code-lang` are now
  planted (in the RFC and the runbook); only `check-failed` is left to its fixtures.
- `test/dist/pack.test.js`: the tarball holds `agent/` and `examples/`; an example schema copied out of the
  installed package checks its documents with the installed `tmd`.
- `tsconfig.json` checks `examples/` and the repository config; `paths` maps `typed-markdown` to `src/index.js`, so
  the examples' `typeof import('typed-markdown')` resolves without a built `dist/`.

**Manual check (2026-12-10).** In a new git repository holding `examples/adr/` and a config with the `adr` kind,
`claude -p --plugin-dir agent/claude-plugin` (Claude Code, model claude-opus-5-5) was asked to change `**Deciders:**`
to `**Decider:**` with one Edit and quote any hook feedback. The session listed the plugin and the skill
`typed-markdown:typed-markdown`; the hook ran through npx (the published 0.1.1), and the model quoted the feedback it
received: "PostToolUse:Edit hook blocking error from command … typed-markdown:
examples/adr/0002-store-orders-in-postgresql.md does not read cleanly against its schema /
examples/adr/0002-store-orders-in-postgresql.md:7:3 unknown-field unknown field "Decider". Did you mean "Deciders"? /
1 error in 1 file".

**Found on the way.** Coverage of a branch in `parseLabel` (`blocks.js`: a plain `Key:` label whose text node ends
at the colon) depended on the fresh seed: fixed seeds and seed 42 missed it, seed 99 reached it. Two read cases now
reach it and its neighbour deterministically (M-11: `- Owner:` right before a code span; a label written with a
character reference, which is not recognised as a label and has no fix).

Definition of done (7.5) for phase 6:

1. `npm test`: 1020 tests pass, 0 todo, including `test/agent/` and `test/dist/`.
2. `npx tsc --noEmit` passes (now also over `examples/` and the repository config).
3. `node scripts/mutate.mjs`: 239 mutants (12 new: the skill copy, a command SKILL.md names, its `set` example, its
   npx version, the hook matcher twice, the hook command, the plugin version, the marketplace source, the ADR's
   existence check, a runbook document and an RFC column), 0 survived. The mutant `meta-real-doc-uncovered` follows
   the renamed traceability test.
4. Coverage of `src/`: lines 99.98%, branches 99.85%, functions 100%, on fixed seeds and seeds 5 and 42. The gaps
   are the three in `read.js` from the phase 3 record. Phase 6 adds no `src/` code.
5. Traceability and error-catalogue meta-tests pass.
6. No test was weakened. Deleted with `spec-with-acs`: its real-document fixture and the per-schema tests the laws
   ran on it. Changed: the samples tests became the examples tests and list every example document; the
   traceability test covers `examples/`; the schema lists of the laws, the fuzz and the meta-test come from `schemaNames()`;
   `NOT_PLANTABLE` shrinks to `check-failed`.
7. Not tested: the hook through npx in the test suite (only in the manual check; the suite runs `tmd hook`
   in-process and checks the command string); the marketplace install from GitHub (needs the push); Windows. Invented:
   every example document and its schema, the recorded payloads, the read cases above.
8. Decisions above.

### Phase 7: LLM evaluation

- Harness in `test/eval/`: for each example schema, a fixed task set ("write a spec for …", "add an AC", "change a
  field"). The model gets the card and the task; `check` runs; errors go back; up to N rounds. N and the task set are
  fixed before the first run.
- Exit:
  - `test/eval/RESULTS.md` records models, dates, task set, N, and per model and schema: first-attempt validity,
    success within N rounds, rounds used, and the most frequent error codes. Measured numbers only.
  - The two contested format choices (section 10) are decided from these results, and the decision is recorded.
  - Every error code that models failed to fix within N rounds has a rewritten message, and the run is repeated for
    those tasks.

#### Phase 7 record (2026-12-10)

**Design** (the choices, runners and N decided by the user before the first run; the task set and the scoring were
fixed in `test/eval/` before it).

1. **The contested format choices.** The plan never named the "two contested format choices"; the user picked four
   to measure, each with the error codes that mean a document broke it (`CHOICES` in `test/eval/tasks.js`):
   values in backticks (`missing-token`, `token-extra`), heading ids in backticks (`heading-token`), labels as
   `**Label:**` (`label-format`) and token lists separated by `, ` (`token-separator`). The evaluation measures how
   often models break each rule against the format as it is; it does not build an alternative format to compare
   with, since that would change `src/`. Rule fixed before the run: a choice whose errors every model fixed within N
   stays as it is. A choice whose errors a model left unfixed gets its message rewritten and those tasks run again
   (the exit check); if that still fails, the choice goes back to the user, with the numbers, before any format
   change.
2. **Tasks:** twelve, three per example kind (adr, rfc, runbook, and the spec of `examples/features/`): write a new
   document, add to one (a field, a table row and a checklist item, a repeat entry), change values in one. Each
   instruction gives the facts in plain words, not in the format, and quotes commands, paths and ids exactly. Each
   task has an expected value: exact for every token, free (any present text) for titles and prose the model words
   itself, and for an edit the rest of the document's value as it was. A hand-written reference document per task
   in `test/eval/reference/` passes its task, and for every edit the unchanged file fails it (offline tests), so
   every task is solvable and its check is not vacuous.
3. **Loop, N = 3 replies** (the first and two fix rounds). Each prompt: the kind's card (`tmd card <kind>`), the file
   as it is (for an edit) or that it does not exist, the instruction, and for a fix round the model's last version and
   what `tmd check <file>` printed (the human output, the same text the plugin's hook shows; not `--json`, so a
   computed fix is not passed on). The reply must hold the whole file in a ````` ````markdown ````` block. A reply
   with no such block counts as a round with the code `no-document`. The file is checked in a fresh copy of
   `examples/` with a config for the four kinds, so paths and references are checked too. A run succeeds when the
   check is clean and the file reads to the expected value; a clean file with the wrong value ends the run (the check
   has nothing to send back) and counts as "valid but task not done".
4. **Models and runners:** `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` through `claude -p` (no tools,
   a one-line system prompt, no settings, MCP servers or session); `gpt-6.2-sol` and `gemini-4-neon` through the
   GitHub Copilot CLI (`copilot -p`, no tools, custom instructions or built-in MCP servers; Copilot's own agent
   system prompt cannot be removed). Each call is a new conversation in an empty directory. Neither CLI sets the
   temperature, and each task runs once per model, so a result is one sample.
5. **Files:** `tasks.js` (task set, N, choices, value matcher), `harness.js` (project copy, prompt, reply parser,
   loop, summary and tables), `runners.js`, `run.js` (all runs, resumable, one JSON record per run in
   `test/eval/runs/<date>/<model>/<task>.json` with every prompt, reply and check output), `report.js` (the tables
   for `RESULTS.md`), `eval.test.js` (offline, part of `npm test`).

**Results of the first run** (2026-12-10, [test/eval/RESULTS.md](test/eval/RESULTS.md)): 60 runs, 62 replies. 58 of 60 first
replies were valid; the two that were not (`missing-path`) were fixed in the second reply. No reply broke any of the
four contested choices. 53 runs succeeded; 7 were valid but did not finish the task (`spec-write` for all five
models, where the expected value is stricter than the instruction's wording; GPT's `spec-add` and `spec-change`,
which also put backticks around text they were not asked to touch).

**Decisions.**

1. All four contested choices stay as they are (the rule fixed before the run). No error code was left unfixed, so no
   message was rewritten.
2. From the first run's findings (the user asked for them to be fixed, 2026-12-10):
   - `src/card.js`: a path's description says what it is relative to ("relative to this file's directory" or "the
     project root"); both check errors of the first run came from a root path where the file's directory was meant.
     The template's comments use the same description.
   - `src/card.js`: a new rule, "When you edit a document, change only what you were asked to change, and copy every
     other line as it is", against GPT putting backticks around text it was not asked to touch.
   - `spec-write`'s instruction: AC-01's outcome is one clause, and the command is "exactly node --test (with no
     arguments)". Its expected value did not change; the wording now has one reading. The reference document follows
     the new wording.
3. Second run (`runs/2026-12-10-r2/`, every task with every model again): 60 of 60 runs succeeded on the first
   reply. Three more runs of the same setup (r3–r5, asked for by the user to see whether the problems come back):
   180 of 180 first replies valid, 179 runs succeeded, no `missing-path`, no edit touching text it was not asked to,
   no contested choice broken. The one failure (haiku, `runbook-change`, r3) left the old alert name in a symptom
   line: a missed part of the task in free text, which the check cannot see.

Definition of done (7.5) for phase 7:

1. `npm test`: 1050 tests pass, 0 todo (30 new in `test/eval/eval.test.js`; the card test now also covers the path
   descriptions and the edit rule).
2. `npx tsc --noEmit` passes (now also over `test/eval/`).
3. `node scripts/mutate.mjs`: 256 mutants (17 new: on the matcher, a task's expected value, the loop, the project
   copy, the reply parser, the summary and the claude runner, plus the card's path description and edit rule), 0
   survived.
4. Coverage of `src/`: lines 99.98%, branches 99.85%, functions 100%; `card.js` 100%. The gaps are the three in `read.js` from the phase 3 record.
5. Traceability and error-catalogue meta-tests pass.
6. No test was weakened or deleted.
7. Not tested offline: the CLIs themselves (`modelFor` spawns them; only the command lines and the output parser are
   tested), `run.js` and `report.js` (scripts around the tested functions). Each task ran once per model, with the
   CLIs' default temperature, so the numbers are one sample each. Invented: the task set, the reference documents
   and the fake model replies in the tests.
8. Decisions above.

### Phase 8: release

- User-facing README, `docs/errors.md`, CHANGELOG, `dist/`, version 0.2.0 (0.1.0 and 0.1.1 were published before
  phase 6; see "Packaging before phase 6").
- Exit: 7.5 passes on a clean clone; `npm pack` contents checked (`src/`, `dist/`, `agent/`, `examples/`, docs,
  licenses).
  Publishing to npm needs the user's explicit approval.

#### Phase 8 record (2026-12-10)

**Decisions.**

1. **Version 0.2.0.** Phases 6 and 7 add the agent side and the example schemas and change the card's text; no API
   or format change. In 0.x a minor bump marks the new release line. The plugin's version follows the package, and
   its hook and skill run `npx --yes typed-markdown@0.2` (the agent tests tie both to `package.json`).
2. **Order: publish before push.** The marketplace serves the plugin from `main`, so a pushed `@0.2` hook with no
   0.2 on npm would fail for every installed plugin. The package is published first, then `main` and the tag are
   pushed.
3. **README and `docs/errors.md`** needed no change beyond the hook's version: the README already covers the
   examples and the plugin (phase 6), and the error-catalogue meta-tests keep `docs/errors.md` in step with the
   codes. The CHANGELOG's 0.2.0 entry adds the card changes from phase 7.

Definition of done (7.5), on a fresh clone of `main` with the release changes applied and `npm ci`:

1. `npm test`: 1050 tests pass, 0 todo.
2. `npx tsc --noEmit` passes.
3. `node scripts/mutate.mjs`: 256 mutants, 0 survived.
4. Coverage of `src/`: lines 99.98%, branches 99.85%, functions 100%; the gaps are the three in `read.js` from the
   phase 3 record.
5. Traceability and error-catalogue meta-tests pass (part of `npm test`).
6. No test was weakened or deleted; the two version mutants now name 0.2.
7. `npm pack`: 65 files, 297 kB packed: `src/` (without the parser's build entry and dev-only types), `dist/`,
   `agent/`, `examples/`, `docs/errors.md`, README, CHANGELOG, LICENSE, `package.json`; no tests, eval runs or
   config. `test/dist/pack.test.js` installs the tarball offline and runs it.
8. Decisions above.

## 9. Out of scope for v1

- A general Markdown schema language beyond the combinators above.
- An LSP server or editor extension.
- A JSON or YAML form of schemas.
- YAML frontmatter.
- Runtimes other than Node.

## 10. Open questions

1. npm package name: `typed-markdown` was unclaimed on 2026-12-08; not reserved.
2. ~~The parser choice~~: settled by the phase 1 spike (micromark/mdast).
3. The two contested format choices, settled by the phase 7 evaluation.
