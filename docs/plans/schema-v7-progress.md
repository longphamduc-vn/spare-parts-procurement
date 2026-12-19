# Schema v7: progress

Bringing the database and the Settings screens to the agreed design (`org-tables-settings-v7.xlsx`).
Updated after each step. Newest notes at the top of each section.

## Decisions
- `org.ems_name` stays: it is the cached EMS department name (the EMS search takes up to a minute).
- App roles as in v7 (`role_level`): SUPER_ADMIN (from config), ADMIN, LEC, REQUESTOR, VIEWER.
  - APPROVER is renamed LEC; AUDITOR (Lead) becomes the flag `person.is_lead`, which keeps the
    Lead's read scope.
  - Old People roles: ENGINEER -> REQUESTOR, TECHNICIAN -> VIEWER, LEADER -> `is_lead`, LEC -> LEC.
    ENGINEER / TECHNICIAN stay visible as the EMS job title.
- Contact tasks as in v7: PURCHASER (ASSIGN, QUOTE, ACTIVE_PRICE), COST (APPRAISE),
  MASTER_CODE (ACTIVE_CODE). No REPAIR.
- Fresh database, no data migration (stack restart and DB reset asked first).

## Steps
| # | Step | State | Commits |
|---|---|---|---|
| 1 | Processes: `process` without `sort_order`, `is_active`; screen edited in place, one Save, Excel export/import | Done | 06a42db, 7543450 |
| 2a | Backend `person` (merges personnel, app_users, contact), `role_level`, `person_process`, `contact_function` / `contact_duty` / `person_duty`, `person_category`, `person_role_log`; old APIs read from it | Written, not checked | |
| 2b | People screen on the new API | Written, not checked | |
| 2c | Users & roles screen | Written, not checked | |
| 2d | Contacts screen | Written, not checked | |
| 2e | Equipment: `equipment` replaces `em_no`, `production_model`, no `line` table; Equipment screen on it | Written, not checked | |
| 3 | Fix the failing checks (People, Organisation, SetupView tests; mypy; sample data) | To do | |

## Step 2e notes (equipment)
- Written, not committed, no checks run.
- Migration 0046: `equipment` (em_no, line_id read from the code and stored, team_code, process_code,
  machine, unit, assembly, element, maker) and `production_model` (line, process, model,
  is_planned); `em_no` and `line` dropped. Factory, shop, group line and floor are read from the
  code when shown; a machine's budget is its team's (no budget on the machine any more).
- API: `/api/v1/master/equipment` (+ `/bulk`) replaces `em-nos`; `GET /api/v1/master/lines` is read
  from the equipment (processes, teams, machines, models); `PUT /api/v1/master/lines/{id}/models`
  sets a line's models for every process it runs. The line batch save is gone.
- Web: the line drawer shows factory, floor, teams and processes and edits only the models; the
  EM No drawer shows the team's budget (no budget fields); the import has no budget columns and no
  line creation (a new line comes with its EM Nos); the "Budget differs" chip is gone.
- Sample data: `equipment.json` and `line-models.json` replace `em-nos.json` and `lines.json`.

## Steps 2b-2d notes
- Written, not committed, no checks run (no tsc, lint or tests).
- 2b People: the role column is the app role (Requestor, LEC, Viewer, Admin) with a Lead tick;
  a Lead chip; tasks are v7 codes (Purchaser: Assign, Quote, Active price; Cost: Appraise; Master
  Code: Active code); the web keeps its field names and `personnelSync` maps them to v7 names.
  People's EMS department is the code only (`ems_dept_code`); `utils/orgMap` matches it to nodes by code.
- 2c Users & roles: the Lead chip on a user (`is_lead` added to `/api/v1/users`); the role history
  lists role and lead changes by employee number.
- 2d Contacts: the screen keeps its Master Code / Purchaser lists, read from people with those
  tasks; saving or removing one role keeps the person's other tasks (`services/contactsApi.ts`);
  Active in the drawer sets the person active (`is_active` on `PUT /api/v1/contacts/{no}`).
  Cost (Appraise) contacts are set in People only for now.

## Step 2a notes
- 2a web written, not committed, no checks run: the AUDITOR role is gone from the web types;
  the permission table copy has a `LEAD` row used when the session says `is_lead` (as the API);
  the Header's "whole team" box and the Sidebar's Review entry follow `session.is_lead`
  (Sidebar edited on one line: another session's edits are in that file, commit with `--as`).
  Web tests still naming AUDITOR (permissions, progress, sgTarget, App.roles, App.smoke) are left
  for later. People / Users / Contacts types move in 2b / 2c / 2d.
- 2a-3 written, not committed, no tests run:
  - The `contact` table goes (migration 0045). A contact is a person with tasks (`person_duty`);
    item categories in `person_category`; `person.contact_email` / `contact_cc` for addresses.
  - Contacts API: `GET /api/v1/contacts` returns the contacts and the task catalog (functions >
    tasks); `PUT /api/v1/contacts/{employee_no}` sets tasks, categories and addresses (a person not
    in People is added as a Viewer from the EMS pick); `DELETE` removes the tasks, the person stays.
  - Sample data: `contacts.json` merged into `personnel.json` (`categories`), file deleted.
  - Tests left for later at the user's request: `test_contacts_api`, `test_sample_seed` (names list
    still has "contacts"), `test_personnel_api`, `test_users_api`, the requisitions tests (AUDITOR).
