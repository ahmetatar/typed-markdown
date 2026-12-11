# typed-markdown: specification

The rules the code and the tests follow. Why they were chosen: [DESIGN.md](DESIGN.md). Every error code:
[docs/errors.md](docs/errors.md). How the library was built, phase by phase, with the measurements and decisions of
each phase: [IMPLEMENTATION.md at v0.2.0](https://github.com/ahmetatar/typed-markdown/blob/v0.2.0/IMPLEMENTATION.md).

A rule changes here first, with its tests; a design change is discussed before it is built.

## 1. Guarantees

1. **G1 Plain Markdown.** Documents are GFM with no extra syntax. Nothing is added to a document for the machine's sake.
2. **G2 Full coverage.** In a structured region, every AST node maps to a schema field or yields an error with a line and
   column. Nothing is skipped silently. The one declared exception: HTML comments (M-28).
3. **G3 No text scraping.** Values come only from AST nodes. A text node or code span is compared whole (exact match or an
   anchored pattern on its whole content), never split or searched. Text matching is allowed only to build a fix
   suggestion, and a suggestion counts only after the edited document re-parses cleanly.
4. **G4 Determinism.** The same bytes and schema always give the same value and the same errors, sorted by offset.
5. **G5 Lens laws** for the edit API, proven by property tests:
   - GetPut: writing back an unchanged value changes zero bytes.
   - PutGet: after `set(path, v)`, reading `path` gives `v`, and every other path reads as before.
6. **G6 Every error is actionable.** Each one has a stable code, a location, what was expected, what was found, and a
   concrete fix when one can be computed.

## 2. Combinators (closed set)

| Combinator | Matches | Value |
|---|---|---|
| `doc({ title, intro?, body?, sections })` | the whole file; `body` is content that is not named `##` sections | object |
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
| `text({ pattern? })` | inline content (a title, a short value); `pattern` is anchored on the whole text | `{ md, plain }` |
| `prose()` | any block content (a free region) | `{ md }` |
| `list(item, { min? })` | a bullet list, each item read by `item` | array |
| `checklist(item)` | a task list (`- [ ]` / `- [x]`), item may have nested fields | array of `{ done, … }` |
| `inline({ key: schema, … })` | a field value or list item made of a `token()` then a `text()`, like a heading | object |
| `steps(keywords)` | paragraphs that each start with a strong keyword | `[keyword, text][]` |
| `table({ Column: schema, … })` | a GFM table with exactly these headers | array of row objects |
| `code({ lang? })` | one fenced code block; `lang` must match when given | `{ lang, code }` |

Modifiers: `.optional()`, `.none()` (allows `—` as an explicit empty value).

**Values.**

1. Values are flat. A section's value merges its heading parts, its field labels and `body`; a document's value
   merges `title`, `intro`, `body` and its named sections, so `Acceptance criteria[AC-02].Tests` is a plain property
   path. An optional part that is absent is left out; `—` under `.none()` is `null`.
2. `text()`'s `md` is the source slice with line endings as `\n`, without the indentation of continuation lines;
   `plain` is the text with code spans unwrapped. `prose()`'s `md` includes comments. Token and code values use
   `\n` too. `intro: text()` means exactly one paragraph.
3. `section({ check })` gets the section's value and returns a message or a list of messages; it runs only when the
   section had no other error. Each message is a `check-failed` error on the heading.

## 3. Reading

**Parser.** `mdast-util-from-markdown`, `micromark-extension-gfm` and `mdast-util-gfm`, pinned exactly and bundled
into `src/vendor/mdast.js`. `parse` adjusts the tree:

1. Post-parse transforms are dropped (the GFM autolink-literal transform makes links without positions). Autolink
   literals the tokenizer recognises are still positioned links.
2. Only offsets come from the parser; line and column come from `source.js`'s offset map. Offsets and columns count
   UTF-16 code units.
3. `decode` strips a BOM; a second leading U+FEFF that micromark skips is shifted back onto the text.
4. Every node is clamped to its parent's range and before its next sibling's start; trailing lines that hold only a
   container prefix are cut from block ranges (a blockquote keeps its own `>` lines).
5. The `"\n"` text node mdast-util-gfm-task-list-item leaves after `- [ ]` and a CRLF is dropped, so CRLF and LF
   read the same.

**Region walk.** Each region reader takes every node it reads or reports in a consumption ledger; what is left is
reported as `unexpected-node`.

1. **Exactly one space** separates a label, a step keyword or a heading or inline token from what follows; it is not
   part of the value. Otherwise: `spacing`.
2. **One error per cause.** A node with an error is not checked further.
3. **A near-miss with a fix stands in** (`label-format`, `unknown-field`, `unknown-section`): the content is read
   under the suggested name, with no extra `missing-*` error. Without a fix, the content is not checked.
4. **Names with suspicious characters** are matched as their fix would leave them (a space-like character becomes a
   space, an invisible one is removed, then trimmed); only `suspicious-char` is raised, and the value is left out.
5. **A section whose heading has an error** (`heading-token`, `duplicate-section`, `section-order`,
   `duplicate-id`) is skipped, but counts for `item-count`.
6. **Nothing is reported missing** (`missing-field`, `missing-section`, `item-count`, `empty-value`) in a region that
   an unclosed fence or comment swallowed, nor in any region around it. A field label or section heading holding
   U+FFFD suppresses the missing errors of its fields list or of the document's sections in the same way.
7. **A heading at the wrong depth** is recognised in two cases only: a `##` heading that the current section's
   repeat claims (its id token has a pattern, and the heading's first code span matches it; M-07), and a deeper
   heading whose title is a section name, outside `prose()`.
8. **A prose intro before a block body** takes the paragraphs before the first other block.
9. `missing-section` also covers a missing `# Title` (path `title`) and a missing required intro (path `intro`);
   `empty-value` also covers a required section, body, step, list item or table cell with nothing in it.

**Errors.** Ranges use mdast's convention (end is just after the last character); an error about something missing
has an empty range at the end of the region where it belongs. A fix replaces the error's range unless it gives its
own (only `steps-merged` does). An error's path is the innermost region the reader identified; repeated items by id
(`Entries[E-01]`); the root is `""`. The error object:

```js
{
  code: 'unknown-field',                  // stable, documented in docs/errors.md
  file: 'docs/features/x/spec.md',
  range: { start: { line, column, offset }, end: { … } },
  path: 'Acceptance criteria[AC-02]',
  message: 'unknown field "Test". Did you mean "Tests"?',
  expected: '**Tests:**', found: '**Test:**',
  fix: { range, replacement },            // optional; always verified by re-parse
}
```

## 4. Edge-case matrix

"fix" means the error carries a computed fix. Each row has a deviant and a canonical fixture (section 9).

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

Misreads the format exists to prevent; each must produce the error the rules require (`test/fixtures/regressions/`):

| | Cases |
|---|---|
| **Regressions** | R-01 `- Tests:` read as `Test`; R-02 `#` cutting a value short; R-03 headings in fences or HTML comments read as ACs; R-04 misspelt `- Depends:` dropped. |

## 5. Canonical form

`format` and `print` normalise structure and leave content alone:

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
- Tables are not column-aligned: `| a | b |`, delimiter `| --- |` with the alignment colons kept. A `|` in a token
  in a cell is written `\|` (GFM reads it back as `|`, inside a code span too); a token that has a backslash right
  before a `|` cannot be written in a cell, and `set` and `print` refuse it. `text()` in a cell is Markdown as written
  there, so its `md` keeps the `\|` escapes and a value given to `set` or `print` must have them.

## 6. Writing

1. **Examples.** `token`, `command`, `path`, `ref`, `tokens`, `paths`, `text`, `prose`, `code` and `section` (one
   value or an array) take `{ example }`. Without one, a placeholder is used (`value`, `command`, `path/to/file`,
   `id`, `Text`, `Text.`); a token with a pattern and no example is a schema error, and so are repeat examples with
   equal ids. A field with `.none()` and no example prints `—`. `example(schema)` reads with zero errors.
2. **Paths.** A key runs to the next `.` or `[`. In a repeat or checklist `[x]` is an id; in list, steps, table,
   tokens and paths it is an index from 0. `""` is the whole document. A key the schema does not have is a
   `TypeError`; `get` of a value that is absent gives `undefined`. `set` by index may change an item, append one
   right after the last, or remove one; an index past that is a `TypeError`. `set` with `undefined` removes.
3. **Refusals.** `get`, `format` and `set` refuse a document with errors (M-35 included): they throw
   `DocumentError`, whose `errors` lists them. `set` also throws `DocumentError` when its result would have errors or
   would read back as a value other than the one asked for; nothing is returned then.
4. In values given to `set` and `print`, a string stands for `{ md }` (text and prose); `plain` is derived on read.
5. **`set` edits.** A changed value replaces only its own span, in canonical form, in the file's line ending. Removed
   items take their lines with them; new items go after the previous kept item. An entry whose id changes in place
   (old id gone, new id new, same position) is patched where it is. When kept entries change order, the collection
   is rewritten in canonical form; if that would drop an HTML comment, `set` refuses. A removed fields list takes
   the comments just before it. `set` does not call `format`.
6. **`template`** writes every heading, the label of every required field, and a comment for every other region (the
   optional fields are listed in one comment). It reads with only `empty-value`, `missing-field`,
   `missing-section` and `item-count` errors.
7. **`card`** has four sections: title (`{ name }`), Structure (from the schema; a path says what it is relative
   to), Rules (values in backticks, labels, heading ids, blank lines and comments, change only what an edit asks
   for, plus the em-dash rule when some field allows none), Example (the example document in a fence one longer
   than any backtick run in it).

## 7. Project and CLI

1. **Config.** `typed-markdown.config.mjs` or `typed-markdown.config.js` (both in one directory is a `ConfigError`);
   the project root is its directory, found from the working directory upwards or given with `--config`. The default
   export is `{ kinds: { <name>: { match, schema } } }` or a function that takes the combinators and returns it. The
   kind name is what `ref()` names. An invalid config is a `ConfigError` (exit 2).
2. **Globs**, relative to the root: `*` within a segment, `**` whole segments (none included), `?` one character; no
   braces, no negation; `match` may be an array. An absolute glob or one with empty, `.` or `..` segments is a config
   error. The file walk skips `node_modules` and every name that starts with `.`, and does not follow symbolic links.
3. **A file matched by two kinds** is `ambiguous-match`, a document error at the start of the file; it is not read.
4. **`ref` and `refs`.** The ids are those of the entries of the repeat or checklist at `field` (a schema path) in
   the target kind's schema; without `field` the schema must have exactly one at the top. `scope: 'project'` counts
   every document of the kind, `'directory'` those in the referring document's directory. A missing id is
   `dangling-ref`, with a fix when an id is at most two edits away. A target document that does not read cleanly
   (or is ambiguous) makes its ids unknown, and refs into it are not reported.
5. **`path({ exists, relativeTo })`.** A path that does not exist, or leaves the project (absolute, a drive letter,
   above the root), is `missing-path`. Names are compared with their exact case.
6. **Layers.** `src/project.js` is the only module that touches the file system, exported as
   `typed-markdown/project`; the core and its bundle import nothing.
7. **CLI.** Exit codes: 0 clean, 1 document errors, 2 usage, config or internal error. `check` reads every matched
   file (refs need their targets) and reports those the arguments name: all by default, the matched files under a
   directory, or a file some kind must match (else exit 2). Human output is `file:line:column code message` per
   error and a count; `--json` prints `{ "errors": [...] }`. `fmt` writes in place and leaves a file with errors
   alone (exit 1); `--check` writes nothing and exits 1 when a file would change. `card`, `template` and `example`
   take a kind name or a matched file. `get` prints JSON, nothing for an absent value. `set` writes in place; a
   `DocumentError` exits 1; bad JSON or a bad path exits 2. `set` and `fmt` do not run the cross-document checks.
   `init` writes `typed-markdown.config.mjs` with one example kind and refuses when either config name exists.
   `--help` prints the usage to stdout (exit 0); no command prints `tmd: no command` and the usage to stderr (exit 2).
   On a stream that takes colour (a terminal, `NO_COLOR` unset or empty, `TERM` not `dumb`; `FORCE_COLOR` forces it,
   `FORCE_COLOR=0` turns it off) the help instead starts with a banner and is coloured, wrapped to the terminal's
   width, and no command leaves out the `tmd: ` line. All other output is plain on every stream.
8. **`tmd hook`**, a Claude Code PostToolUse hook: it checks `tool_input.file_path` (relative to the payload's
   `cwd`) like `tmd check <file>`, with the config found from the file's directory upwards. No `file_path`, no
   config, or a file no kind matches: exit 0, no output. Errors and config errors: stderr, exit 2. Input that is not
   a payload: exit 1. Only the edited file's errors are reported.

## 8. Package and agent side

- One npm package, zero runtime dependencies, Node 20+. It runs `src/` (`exports`: `.` → `src/index.js`,
  `./project` → `src/project.js`; `bin`: `src/bin.js`); `dist/typed-markdown.mjs`, `dist/project.mjs` (the
  library and the project layer) and `dist/cli.mjs` ship for vendoring; `dist/types/` holds the declarations with
  mdast's types bundled in.
- `agent/SKILL.md` is the one source of the skill; `agent/claude-plugin/skills/typed-markdown/SKILL.md` is a
  byte-identical copy. `plugin.json`'s version is the package's. The hook runs `npx --yes typed-markdown@<minor> hook`
  after `Write|Edit|MultiEdit`, where `<minor>` is the package's minor version, so a release with a new minor is
  published to npm before it is pushed.
- `examples/<name>/` holds a `schema.js` (`export default (c) => doc(…)`) and documents that read cleanly; every
  example document has a real-document fixture.

## 9. Tests

The tests are the specification. Every change ends with a list of checks that each pass or fail.

### 9.1 Rules for every test

1. **Expected values are written by hand** from the rules in this file and `docs/errors.md`, never pasted from the
   library's output. A fixture's expected file is written before the code that reads it exists.
2. **A failing test is a question.** Before changing a test, show that the test is wrong (the rule says otherwise, or
   a parser quirk reproduced in isolation). Record the reason in the commit message.
3. **Assertions are exact.** Values are deep-equal; error lists are compared as whole lists (no missing and no extra
   errors), not with "contains".
4. **Every test traces to a rule:** a guarantee (G1–G6), a matrix row (M-xx), a regression (R-xx), a combinator, an
   API function or a CLI command. The trace is in the test or fixture name.
5. **Tests are independent and deterministic:** no shared state, no network, no clock. Random generators take a seed,
   CI runs fixed seeds, and every failure prints the seed that reproduces it.

### 9.2 Test suites

| Suite | Location | What it proves |
|---|---|---|
| **Fixtures** | `test/fixtures/<area>/<ID>-<name>.md` + `.expected.json` | One rule each. The expected file holds `side`, `schema`, and either `value` (exact) or `errors`: for each error `code`, `path`, `start` and `end` line/column, and `fix.replacement` when the rule says "fix". Rules no matrix row covers are in `test/fixtures/combinators/` as `C-<combinator>-<case>`. |
| **Matrix pairs** | fixtures | Every matrix row has both sides: the deviant input (error, or accepted with its exact value) and the canonical input (zero errors, same value). |
| **Fix verification** | generated from fixtures | For every expected error with a fix: apply the fix, re-read, the error is gone and no new error appears. |
| **Regressions** | `test/fixtures/regressions/` | R-01 to R-04 (section 4). |
| **Real documents** | `test/fixtures/real/` | Each document in `examples/` reads with zero errors and a hand-written expected value. |
| **Laws** | `test/laws/` | Property tests over generated documents (9.3). |
| **Totality fuzz** | `test/laws/total.test.js` | `read` never throws on arbitrary input (random bytes, invalid UTF-8, mutated valid documents); errors are sorted by offset and every range lies inside the file. |
| **Error catalogue** | `test/meta/errors.test.js` | Every error code raised in `src/` is documented in `docs/errors.md` with an example and appears in at least one fixture; every documented code is raised somewhere. |
| **Traceability** | `test/meta/trace.test.js` | Every matrix row and regression in section 4 has its fixtures; every fixture names an existing row, regression, real document or combinator. |
| **CLI** | `test/cli/`, `test/cases/cli.cases.js` | `tmd` in-process, as `src/bin.js` and as `dist/cli.mjs`: exact exit codes, exact `--json` output, human output with `file:line:column`. |
| **Package** | `test/dist/` | The bundles in an empty directory with no `node_modules` run the fixture, writer and project-fixture suites; the `npm pack` tarball holds exactly the listed files and works when installed. |
| **Agent side** | `test/agent/` | Every `tmd` command named in `SKILL.md` exists; the plugin's files and versions; the hook, fed recorded PostToolUse payloads, reports only matched files' errors. |
| **Evaluation** | `test/eval/` | Offline: every evaluation task is solvable and not passed by the unchanged file. The model runs and their results: `test/eval/RESULTS.md`. |
| **Mutation** | `test/mutants.json` + `scripts/mutate.mjs` (9.4) | The suites catch real bugs. |

### 9.3 Laws (property tests)

The generator (`test/laws/gen.js`) builds random valid documents and values for a schema, and must reach every
combinator and every "accept" variant in the matrix (BOM, CRLF, `*`/`+` markers, `__` strong, closing `#`s, loose
lists, HTML comments, non-ASCII text). A meta-test fails if a generated corpus misses any of them, so no law can pass
vacuously.

| Law | Statement |
|---|---|
| L1 GetPut | `set(doc, p, get(doc, p))` changes zero bytes, for every path `p`. |
| L2 PutGet | after `set(doc, p, v)`, `get(p)` equals `v` and every other path reads as before. |
| L3 Locality | bytes outside the node range that `set` replaced are identical, including line endings. |
| L4 Coverage | inserting a random block or inline node into a structured region of a valid document gives at least one error whose range covers the inserted node, or leaves the document reading cleanly with a changed value. A node that lands in a free region, or before the title, does not count. This is G2 as a property. |
| L5 Format idempotent | `format(format(d)) === format(d)`. |
| L6 Format preserves value | `read(format(d)).value` deep-equals `read(d).value`. |
| L7 Line-ending invariance | the LF and CRLF versions of a document read to the same value and the same error codes and lines. |
| L8 Determinism | reading the same input twice gives deep-equal results. |
| L9 Example and template | `example(s)` reads with zero errors; `template(s)` gives only required-value errors, for every example schema. |

Each law runs on generated documents with fixed seeds in CI, plus a run with a fresh seed that is printed.

### 9.4 Mutation check

- `test/mutants.json` lists planted bugs: file, the exact text to replace, the replacement, and the test expected to
  fail. `scripts/mutate.mjs` applies each one, runs the suite, checks that the named test fails, and restores the
  file. It runs in CI.
- Every module with logic has mutants from each class that its code contains: an operator or boundary, a return
  forced to a constant or empty, a deleted statement or call, a condition forced to true or false.
- A mutant that survives is a gap: add the test that kills it, or record in `mutants.json` why it is equivalent
  (no behaviour can tell it apart).

### 9.5 Definition of done

A change is done when all of these hold. The commit or PR lists each one with its result.

1. `npm test` passes.
2. `npx tsc --noEmit` passes.
3. `node scripts/mutate.mjs` passes: every mutant is killed or documented as equivalent.
4. Coverage of `src/` (`npm run coverage`): every uncovered line or branch is listed with a reason. Known: three
   branches in `read.js` that the parser's output cannot reach (`describeNode`'s `default`, `afterSpace` on content
   that is only spaces, `join` at the root path).
5. No test was weakened or deleted without the reason in a commit message (9.1, rule 2).
6. The report states what is not tested and which fixtures were invented rather than taken from real documents.
7. A rule that changed is changed in this file.
