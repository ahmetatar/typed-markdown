# Error codes

Every error the reader reports has one of these codes. Codes are stable; messages may be reworded. Each entry says
when the error is raised, shows a document that raises it, and the fix when one is computed. Matrix rows (M-xx) and
regressions (R-xx) refer to [IMPLEMENTATION.md](../IMPLEMENTATION.md).

General rules for every code:

- **Range.** `start` is the first character of the offending source, `end` the position just after its last
  character. Errors about something missing have an empty range at the end of the region where it belongs.
- **Path.** The schema path of the innermost region the reader identified: `Details`, `Details.Owner`,
  `Entries[E-01]`, `Entries[E-01].body`; the document root is `""`.
- **One error per cause.** A node that has an error is not checked further, and a near-miss name with a suggested fix
  stands in for the name it suggests (no extra "missing" error for it).
- **Fix.** Replaces the error's range with `replacement`, unless the fix gives its own range. A fix counts only if
  the fixed document re-reads without this error and without new ones.

The examples use a schema with a required `## Details` section holding a fields list (`Owner` a token, optional
`Kind`, `Tags`, `Note`, `Blocker`, `Test`), and a schema with repeated `### \`E-01\` Title` entries.

## Characters

### `suspicious-char`

A label, token or heading holds a character that renders like a space or like nothing: a no-break space, a
zero-width character, a bidi control. It looks right on GitHub but does not match. (M-03)

```md
- **Ow​ner:** `ana`
```

Fix: a space-like character becomes a space; an invisible one is removed.

## Headings and sections

### `setext-heading`

A structured heading is written as an underlined (setext) heading. (M-04)

```md
Details
-------
```

Fix: `## Details`.

### `heading-depth`

A heading that matches what the schema expects, at the wrong depth. (M-07)

```md
## `E-01` First entry
```

Fix: `### \`E-01\` First entry`.

### `heading-token`

A heading whose id is plain text instead of an inline code span. (M-08)

```md
### E-01: First entry
```

Fix: `### \`E-01\` First entry`.

### `unknown-section`

A `##` heading whose title is not a section of the schema. (M-10)

```md
## Detail
```

Fix, when a section name is at most two edits away: that name (`## Details`).

### `missing-section`

A required section is absent. (M-10)

```md
# Sample
```

### `duplicate-section`

The same section appears twice. The range is the second heading. (M-10)

```md
## Details

- **Owner:** `ana`

## Details
```

### `section-order`

A section appears after one that the schema puts later. The range is the heading that is out of place. (M-10)

```md
## Entries

## Summary
```

### `duplicate-id`

Two entries of a repeated section have the same id. The range is the second id. (M-31)

```md
### `E-01` First entry

### `E-01` Another entry
```

## Fields

### `label-format`

A field label is not written as `**Label:**` (colon inside the bold). (M-11)

```md
- **Owner**: `ana`
- Owner: `ana`
- *Owner:* `ana`
```

Fix: `**Owner:**`.

### `unknown-field`

A label the schema does not define. Labels match exactly, case and number included. (M-13, M-14, R-01, R-04)

```md
- **Tests:** `a.test.js`
```

Fix, when a label is at most two edits away: that label (`**Test:**`).

### `duplicate-field`

The same label appears twice in one fields list. The range is the second label. (M-15)

```md
- **Owner:** `ana`
- **Owner:** `bo`
```

### `missing-field`

A required field is absent. (M-17)

```md
- **Kind:** `alpha`
```

### `empty-value`

A field has a label and no value. (M-17)

```md
- **Owner:**
```

### `none-not-allowed`

A field holds `—` (explicitly empty) but the schema does not allow it to be empty. (M-17)

```md
- **Owner:** —
```

## Tokens

### `token-extra`

A token value has text around its code span, including text pulled in by a lazy continuation line. The range is the
extra text. (M-18, M-25)

```md
- **Owner:** `ana` (lead)
```

### `empty-token`

A code span holds nothing but spaces. (M-19)

```md
- **Owner:** ` `
```

### `token-separator`

Tokens in a list are separated by something other than `, ` (or `,` and a line break), or the list ends with a
separator. (M-20)

```md
- **Tags:** `a`; `b`
```

Fix: `, `; a trailing separator is removed.

## Lists and blocks

### `list-merged`

A bullet list placed right after a fields list. Markdown joins the two into one list, even across a blank line, so
the body's items read as fields. Put a paragraph between them. (M-21)

```md
- **Links:** `a`

- a prose bullet
```

### `ordered-list`

A numbered list where the schema expects a bullet list. (M-23)

```md
1. **Owner:** `ana`
```

### `indented-code`

A code block written by indenting four spaces. Only fenced code blocks are read. (M-26)

```md
    npm test
```

Fix: a fenced block with the schema's language (```` ```sh ````).

### `steps-merged`

Two steps on consecutive lines form one paragraph; each step needs its own. The range is the second keyword; the
fix inserts a blank line before it. (M-27)

```md
**Given** a start
**When** it runs
```

### `table-cells`

A table row has a different number of cells than the header. (M-30)

```md
| Name | Value |
| --- | --- |
| `b` |
```

### `unexpected-node`

Content the schema has no place for in a structured region: content before the first section without a declared
intro, a fence, blockquote, raw HTML, footnote or link definition among fields. (M-06, M-09, M-29)

```md
- **Owner:** `ana`

<div>x</div>
```

### `unclosed-fence`

A code fence is never closed, so it swallows the rest of the document. (M-34)

````md
```sh
npm test

## Items
````

### `unclosed-comment`

An HTML comment is never closed, so it hides the rest of the document. (M-34)

```md
<!-- todo

- **Owner:** `ana`
```

### `comment-trailing-text`

Text follows `-->` on the same line. GitHub shows it, but it is part of the comment block, so code would not read
it. (M-28)

```md
<!-- fill in --> the owner
```

### `inline-comment`

An HTML comment inside a field value. (M-28)

```md
- **Owner:** <!-- lead --> `ana`
```
