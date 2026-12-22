# Lessons learned (general)

Lessons with no better topic file (see `self-learning.md`). Topic files load with their paths:
`testing.md`, `ems-and-items.md`, `frontend-ui.md`, `i18n.md`, `sample-data.md`, `clean-code.md`,
`config-and-hardcode.md`.

## Asking and scope
- Gating one action on several permissions locked out every role: ask who does it, give it one permission.
- A request that could mean two things, one of which deletes code or data: ask, listing what would go.
- "Not used yet" is not "unused": ask before removing an API, screen or handler nobody calls.
- "Can we …?" (often with screenshots) asks for a proposal; "chưa code" means no file edits at all,
  rules and docs included: show the draft in chat and wait.
- A remark repeated after I said "it already works" is a request: first ask which record the value belongs to (models went on the EM No, then had to move to the line).
- Data reported blank or wrong: measure it (rows in the database, which source answers) before a fix;
  a screenshot of an edit screen may show an unsaved draft, not the stored rows.
- Before saying something on a screenshot is not from the app, search its look in every component.

## Working fast
- Small feature (under ~5 files): no plan document, the plan goes in chat. One feature per session.
  A larger request (new sync, screen, import/export): plan in chat before the first edit, easy part included.
  A small edit (a column, a label): one question at most, one short test, no revert-proof run:
  a column removal took far too long with two questions, a test rewritten twice and a stash check.
- Check only the changed files while working (`testing.md`); the full suite runs once, before commit.
- Never put `git commit` in the same command as tests or a pipe (`| grep`, `| tail` return their own status).
- Scripted edits: match the file's line endings (`run.sh`, `.env` are CRLF, `.env.example` LF; Git Bash `sed -i` turns CRLF into LF: edit in Python bytes), then read `git diff --stat`.
- When migrating an existing component or modal, proactively audit its default state, hardcoded prototype options, and hardcoded UI text (replace with context data and `t()`) in the same pass instead of only swapping the wrapper.
- Never `prettier --write` (no repo config: it rewrote a whole file). Edit by hand in the file's style.

## Data
- procurement-web, signed in, the server is the only source of a list, empty included: a browser copy kept as a
  fallback showed people already deleted from the database. Browser lists are for signed-out/tests.

## Running services
- A running Python service does not reload: say it needs a restart and verify on a fresh process.
- Restart the stack only when the user asks. Windows: stop the running `.\run.ps1` (Ctrl+C in its
  window; a new start frees only the ports it now uses: after a port change, stop the old listener), then `.\run.ps1 start -NoBrowser` and wait for
  "ALL 4 SERVICES HAVE STARTED SUCCESSFULLY". From my shell, run it in its own window
  (`Start-Process powershell -ArgumentList '-NoExit','-File','run.ps1','start','-NoBrowser'`): in a
  background task it cannot wait for Ctrl+C and stops every service. `.env` changes need it.
  Its window is not readable from here: check procurement-api on :8100 (`/health`), not :8000 (ops-workflow).
