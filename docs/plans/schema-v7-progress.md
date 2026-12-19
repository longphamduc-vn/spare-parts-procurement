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
| 2a | Backend `person` (merges personnel, app_users, contact), `role_level`, `person_process`, `contact_function` / `contact_duty` / `person_duty`, `person_category`, `person_role_log`; old APIs read from it | In progress | |
| 2b | People screen on the new API | To do | |
| 2c | Users & roles screen | To do | |
| 2d | Contacts screen | To do | |
| 3 | Fix the failing checks (People, Organisation, SetupView tests; mypy; sample data) | To do | |

## Checks
- Step 1: Processes tests, i18n guard, tsc, eslint pass. Still failing from before: PeoplePage,
  OrganisationPage, SetupView, personnelImport tests (fixed in 2b / 3); the conventions guard counts
  hex colours in `BrandLogo.tsx`, another session's file.

## Waiting for the user
- Nothing yet. A stack restart with a new database will be asked at the end of 2a.