- 2a-2 written, not committed, no tests run (the user runs tests only on request):
  - `person` replaces `personnel`, `app_users`, `role_change` (migration 0044); processes in
    `person_process` (default flag), tasks in `person_duty`, role and lead changes in `person_role_log`.
  - A role is kept on the person: it can be granted only to someone in People or who has signed in
    (`USER_NOT_FOUND` otherwise). Signing in adds the person (source LOGIN).
  - People API fields follow v7: `job_title`, `ems_dept_code`, `note`, `contact_cc`, `role` (app role),
    `is_lead`; `team` / `part` are still sent and stored as `org_code`. Granting or removing ADMIN in
    People needs a super admin, as in Users & roles.
  - Role history (`/api/v1/users/role-history`) is by `employee_no` with `field`, `old_value`, `new_value`.
  - Sample data: `users.json` merged into `personnel.json` (login, role, last sign-in).
  - Still to do in 2a: rewrite `test_personnel_api` / `test_users_api` for the new fields, the
    requisitions tests that used AUDITOR (now `is_lead`), then 2a-3 (contacts into `person`).
  - ruff and mypy pass on `src`.

- Screens after the reset, written, not committed, no tests run:
  - Equipment: the derived Factory, Shop, Group line, Floor and the line's Models as table columns;
    the tree's line row says them once.
  - Contacts rebuilt like People: one row per person (tasks, catalog groups, contact e-mail and CC,
    active) edited in place, Save sends the changed rows (`PUT` / `DELETE` per person); Excel and EMS
    menus, Mail, selection bar. The drawer, toolbar, `useContacts` and `usePersonLookup` are gone;
    `DutyChips` is shared with People. Export and Import keep the one-row-per-role file.
    `ContactsPage.test` and `contactModel.test` to rewrite in step 3.
  - Catalog groups dropped at the user's request (v7's open question on `person_category`): migration
    0047 drops the table; contacts handle every group. Mails go to the first active contact of the
    role; the purchase team is the purchasers with the ASSIGN task; without EMS buyers no assignment
    is guessed. Import/export lost the "Catalog groups" column. Tests touching `scope` to fix in step 3.
  - Contacts' Excel menu keeps only Export, one row per person as the grid shows it (tasks, contact
    e-mail, CC, EMS ID, active); Template, Import, `ContactsImportModal` and `contactsImportFormat`
    are gone (contacts are added from EMS and edited in place). EMS helpers moved to `contactsEms.ts`.
  - Master data tabs filter by team and process (`setup/ScopeFilter.tsx`), starting from the header's
    and following it; Reset goes back to the header's. Organisation: the team's branch and the nodes
    working on the process (with the nodes above). Processes: team only (the processes it runs).
    Equipment: the EM No's team and process, table and tree. People: stored team and processes (a row
    being edited stays), people just added from EMS always shown.
  - Settings › Models (master group): one row per line × process × model with a "planned" flag
    (yes/no only, the user's answer to v7's open question). API `GET /master/production-models` and
    `POST /master/production-models/bulk` (all or nothing, 422 `MODELS_INVALID`: LINE_UNKNOWN,
    PROCESS_UNKNOWN, PROCESS_NOT_ON_LINE, MODEL_REQUIRED, DUPLICATE). Grid like People: new rows pick
    line then a process it runs, flag edited in place, Excel export/import, team and process filters,
    planned / not planned chips. The line drawer in Equipment shows models read only with a link;
    `PUT /lines/{id}/models` and `set_models` are gone. Sample: two lines have a model not planned.

## Checks
- Step 1: Processes tests, i18n guard, tsc, eslint pass. Still failing from before: PeoplePage,
  OrganisationPage, SetupView, personnelImport tests (fixed in 2b / 3); the conventions guard counts
  hex colours in `BrandLogo.tsx`, another session's file.

## Rules review (check:changed / check_py_changed --rules, no feature tests)
- Fixed: import order (master_data routes), `log_role` / `set_role` over 5 parameters (now
  `RoleChange`, `Granter`), a mypy `str | None` index, `useContactsEditor` over 50 lines (save in
  `useContactsSave`), `setup.ts` over 600 lines (Models texts in `locales/models.ts`, keys `models.*`),
  the `Problem` banner copied in 4 pages (`setup/ProblemBanner.tsx`), chip strips in Contacts and
  Models on `ChipStrip`, the AUDITOR role still named in `.env.example`.
- Left: 51 tsc errors in old tests (step 3); the conventions guard fails on another session's
  `BrandLogo.tsx` (hex colours) and `Sidebar.tsx` (`nav.*` keys missing).

## Step 3 test plan (when the user asks)
- Simulate a first release on an empty database, in the Setup order, through the API: Processes →
  Organisation → People → Equipment → Models → Contacts → Users & roles. At each step try the
  out-of-order and broken cases and expect a refusal with its code: a team without processes, a
  person on an unknown node, an EM No with an unknown team or process, a model on a line that does
  not run the process, deleting a process or node still used (people, equipment, models), a contact
  without a task.

## Step 3 done (commit b3ddf65)
- Sample data out of the app: personas and processes come from test fixtures (`offlineData`);
  `emNoMasterData.ts` replaced by `src/test/fixtures/em-nos.json` (37 EM Nos).
- Web: tsc clean, 674 tests pass; only the conventions guard fails, on another session's
  `BrandLogo.tsx` and `Sidebar.tsx` edits. Backend: ruff, limits, mypy, openapi, 270 tests pass.
- `tests/test_first_release.py` runs the Setup order on an empty database. Every broken case is
  refused with its code. It found one gap, now closed: deleting the last EM No of a line, or moving
  it to another process, left that line's models without the process (now `IN_USE`).
- Fixed on the way: a login name used twice in a People batch gave a 500 (now `SSOID_TAKEN`).

## Waiting for the user
- A fresh database without sample seed, to try the release order by hand (needs a restart).
