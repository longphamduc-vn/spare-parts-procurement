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
- Python services: `python scripts/check_py_changed.py [<my files>] [--full]` from the repo root.
- `--rules` on either script checks the rules only (lint, limits, types, guards / openapi), no
  feature tests: for a rules review while the user has tests off.
- The TS lib is ES2020 (no `Array.prototype.at()`): vitest passes such code, only tsc (in
  `check:changed`) fails it.
- A component test that renders `LanguageProvider` crashes on `localStorage`: mock `useLanguage`
  with `translator('en')` (as `Sidebar.test.tsx`).
- A hook mock must return the same function each render (`const getToken = () => 't'` outside the
  mock): a new one per render reruns effects, and the load never ends.
- Python pytest by hand: without `-q` (pyproject sets it; a second one hides the summary).
- A rejected API mock in vitest: `mockRejectedValueOnce`; a lasting `mockRejectedValue` failed the test
  with its error although the component caught it.
- A backend test that logs in needs a migrated DB (`migrated` fixture or `schema_migrations.upgrade`):
  `create_all` has no `role_level` rows, so the login fails on a foreign key.
- A migration test of a dropped table stops at its revision (`upgrade(url, "0035_contacts")`).
- A Setup page test mocks `useProcurement` (`currentTeam`, `currentProcess`, `teamsList`): `ScopeFilter` reads it.
- A `--full` run that fails a smoke test or the build while another session is testing: rerun that step alone
  first: under load a passing smoke test and the build failed.
- "Worker exited unexpectedly" twice is a test that never ends, not load: find the file missing from the report. A
  `renderHook` that builds an object or `[]` inside its callback reruns the effects until memory is gone.
- A failing test in a tree shared with other sessions: run it on a clean worktree of HEAD and of the commit before mine (`git worktree add --detach`, node_modules as a junction) to see whose it is.
- An error that crosses screens (a rename not followed, deleted rows still shown, a lost button) gets a test in
  `src/test/flows/` with `signIn(role, answer)`; an action added or removed on purpose updates `screenActions.test.tsx`.
- Browser data of a signed-in test is stored under `sso:<key>` (`data/dataMode.ts`): seeded without the prefix it is
  never read and the test passes on nothing. Break the code or the data once to see a new test fail.
- Moving an action into a menu, reshaping the Q-Code box, adding a required cart field or making a list follow
  the header's team/process: run `App.smoke.test.tsx`, whose steps click by role and name (two commits left
  five smoke tests broken this way).
- ems-simulation tests use the simulator's `ems_simulation.db`: rows created there carry the real clock,
  so a test that pins a day checks only generated `WO-S` lines.
