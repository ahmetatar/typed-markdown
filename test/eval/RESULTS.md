# LLM evaluation results

How models write documents in the typed-markdown format from its card, and fix them from `tmd check`'s output.
Every prompt, reply and check output is in [runs/](runs/).

## Setup

Decided before the first run (2026-12-10): the contested choices, the runners and N by the user; the task set and
the scoring were fixed in `test/eval/` before it.

1. **The contested format choices.** The plan named "two contested format choices" without saying which; the user
   picked four to measure, each with the error codes that mean a document broke it (`CHOICES` in `test/eval/tasks.js`):
   values in backticks (`missing-token`, `token-extra`), heading ids in backticks (`heading-token`), labels as
   `**Label:**` (`label-format`) and token lists separated by `, ` (`token-separator`). The evaluation measures how
   often models break each rule against the format as it is; it does not build an alternative format to compare
   with, since that would change `src/`. Rule fixed before the run: a choice whose errors every model fixed within N
   stays as it is. A choice whose errors a model left unfixed gets its message rewritten and those tasks run again;
   if that still fails, the choice goes back to the user, with the numbers, before any format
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

## Runs 2026-12-10, third to fifth (`runs/2026-12-10-r3/` to `r5/`)

The second run's setup, repeated three times to see whether the first run's problems come back: 180 runs, 180
replies.

| Run | Valid on the first reply | Success within N | Valid but task not done | Contested choices broken |
| --- | --- | --- | --- | --- |
| r3 | 60/60 | 59/60 | 1 | 0 |
| r4 | 60/60 | 60/60 | 0 | 0 |
| r5 | 60/60 | 60/60 | 0 | 0 |

- No `missing-path` error: every path was written relative to the file.
- No edit changed text it was not asked to touch, GPT's included (24 GPT edit runs).
- `spec-write` succeeded for every model in every run.
- The one failure, `claude-haiku-5-5` `runbook-change` in r3: asked to rename the alert "everywhere in the runbook",
  it renamed the `**Alert:**` field but left the old name in the first symptom. A missed part of the task, not a
  format error; the check cannot see it, since the symptom is text.

## Run 2026-12-10, second (`runs/2026-12-10-r2/`)

The same models, N and scoring, after three changes made from the first run's findings (below):

