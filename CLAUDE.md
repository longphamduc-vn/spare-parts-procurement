# procurement-system

Read `docs/PROJECT_CONTEXT.md` first for services, ports and boundaries.
Topic rules live in `.claude/rules/` and load when you touch matching files:
`frontend-ui.md`, `i18n.md`, `config-and-hardcode.md`, `sample-data.md`, `clean-code.md`, `testing.md`,
`ems-and-items.md`. Always loaded:
`self-learning.md` (record a lesson after each exchange), `lessons.md` (general lessons) and
`parallel-sessions.md` (each session keeps its task list in `.claude/sessions/` before editing).

## Working rules
- Improve working code in small, verified steps. No big rewrites; no drive-by reformatting.
- The rules describe the target. Existing code does not all follow them yet: apply them to the
  code you write or touch, and fix old code only when it is the task.
- Chat with the user in Vietnamese. Code, identifiers, comments, commit messages and docs in English.
- After each exchange, record what was learned in the rules (`.claude/rules/self-learning.md`).
- After a verified change: commit (conventional style `feat(scope): …`, `fix(scope): …`). Push `main`
  to `origin` (private GitHub repo) only when the user asks.

## Clean code
- Measurable limits (function and file size, parameters, state, errors) and how to check them:
  `.claude/rules/clean-code.md`.
- One component or module = one job. Split a file when it passes ~600 lines and a part has its
  own state (the 1300-line views are debt, not a model).
- Reuse before writing: `src/components/common/*`, `src/utils/*`, the contexts. Do not copy a
  block a third time; extract it.
- No dead code, commented-out code, `console.log`, or unused exports left behind.
- Comments explain why, not what. Keep them short and true; update them with the code.
- Types: no `any` in new code; backend uses type hints and Pydantic models at the API edge.
- Errors are shown to the user (Toast / SaveErrorBanner), never swallowed silently.
- Every behaviour change comes with a test or an updated test (vitest / pytest).

## Checks before commit
- procurement-web: `npm run check:changed [-- <my files>]` while working (lint, clean-code limits
  against HEAD, tsc, related tests and guards; prints only problems), then
  `npm run check:changed -- --full <my files>` once before the commit (adds all tests and the build).
- Other frontend apps: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- procurement-web guards: `src/i18n/translations.test.ts` (en/vi have the same keys and
  placeholders) and `src/test/conventions.test.ts` (rule violations may only go down; when you
  remove some, paste the printed totals into `src/test/conventions-baseline.json`).
- Backend: `python scripts/check_py_changed.py [<my files>]` (ruff, clean-code limits against HEAD,
  mypy, the tests that mention the changed modules, openapi drift); `--full` runs all tests.
