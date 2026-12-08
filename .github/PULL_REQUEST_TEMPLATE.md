## What and why

<!-- The change and the reason. Link the issue; design changes need an agreed issue first. -->

## Checklist

- [ ] `npm test`, `npm run typecheck` and `npm run mutate` pass
- [ ] New tests trace to a rule (G-xx, M-xx, R-xx, combinator, API function or CLI command); expected values written by hand
- [ ] New logic has mutants in `test/mutants.json`
- [ ] No test weakened or deleted, or the reason is in the commit message
- [ ] Decisions recorded in IMPLEMENTATION.md; `CHANGELOG.md` updated for user-visible changes