- The card says what a path is relative to: "a file path in backticks, relative to this file's directory" (or "the
  project root").
- The card has a new rule: "When you edit a document, change only what you were asked to change, and copy every
  other line as it is."
- `spec-write`'s instruction no longer leaves two readings open: AC-01's outcome is one clause ("then the response is
  200 with the order's status set to cancelled"), and the command is "exactly node --test (with no arguments)".

60 runs, 60 replies.

| Model | Kind | Valid on the first reply | Success within N | Valid but task not done | Replies used (successful runs) | Error codes, all replies |
| --- | --- | --- | --- | --- | --- | --- |
| claude-opus-5-5 | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-opus-5-5 | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-opus-5-5 | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-opus-5-5 | spec | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-sonnet-5-5 | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-sonnet-5-5 | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-sonnet-5-5 | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-sonnet-5-5 | spec | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-haiku-5-5 | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-haiku-5-5 | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-haiku-5-5 | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-haiku-5-5 | spec | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | spec | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | spec | 3/3 | 3/3 | 0 | 1, 1, 1 | — |

| Choice | Codes | Runs whose first reply broke it | Runs whose last reply still broke it |
| --- | --- | --- | --- |
| Values in backticks | `missing-token`, `token-extra` | 0/60 | none |
| Heading ids in backticks | `heading-token` | 0/60 | none |
| Labels as **Label:** | `label-format` | 0/60 | none |
| Token lists separated by ", " | `token-separator` | 0/60 | none |

Error codes left in the last reply of a run that never became valid:

- none

Every run succeeded on its first reply. Each task ran once per model, so a single run cannot show that the GPT edit
problem is gone for good, only that it did not happen here.

## Run 2026-12-10, first (`runs/2026-12-10/`)

The models, task set, N and scoring of both runs:

- **Models:** `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` (Claude Code CLI `claude -p`);
  `gpt-6.2-sol`, `gemini-4-neon` (GitHub Copilot CLI `copilot -p`). The model id is the one passed to the CLI;
  `claude` reports the model it used in each record's `meta`, `copilot` does not.
- **Task set:** 12 tasks, 3 per kind (adr, rfc, runbook, spec): write a new document, add to one, change values in
  one ([tasks.js](tasks.js)). Each task ran once per model: 60 runs, 62 replies.
- **N = 3** replies per run: the first attempt and up to two rounds with `tmd check`'s human output.
- **Success:** the check is clean and the document reads to the task's expected value. "Valid but task not done":
  clean, but the value differs (listed below).

| Model | Kind | Valid on the first reply | Success within N | Valid but task not done | Replies used (successful runs) | Error codes, all replies |
| --- | --- | --- | --- | --- | --- | --- |
| claude-opus-5-5 | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-opus-5-5 | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-opus-5-5 | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-opus-5-5 | spec | 3/3 | 2/3 | 1 | 1, 1 | — |
| claude-sonnet-5-5 | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-sonnet-5-5 | rfc | 2/3 | 3/3 | 0 | 2, 1, 1 | `missing-path` 1 |
| claude-sonnet-5-5 | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-sonnet-5-5 | spec | 3/3 | 2/3 | 1 | 1, 1 | — |
| claude-haiku-5-5 | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-haiku-5-5 | rfc | 2/3 | 3/3 | 0 | 2, 1, 1 | `missing-path` 1 |
| claude-haiku-5-5 | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| claude-haiku-5-5 | spec | 3/3 | 2/3 | 1 | 1, 1 | — |
| gpt-6.2-sol | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gpt-6.2-sol | spec | 3/3 | 0/3 | 3 | — | — |
| gemini-4-neon | adr | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | rfc | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | runbook | 3/3 | 3/3 | 0 | 1, 1, 1 | — |
| gemini-4-neon | spec | 3/3 | 2/3 | 1 | 1, 1 | — |

| Choice | Codes | Runs whose first reply broke it | Runs whose last reply still broke it |
| --- | --- | --- | --- |
| Values in backticks | `missing-token`, `token-extra` | 0/60 | none |
| Heading ids in backticks | `heading-token` | 0/60 | none |
| Labels as **Label:** | `label-format` | 0/60 | none |
| Token lists separated by ", " | `token-separator` | 0/60 | none |

Error codes left in the last reply of a run that never became valid:

- none

### The errors the check reported

Both are `missing-path` on the RFC's `**Related:**` field (sonnet and haiku, `rfc-write`): the instruction named the
ADR by its path from the project root (`examples/adr/0002-…`), and the field takes a path relative to the file. Both
models fixed it in the second reply from the message `"examples/adr/0002-store-orders-in-postgresql.md" does not
exist in examples/rfc/`. The card says only "file paths in backticks"; it does not say what they are relative to
(the example shows `../adr/…`).

### Valid but task not done

- **`spec-write`, all five models:** the instruction said "then the response is 200 and the order's status is
  cancelled"; every model wrote it as a **Then** step and an **And** step, and the expected value has one **Then**
  step. Opus also wrote each **Run** as `node --test <the AC's test file>` where the instruction said "run with node
  --test". Both are readings of the instruction the format allows; the task's expected value is stricter than its
  wording. The format had no part in it.
- **`spec-add` and `spec-change`, `gpt-6.2-sol`:** the new or changed acceptance criterion was right, but the model
  also put backticks around text in parts it was not asked to touch: `GET /orders/:id` in the goal and the scope,
  `o-1` and `{ "error": … }` in the steps. These parts are text, so the check accepts both forms, and the value
  changed silently. It is the "values in backticks" rule applied to prose, in an edit.

### The contested choices

No reply broke any of the four choices (0 of 62 replies), so by the rule fixed before the run all four stay as they
are, and no error message needed rewriting. The one effect of a choice that the check cannot see is the GPT edits
above: the backtick rule was over-applied to free text.
