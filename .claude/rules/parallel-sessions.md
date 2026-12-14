# Parallel sessions: a task list per session

Several sessions work in this repo at the same time, on the same working tree. They coordinate
through `.claude/sessions/` (not committed): one file per session, so no two sessions write the
same file.

## At the start of every task (before the first edit)
1. Read every file in `.claude/sessions/`. A session whose `updated:` is more than 2 hours old,
   or whose status is `done`, holds nothing.
2. Create or update your own file `.claude/sessions/<HHMM>-<topic>.md` (time you started, a short
   kebab-case topic, e.g. `0412-fdm-simulation.md`), in this form:

   ```markdown
   status: active            # active | waiting-user | done
   updated: 2026-12-13 04:12
   goal: Simulated FDM drawings in ems-simulation
   claims:                   # paths you will edit (folders end with /)
     - services/backend/ems-simulation/src/ems_sim/fdm/
     - .env.example
   tasks:
     - [x] read the FDM client
     - [ ] routes and PNG
     - [ ] tests, commit, push
   notes: needs a restart of ems-simulation at the end
   ```
3. If a path you need is claimed by another active session: do not edit it. Work around it,
   wait, or ask the user. Shared files (`.env.example`, `docker-compose.yml`, `CLAUDE.md`,
   `.claude/rules/*`, `package.json`, lock files): claim them only for the moment of the edit,
   keep the edit small, and read the file again just before editing.

## While working
- Tick tasks and refresh `updated:` at each step; add a path to `claims` before editing it.
- Commit only your own paths (`git commit -m ... -- <paths>`), see `lessons.md`.
- Actions that touch every session ask the user first, and are written in `notes` of your file:
  restarting the stack (`run.sh`), changing `.env`, deleting or resetting databases, `git pull`,
  rebase or anything that rewrites the working tree.

## At the end
- Set `status: done` and empty `claims`. Leave the file: it is the record of what this session
  did until someone clears old files (done files older than a day may be deleted).
