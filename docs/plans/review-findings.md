# Project review findings (backlog)

Findings of a whole-project review (2026-12-17), to fix later, most severe first.
Tick an item and name its commit when it is fixed; delete this file when all are done.

State at review time: tsc, eslint, ruff and mypy clean in every service; ops-workflow and
procurement-api tests all pass; procurement-web 701/702 and ems-simulation 197/198 (items 4 and 5).

## 1. Critical: the server does not guard the approval flow
- [ ] `procurement_api/requisitions.py` `save()` only checks that `status` is a known value;
  `FIELD_PERMISSIONS` protects neither `status` nor `reviewStage`.
- Effect: a REQUESTOR who owns a requisition can `PUT` it with `status: "APPROVED"` or `"ORDERED"`
  and change quantity or item after approval. The review flow is enforced only in the browser.
- Fix: a server-side transition table (old status -> new status -> roles allowed), tied to the
  review event that causes it; lock business fields once the requisition leaves `DRAFT`.
- Test: a requestor's self-approval and a field change after approval both answer 403
  (`tests/test_requisitions_api.py` only covers an LEC approving today).

## 2. High: development defaults reach a real deployment
- [ ] `PROCUREMENT_API_ENV` defaults to `development`, which turns on the public dev keys
  (`procurement_admin_key`, `admin_key`, ...). `docker-compose.yml` also defaults to development,
  `OPSFLOW_DEV=1` and `OPSFLOW_ENABLE_DB_EXPLORER=1`.
  Fix: default to production and fail at start when a key is missing; development only by explicit env.
- [ ] CORS falls back to `*` when `PROCUREMENT_API_CORS_ORIGINS` is empty (`sso` mode, `api/main.py`).

## 3. High: no CI
- [ ] No pipeline runs lint and tests; items 4 and 5 reached `main` unnoticed.
  Fix: a workflow that runs `check_py_changed.py --full` per Python service and the procurement-web
  lint, typecheck, tests and build.

## 4. Medium: ems-simulation reads the real clock in a fixed-today test
- [ ] `tests/integration/test_po_month_lists.py::test_no_date_lies_after_today` fixes today at
  2026-12-15 but gets a date of 2026-12-17: some generated line uses the real date instead of
  `po_lists._today`. A code bug, not a test bug; it fails again every day.

## 5. Medium: flaky procurement-web smoke test
- [ ] `src/App.smoke.test.tsx:328` times out in the full suite and passes alone (18/18).
  Fix: split the long flow or wait for a specific element instead of a longer timeout.

## 6. Medium: outdated docs
- [x] `docs/PROJECT_CONTEXT.md` (read first by every agent): old name `ops-platform`, "5 services"
  (there are 4), procurement-api "Phase 1: skeleton only", procurement-web "no backend yet",
  `setup.bat` / `start.ps1` instead of `run.ps1` / `run.bat`.
- [x] `README.md`: the same `setup.bat` / `start.ps1` commands; `docker-compose.yml` header says
  "all five services".

## 7. Medium: architecture debt
- [ ] Requisitions are stored as free JSON (`dict[str, Any]`): give the core fields a Pydantic
  model so the server can validate them (item 1 follows from their absence).
- [ ] Files over the 600-line limit: `components/dashboard/DashboardBlocks.tsx` (1267),
  `procurement_api/item_status.py` (1214), `api/routes/items.py` (744).
- [ ] procurement-api is a flat package of ~45 modules (`ems_po_*`, `item_*`, `org_import*`):
  group them by domain.
- [ ] 38 Alembic migrations in a few days: squash them before real data exists.
- [ ] SQLite is the default database of a multi-user system: see 9.4.

## 8. Low
- [ ] The login token is kept in `localStorage` (acceptable: no raw HTML is rendered); revisit
  with an HttpOnly cookie if the threat model changes.

## 9. Architecture, scalability and performance
Fits one server, tens of users and thousands of requisitions; not yet several instances or
hundreds of concurrent users. Figures below come from reading the code, not from load tests (9.6).

### 9.1 High: the browser holds all data and runs the business rules
- [ ] On sign-in `ProcurementContext` calls `listAllRequisitions` (`services/requisitionApi.ts`,
  pages of 2000 until all are read); filters, dashboards and review rules (`utils/review.ts`) run in
  memory, and `RequisitionSync` saves whole documents back.
- Effect: server pagination is bypassed, first load and browser memory grow with the number of
  requisitions; users see each other's changes only on reload; root cause of item 1.
- Fix, one screen at a time: action endpoints on the server (`POST /requisitions/{id}/approve`, ...)
  that apply the transition rules, and screens that ask the server for a filtered page.

### 9.2 High under load: logins are serialised
- [ ] `api/routes/auth.py` wraps the whole SSO + EMS login in the global `app.state.login_lock`
  ("the simulated agent answers one handshake at a time"), also with the real SSO. A login takes
  1-3 s with 10-15 s timeouts: 100 users at the start of a shift queue for minutes, one hanging
  login blocks all. Fix: take the lock only when the agent is the simulator.

### 9.3 Medium: in-process state limits the API to one process
- [ ] `ItemSyncManager`, `ItemStatusRefreshManager`, `EmsPoSyncManager`, the daily refresh
  (`app.state`), the `asyncio.Lock`s of `items.py` / `drawings.py` and the ops-workflow cron live in
  memory. Two instances or `--workers 2` run daily jobs twice (double EMS load), locks stop
  working and sync status differs per process.
  Fix: document "one process per service" now; before scaling, move locks and schedules to the
  database (advisory locks) or a single worker.

### 9.4 Medium: SQLite allows one writer
- [ ] With WAL many read but one writes; a sync writing thousands of rows makes requisition saves
  wait and fail with `database is locked` after `busy_timeout` (5 s). Move to PostgreSQL before
  production (SQLAlchemy + Alembic make it simple; check JSON columns and `func.upper`).

### 9.5 Low
- [ ] `requisitions.py` filters on `func.upper(Requisition.requestor_employee_id)`, which skips
  the index: store the id normalised (upper case) when writing.
- [ ] Item detail refresh is sequential with a pause (`item_status.py`): items x pause
  (20k x 1 s = 5.5 h) must fit the night window with the real settings.
- [ ] `SetupView` chunk is 588 KB unzipped (rich text editor): lazy-load the editor if it matters.

### 9.6 Measure before deciding
- [ ] 10k and 50k sample requisitions: first load time and browser memory.
- [ ] 50 concurrent logins on the simulator: queue time behind the login lock.
- [ ] A sync running while users save requisitions: count `database is locked` errors.
