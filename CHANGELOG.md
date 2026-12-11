# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-11

### Added

- `dist/project.mjs`: the library and the project layer (`checkProject`, `loadConfig`, ...) in one file that imports
  only Node built-ins, for vendoring a tool that checks documents across files.
- `tmd --help`, and `tmd` with no command, show a banner and coloured help on a colour terminal. `NO_COLOR` turns it
  off and `FORCE_COLOR` forces it; piped output and every other command stay plain.

### Fixed

- `print`, `set` and `format` wrote a `|` in a token in a table cell unescaped, which split the cell; it is now
  written `\|`.
- Count messages said "entrys"; they say "entries".

## [0.2.0] - 2026-12-10

### Added

- Example schemas with documents in `examples/`: `adr`, `rfc`, `runbook`, and `features/` (plan, spec with
  acceptance criteria, tasks and progress, which refer to each other; formerly `samples/features/`). They ship in
  the package as starting points to copy.
- The agent side: `agent/SKILL.md`, a skill for writing and fixing documents with `tmd`, and a Claude Code plugin in
  `agent/claude-plugin/` (the skill and a PostToolUse hook that runs `tmd hook`). The repository is a plugin
  marketplace: `claude plugin marketplace add ahmetatar/typed-markdown`.

### Changed

- The format card says what a path is relative to (this file's directory or the project root), and tells the model
  to change only what it was asked to when it edits a document. Both came from an evaluation of five models writing
  and editing the example documents ([test/eval/RESULTS.md](https://github.com/ahmetatar/typed-markdown/blob/main/test/eval/RESULTS.md)).

## [0.1.1] - 2026-12-09

### Fixed

- `tmd init` writes `typed-markdown.config.mjs`, so the config loads in a package with `"type": "commonjs"` (npm 11's
  `npm init -y` default), where the ESM `typed-markdown.config.js` failed with `Unexpected token 'export'`. The
  config is found under either name; a directory with both is a config error.

## [0.1.0] - 2026-12-09

### Added

- Source layer (`decode`, `encode`, `pointAt`, `lineStartsOf`, `isSuspicious`): BOM, line endings, offset map,
  suspicious characters and invalid UTF-8.
- `parse`: GFM to mdast with the bundled micromark/mdast parser; exact offsets, line and column from our own offset
  map, non-overlapping node ranges.
- Single-file bundle `dist/typed-markdown.mjs` with no runtime dependencies.
- Error catalogue `docs/errors.md` and the fixtures for every edge-case matrix row, regression and sample document.
- `read` and `check`: a document read against a schema into `{ value, errors }`, every error with a stable code,
  range, schema path and, where one can be computed, a fix.
- The combinators `doc`, `sections`, `section`, `heading`, `repeat`, `fields`, `inline`, `token`, `tokens`,
  `oneOf`, `command`, `path`, `paths`, `ref`, `text`, `prose`, `list`, `checklist`, `steps`, `table`, `code`, with
  `.optional()` and `.none()`.
- `refs`: several references, as `ref`. `ref` and `refs` take `field` and `scope`; `path` and `paths` take
  `relativeTo: 'root' | 'file'`.
- Project layer (`typed-markdown/project`): `typed-markdown.config.js` with document kinds and `match` globs,
  `checkProject` with the cross-document checks `dangling-ref`, `missing-path` and `ambiguous-match`.
- `tmd` CLI: `check`, `fmt`, `card`, `template`, `example`, `get`, `set`, `init`; `dist/cli.mjs`.
- `tmd hook`: a Claude Code PostToolUse hook that checks the edited file and shows its errors to the model.
- npm package: the library and the CLI run from `src/`, with declarations in `dist/types/` (mdast's types bundled,
  so no `@types` package is needed); the single-file bundles in `dist/` are included for vendoring.

### Fixed

- `parse`: a node the parser places after its parent's end (an empty blockquote in a footnote definition) is clamped
  to the parent's end, so every child lies inside its parent.

### Removed

- `token({ unique })`: it was accepted but never checked, and no document needed it.

[Unreleased]: https://github.com/ahmetatar/typed-markdown/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/ahmetatar/typed-markdown/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/ahmetatar/typed-markdown/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/ahmetatar/typed-markdown/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/ahmetatar/typed-markdown/releases/tag/v0.1.0
