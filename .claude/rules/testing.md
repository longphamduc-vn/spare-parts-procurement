---
paths:
  - "**/*.test.{ts,tsx}"
  - "**/tests/**"
  - "services/frontend/procurement-web/scripts/**"
---

# Tests

- procurement-web: check with `npm run check:changed [-- <my files>]` while working and
  `-- --full` once before the commit. It runs eslint (warnings too), the clean-code limits against
  the base, tsc and the related tests plus the i18n/conventions guards, with 2 workers.
  New untracked test files are not among the related tests: run them with `npx vitest run <files>`.
- Python services: `python scripts/check_py_changed.py [<my files>] [--full]` from the repo root.
- No `Array.prototype.at()` in procurement-web, tests included: the TS lib is ES2020, so vitest
  passes and only tsc fails; write `slice(-1)[0]`.
- A component test that renders `LanguageProvider` crashes on `localStorage`: mock `useLanguage`
  with `translator('en')` (as `Sidebar.test.tsx`).
- A hook mock must return the same function each render (`const getToken = () => 't'` outside the
  mock): a new one per render reruns effects, and the load never ends.
- Python pytest without `-q` (pyproject sets it; a second one hides the summary); read the exit code.
- Full vitest times out at random when the machine is loaded: rerun with 2 workers before
  suspecting the change (`check:changed` already does).
