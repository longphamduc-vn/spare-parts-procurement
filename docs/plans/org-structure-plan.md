# Plan: organisation structure from EMS (Department › Team › Part › Unit › Process)

Status: steps 1–4 done (`9e060a6` API, `65cab30` import permission, `e489920` web data layer,
`75ecab5` People, `8933d9d` Organisation and People pages); step 5 docs done (section 11 of
`docs/procurement-api-design.md`). Decisions come from the user (2026-12-14); open points are marked **OPEN**.

Decisions taken while building:
- Import permission `master.org.import` = LEC and super admins (dry run and apply); ADMIN gets 403.
- `personnel.process` is kept as the **current process**, beside the list `processes` ("" or one of it).
- The "Not in EMS" filter chip marks an entry without an EMS department name (confirmed by the user).

Read first: `CLAUDE.md`, `docs/PROJECT_CONTEXT.md`, `.claude/rules/frontend-ui.md`, `i18n.md`,
`clean-code.md`, `sample-data.md`, `lessons.md`, `parallel-sessions.md`.

## 1. What the user wants

The organisation is pasted (or imported) as one table and replaces what is stored:

| Department (EMS) | Team (EMS) | Part (EMS) | Unit (EMS) | Process (typed) | Budget Team |
|---|---|---|---|---|---|
| Department of PO Process | PO Module Technology Team 2 | DB/BD Part | DB/BD Unit | DB | PO Module Technology Team 2 |
| Department of PO Process | PO Module Technology Team 2 | DB/BD Part | DB/BD Unit | BD | PO Module Technology Team 2 |
| Division of Business Support | Purchase Team | | | | |

Rules decided:
- Department, Team, Part and Unit come from the EMS department list (`common.popup.retrieve_owing_department`,
  workflow `department-directory-search`). Names must match EMS **exactly** (no trimming of inner
  spaces, no case folding); otherwise the row is an error.
- A Department that is not in EMS is **skipped**: the team is kept without a department, no error.
- Parent rule: the parent of an EMS entry is its **budget department, unless that is itself**.
  EMS gives no Part → Team or Team → Department link: those come from the pasted row.
- Process is typed by hand and belongs to a **Unit** (one row per Unit–Process pair).
- **Budget Team** is stored on the **Team, Part and Unit**. It starts as the EMS budget department
  (for the Unit, the pasted value), and an ADMIN may change it later. When it differs from the EMS budget department,
  the UI shows both (warning only).
- A row with only Department and Team is a support team (no part, unit or process).
- Pasting **replaces the whole stored organisation** (after a preview and a confirm).
- People: an **Engineer has a list of processes** (was one), which **may be empty**. A
  **Technician** sees the whole part and for now only reads (view only).
- The screens are built in the new Settings screen, in the layout of Part Lookup / Registration:
  `docs/plans/settings-redesign-plan.md`.

## 2. Data model (procurement-api)

One migration (`0030_org_from_ems`; check the last number in `migrations/versions/` right before
creating it, another session may add one).

| Table | Change |
|---|---|
| `department` | unchanged (code = EMS department code; `kind` TECH/SUPPORT kept, set by hand) |
| `team` | `code` = EMS department code of the team (today a typed code + `department_code`); keep `dept_code` → `department`; add `budget_code`, `budget_name`, `ems_budget_code` |
| `part` | `code` = EMS code, `team`; add `budget_code`, `budget_name`, `ems_budget_code` |
| `unit` | add `processes` (JSON list of process codes), `budget_code`, `budget_name` (editable by ADMIN), `ems_budget_code` (last value read from EMS, for the warning) |
| `process` | unchanged; created on import when a code is new (name = code, edited later) |
| `part.processes`, `team.processes` | **derived**: recomputed on every org save as the union of their units' processes; read-only in the UI. Readers (scopes, EM No checks) keep working unchanged |
| `personnel` | `process` (string) → `processes` (JSON list); role list gains `TECHNICIAN` (`PERSONNEL_ROLES`) |

Data migration: `processes = [process]` when `process` is set. The database is empty today, so
there is no real data to convert, but the migration must still be correct.

## 3. Backend

**Import endpoint** in `api/routes/master_data.py` + logic in a new `org_import.py` (keep
`master_data.py` under the size limit):

- `POST /api/v1/master/org/import?dry_run=true` with `{rows: [{department, team, part, unit, process, budget_team}]}`
  returns a preview: the tree that would be stored, and per row `errors` (name not in EMS, unit
  without part, part without team, ...) and `warnings` (Department skipped, Budget Team ≠ EMS budget).
- `dry_run=false`: same checks; refuses when any row has an error; otherwise replaces Department /
  Team / Part / Unit / Process links in **one transaction**.
- EMS lookups go through `OpsflowDirectory.search_departments` (never EMS directly). Look up each
  distinct name once; the workflow already loads budget departments of the rows it finds.
- Replace safety: an entry that disappears but is still used (people, EM Nos, requisitions,
  item stock) blocks the import with the list of uses (reuse `_used_by` / `_counted`). Nothing is
  deleted silently.
