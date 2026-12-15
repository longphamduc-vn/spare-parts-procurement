# Parallel sessions

Several sessions may share this working tree. They coordinate through `.claude/sessions/`
(not committed), one file per session. Working alone (every other file `done` or older than 2 hours):
still write the file, but skip re-reading the others until the next task.

## Before the first edit
1. Read `.claude/sessions/*`: a file with `status: done` or `updated:` over 2 hours old holds nothing.
2. Write `.claude/sessions/<HHMM>-<topic>.md`:
   ```
   status: active            # active | waiting-user | done
   updated: 2026-12-13 04:12
   goal: <one line>
   claims:                   # paths I will edit (folders end with /)
     - services/backend/ems-simulation/src/ems_sim/fdm/
   tasks:
     - [ ] ...
   notes: <restarts or questions pending>
   ```
3. A path claimed by another active session: do not edit it; work around, wait or ask. Shared files
   (`.env.example`, `CLAUDE.md`, `.claude/rules/*`, `package.json`, lock files, `i18n/translations.ts`):
   claim only for the edit, keep it small, re-read just before.
4. `git log --oneline -3 -- <files I committed earlier>`: a commit from another index can revert my work.

## Committing
- Explicit paths only: `git commit -m ... -- <paths>`; never a bare commit after `git add`, never `git add -A`.
  New or deleted files go through `commit-snapshot.sh` (`git add`/`git rm` would write the shared index).
- `git commit -- <paths>` takes the working-tree copy. When a path holds another session's edits too
  (read `git diff` of shared files every time: edits come from sessions with no file too), commit with `bash scripts/commit-snapshot.sh -m "<msg>"
  --as <shared path>=<HEAD + only my change> --check "<checks>" <my paths>`: private index, checks
  on the snapshot, shared index reset afterwards; `DRY_RUN=1` stops before the commit. Never write
  into the shared index. Build a private index from the current HEAD and commit at once: one built
  before another session's commit took that commit back (a whole feature was reverted this way);
  the script refuses when HEAD moved.
- Re-read HEAD right before restoring an older version of a file.
- Changes that are not mine: leave them, mention them in the reply.
- Ask the user first, and note it in my file: stack restart, `.env`, deleting or resetting databases,
  `git pull`, rebase, anything that rewrites the working tree.

## At the end
`status: done`, `claims:` empty. Done files older than a day may be deleted.
