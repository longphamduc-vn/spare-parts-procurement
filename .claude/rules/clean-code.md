---
paths:
  - "**/*.py"
  - "**/*.ts"
  - "**/*.tsx"
---

# Clean code: measurable limits

These limits apply to code you write or touch. Old code over a limit is debt: do not make it
bigger, and split it when it is the task (see CLAUDE.md "Working rules").

## Size
- A function stays under ~50 lines. Over 100 lines it must be split into named steps.
- A file over ~600 lines is split.
- A component does one job. Over 8 `useState`: move the state into a hook or child components.
- Moving state into a child: state that must outlive the child (a form kept while a drawer closes
  for an element pick, collapsed groups) stays in the parent or a hook; the child's state resets on unmount.
- A context holds one area of data. Over ~20 values: split it (settings, data, actions).
- No two files in one folder whose names differ only in case (`CodeImport.tsx`, `codeImport.ts`): Windows
  resolves the import to the wrong one and the whole screen fails to load.

## Parameters
- At most 5 parameters. More: group them in a dataclass or an options object (`RefreshOptions`).

## Duplication
- The third copy of a block is extracted, e.g. the load-with-token sequence
  (`getToken()`, `if (!token) return`, `alive` flag) becomes a shared hook.

## Dead code
- Context members and exports used only by tests escape lint and tsc: grep each member outside its
  file; after removing one, check what it called (dead MasterData writers hid dead EM No writers).

## Errors
- No bare `except:` or `except Exception: pass`, no empty `catch {}`.
- Ignoring an error on purpose: catch the narrowest type and say why in a comment.
  Otherwise log it or show it to the user.

## Types and lint
- No `any`, no `@ts-ignore`.
- Each `eslint-disable` carries its reason on the same line.

## Debt only goes down
- Counts of violations only go down: a change never adds one to a file it touches.

## How to check the files you changed
- procurement-web: `npm run check:changed` compares these limits and the local rules
  (`scripts/lint-rules.mjs`: hard-coded text, status compared in a component, copied header team, hand-made
  table or dialog, browser storage…) with the base version of each changed file and fails only on a new violation.
- Every commit runs the same on its own content (`.githooks/pre-commit`, a few seconds, no tests). Never skip
  it with `--no-verify`; a justified exception is `// eslint-disable-next-line local/<rule> -- <reason>` or
  `# noqa: BLE001 - <reason>`.
- A mistake that comes back and has a fixed shape in the code becomes a rule there, with a case in
  `lint-rules.test.mjs`, instead of one more line in these files.
- Backend (in the service's venv):
  `ruff check --select C901,PLR0913,PLR0915,BLE001,S110,S112 <files>` (complexity, >5 args, >50
  statements, errors caught too widely or dropped).
- Other frontend apps: the same three eslint rules by hand (`--rule` max-lines-per-function 50,
  max-params 5, max-lines 600) on the changed files.
