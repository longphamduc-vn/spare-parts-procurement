# Lessons learned (general)

Lessons with no better topic file. See `self-learning.md` for how this file grows.

## Asking and scope
- Before gating an action on several permissions, check which role holds them all: two held by
  different roles locked out every default role. Ask who should do it and give it one permission.
- When a request could mean two things and one of them deletes code or data, ask with the concrete
  list of what would go: a guess here is expensive to undo.
- Ask before removing an API, screen or handler just because nothing calls it today: the user may
  plan it ("not used yet" is not "unused"). Label such things "not used yet".
- "Can we …?" with screenshots asks for a proposal: answer with the plan and wait for the go-ahead
  before editing code. "Chưa code" means the same for every file, rules and docs too: show the
  draft in chat first.
- When the user says data is blank or wrong, measure it (columns, empty cells, which source answers)
  before proposing a fix: the cause is often not where it looks.

## Checks
- Never put `git commit` in the same command as the tests (`vitest | grep`, `;`, `&&` after a grep): the
  pipe returns grep's status, so failing tests were committed twice. Run the tests, read the result, then commit.
  Likewise `npm run typecheck | tail; echo $?` prints tail's status: read the output, or skip the pipe.
- No `Array.prototype.at()` in procurement-web, tests included: the TS lib is ES2020, so vitest passes
  and only `tsc` fails; write `slice(-1)[0]`.
- A component test that renders `LanguageProvider` crashes on `localStorage`: mock `useLanguage` with
  `translator('en')`, as `Sidebar.test.tsx` does.
- A test mock of a hook must return the same function each render (`const getToken = () => 't'`
  outside the mock): a new one per render reruns effects that depend on it, and the load never ends.
- Run the Python services' pytest without `-q`: their pyproject already sets `-q`, and a second one hides
  the pass/fail summary line, so a run looks silent; read the exit code as well.
- Run eslint on the changed files without `--quiet` too: unused imports are warnings, and `--quiet`
  hid ones a refactor left behind.
- Never run `prettier --write`: the repo has no prettier config, so it rewrote a whole file to double
  quotes. Edit by hand and keep the file's style.
- After a scripted edit (python/sed cutting a block out), read `git diff --stat` before the tests: a cut
  that ended at the wrong line once dropped the next method, and 52 tests failed.
- Anonymising by a list of known words misses what nobody listed (webmail form fields slipped
  through): first inventory every external integration (env names, clients), read each module
  whole, and scan by shape (.jsp/.aspx paths, form field names, Korean text), not by the list.

- Before saying something on a screenshot is not from the app, search for how it looks (colour,
  `fixed` position, shape) in every component: the numbered green circles were the Review & Guide
  widget's approved pins (`components/review/ReviewWidget.tsx`).

## Running services
- Full `vitest run` times out at random when the machine is loaded (other sessions): if a different
  test fails on each run, rerun with 2 workers (`--poolOptions.threads.minThreads=1 --poolOptions.threads.maxThreads=2`
  and the same for forks) before suspecting the change.
- A running Python service does not reload: after changing its code, say that it must be restarted
  (run.sh / run.ps1) and verify against a fresh process, not the old one. Files read per request
  (such as an HTML page) update at once and can hide that the API behind them is stale.
- Restart the local stack (when the user asks): SIGINT the `run.sh` process (its trap stops the 4
  services), then `setsid nohup ./run.sh > logs/run.log 2>&1 < /dev/null &` and wait for
  "All 4 Services Are Up" in `logs/run.log`. `.env` changes need this restart.
- A screen that loads data shows the error when the load fails; a silent empty table reads as "no data".

## Git with parallel sessions
- Other sessions may work and commit in the same repo at the same time, and may have files already
  staged. Commit with explicit paths (`git add <new files>`, then `git commit -m ... -- <paths>`), never a bare `git commit`
  after `git add`; check `git diff --cached --name-only` first. Never `git add -A` at the repo root.
- `git commit -- <paths>` commits the WORKING TREE copy of those paths, not what is staged. When
  another session edits the same file (translations.ts is the usual one), that commits its
  unfinished work. In that case commit from a private index: `export GIT_INDEX_FILE=<scratch>/idx;
  git read-tree HEAD`, add each of my files as a blob (`git hash-object -w` + `git update-index
  --add --cacheinfo`; the shared file as HEAD plus only my change), test that snapshot
  (`git checkout-index -a --prefix=<scratch>/`, symlink node_modules), commit with the same
  GIT_INDEX_FILE. Never write into the shared index: the other session may have files staged there
  (its staged translations.ts was overwritten once this way).
  Afterwards the shared index still holds my files' old version (`MM` in git status), and a bare
  commit by another session would revert them: `git reset -q -- <my paths>` (only those).
- Re-read HEAD right before restoring an older version of a file: the other session may have
  committed the newer one in the meantime (a restore once dropped texts that had just been committed).
- Changes in the tree that are not mine: leave them, mention them in the reply.
- At the start of a task, `git log --oneline -3 -- <files I committed earlier>`: a later commit from
  another index can silently revert my work (it once took back an export and its texts).

## Real EMS vs simulation
- Real and simulated EMS run the same web and API code: only `EMS_BASE_URL` (ems-simulation vs real
  EMS) and the FDM settings differ. `isSsoDataMode() === false` in the web is signed-out/tests, not
  the simulation: do not read `!ssoMode` branches as "simulation behaviour".
- Search screens over EMS data offer only the conditions EMS itself searches by (Q-Code list,
  category); no extra filter dropdowns over the loaded rows: EMS is too large to filter that way,
  and such filters look like EMS queries while only narrowing a pasted list.
- EMS search by conditions (planned, not built): the item-popup item popup `purchasing.item.popup_retrieve` takes
  `item` (with `%`), `itemDescription`, `maker`, `makerPart`, `itemCategoryId`, `itemType` in
  `ds_Search` (real capture); stock-status only a category or a code list. Check `%` support on real EMS first.

## Item catalogue
- Only EMS price status UP001 (registered price) is a price: every other status (RFQ requested / in
  progress / complete, None Price, None RFQ, blank) is "no price". Use `hasPrice()` (qcodeVerdict),
  never a local list of codes. No price warns, it does not block: LEC still needs the line to ask for a quote.
- Never show "no price" as a price: show `displayPrice()` (registered, else reference price, else the
  lowest other site's price, with its source) or "—" (`PriceText`).
- The catalogue is the whole EMS item list: list the categories (`item-category-list`), then crawl
  each one (`item-category-items`), i.e. the Settings > Items sync. Q-codes already stored may be
  only samples or lookups: never treat them as the list to refresh.
- Signed in, `lookupQCode` knows only the codes in use: a screen that judges typed or imported codes
  reads the unknown ones first (`useItemCheck`, which calls procurement-api), else real EMS codes show as "not in catalog".
- Never start a long EMS job (crawl, sync, bulk refresh) on my own, even to test it: the user wants
  each step started by hand from the screen, with its settings editable there.
