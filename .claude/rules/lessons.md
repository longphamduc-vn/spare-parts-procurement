# Lessons learned (general)

Lessons with no better topic file (see `self-learning.md`). Topic files load with their paths:
`testing.md`, `ems-and-items.md`, `frontend-ui.md`, `i18n.md`, `sample-data.md`, `clean-code.md`.

## Asking and scope
- Gating one action on several permissions locked out every role: ask who does it, give it one permission.
- A request that could mean two things, one of which deletes code or data: ask, listing what would go.
- "Not used yet" is not "unused": ask before removing an API, screen or handler nobody calls.
- Small UI consistency work: agree one reference screen with the user first, then one agent and
  targeted checks: three parallel agents and a standard changed twice cost far too many tokens.
- Unifying buttons never removes a visible one (a Template button) without asking.
- "Can we …?" (often with screenshots) asks for a proposal; "chưa code" means no file edits at all,
  rules and docs included: show the draft in chat and wait.
- Data reported blank or wrong: measure it (columns, empty cells, which source answers) before a fix.
- Before saying something on a screenshot is not from the app, search its look in every component
  (the numbered green circles were `components/review/ReviewWidget.tsx` pins).

## Working fast
- Small feature (under ~5 files): no plan document, the plan goes in chat. One feature per session.
- Check only the changed files while working (`testing.md`); the full suite runs once, before commit.
- Run git with `-c core.safecrlf=false` (or `2>/dev/null` on commit): each file's LF/CRLF warning
  otherwise floods the output (one commit printed 46 of them).
- Never put `git commit` in the same command as tests or a pipe (`| grep`, `| tail` return their own status).
- After a scripted edit that cuts a block, read `git diff --stat` before the tests.
- Never `prettier --write` (no repo config: it rewrote a whole file). Edit by hand in the file's style.
- Anonymising: inventory every integration and scan by shape (paths, form fields, Korean text), not a word list.

## GitHub
- Remote `origin` = private `github.com/longphamduc-vn/spare-parts-procurement`. No `gh` on this machine:
  Git Credential Manager holds the login (`GCM_INTERACTIVE=never git credential fill` gives the token for
  the REST API); never print the token.

## Running services
- A running Python service does not reload: say it needs a restart and verify on a fresh process.
- Restart the stack only when the user asks: SIGINT `run.sh`, then
  `setsid nohup ./run.sh > logs/run.log 2>&1 < /dev/null &`, wait for "All 4 Services Are Up". `.env` changes need it.
- A screen that loads data shows the load error; a silent empty table reads as "no data".
- Signed in, the server is the only source of a list, empty included: a browser copy kept as a
  fallback showed people already deleted from the database. Browser lists are for signed-out/tests.