- Permission: `master.org.import` (LEC; super admins have every permission), dry run and apply
  alike; not ADMIN or the other roles (decided by the user).
  Budget Team edit: a new permission `master.budget.edit` = `{ADMIN: ALL}`.

**People** (`personnel.py`, `positions.py`, `scopes.py`, `auth/permissions.py`):
- Engineer: `processes` must be a subset of their part's processes (part processes = union of its
  units). An empty list is allowed and keeps today's meaning of "no process": in `PROCESS` scope
  the engineer may only act on items marked common in the department (`scopes.check_process`).
- The user's current position (`positions.py`, the process they work on now) must be one of their
  `processes`; an Engineer with several processes chooses the current one as today.
- Scope `PROCESS` keeps meaning "the current process" (no change in `scopes.py` beyond the list check).
- `TECHNICIAN`: personnel role only; their app role stays `VIEWER` (read only). Add it to the
  role lists and labels; no write permission in the matrix.

Tests (pytest): exact-name matching, Department skipped, budget-parent rule (unit → team and unit
→ part cases), support-team row, replace with an entry still in use (blocked), derived
part/team processes, migration of `process` → `processes`, Engineer processes subset check,
TECHNICIAN has no write permission. EMS through the simulator fixtures / a mock transport.

## 4. Frontend (procurement-web): reuse what Settings already uses

The screens are built in the **new Settings screen** (`docs/plans/settings-redesign-plan.md`,
section Organisation, then People), not in the old `OrganisationTab`. The table below lists the
pieces to reuse inside that layout.

| Need | Use (existing) | Do not |
|---|---|---|
| Paste / Excel import with template, column help, preview step | `common/ImportDialog` (as `RuleImportModal`, `SubstituteImportModal`, `PersonnelExcelImportModal`) | write a new modal |
| Parse pasted TSV / xlsx | `utils/csv.ts`, `utils/xlsx.ts`, the import helpers in `utils/importErrors.ts` | parse by hand |
| Preview tree and the org view | the existing Team › Part › Unit tree of `OrganisationTab` (`masterUi`: `CodeTags`, `ActiveBadge`, `ViewSwitch`) and `OrganisationGrid` on `grid/DataGrid` | a second tree component |
| Confirm "replace everything" | `common/Confirm` (danger), listing counts that will be added / changed / removed | `window.confirm` |
| Errors and result | `Toast` for the result, `SaveErrorBanner` for a failed save, row errors inside the preview | silent catch |
| Data and saving | `MasterDataContext` (reload after import), `services/masterApi.ts` (new `importOrg`) | fetch in the component |
| Budget Team edit (ADMIN) | a field in the team / part / unit drawer of the new Organisation section (`common/Drawer`), gated by a new flag `editBudget` in `utils/permissions.ts` | a role check in the component |
| Unit processes | `CodeTags` + the process picker already used for part processes | free text |
| Texts | `t('org.import.*', '...')`, en and vi in `i18n/translations.ts` | hard-coded strings |

People (`PersonnelTab.tsx`, `PersonnelModal.tsx`, `PeopleGrid.tsx`, `PersonnelSection.tsx`,
`UsersRolesTab.tsx`, `services/personnelSync.ts`, `types/personnel.ts`):
- `process` → `processes`: multi-select limited to the part's processes (same picker as above);
  filters and Excel export/import of people use the list (`utils/personnelImport.ts`).
- Role `TECHNICIAN` in the role select, label in `utils/permissions.ts` style maps and i18n.

Colours and layout follow `frontend-ui.md` (slate / blue-600 / amber warnings / rose errors).
Files over ~600 lines (`OrganisationTab.tsx` is 472, `OrganisationGrid.tsx` 516): put the
import in its own `OrgImportModal.tsx` and a hook `useOrgImport.ts`, do not grow those files.

## 5. Working with other sessions

- Check `.claude/sessions/` first. The ops-portal session claims `routes/`, `layout/Sidebar.tsx`,
  `layout/Header.tsx`, `components/ops/`, `views/ops/`: this plan does not need any of them.
- Shared files touched here: `i18n/translations.ts`, `utils/permissions.ts`,
  `auth/permissions.py`, `models/__init__.py`, migrations. Claim them only for the edit, re-read
  before editing, commit with a private index if another session has them dirty (`lessons.md`).
- Components are shared: if a common component needs a new prop, add it backwards compatible and
  keep its existing tests green; do not fork a copy.

## 6. Steps (one commit each, tests with each)

1. Migration + models + derived part/team processes + `TECHNICIAN` + `processes` for people (API only).
2. Import endpoint with dry run and replace; Budget Team permission.
3. Web: People screens use `processes` and `TECHNICIAN`.
4. Web: `OrgImportModal` (ImportDialog) with preview tree, confirm, reload; Budget Team in the drawers.
5. Docs: `docs/procurement-api-design.md` (org section), rule lines in `sample-data.md` if test
   fixtures change.

Checks before each commit: procurement-api `pytest`; procurement-web `npm run lint`, `typecheck`,
`test`, `build` (translations and conventions guards included).

## 7. Open points

- **OPEN**: Lines stay on Team (`team.lines`); the paste has no Line column.
