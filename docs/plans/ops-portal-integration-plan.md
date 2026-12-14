# Plan: move ops-portal into procurement-web (super admin only)

Status: planned, not started. Decision: the operator console (ops-portal, port 5174) becomes an
"Operations" area of procurement-web, open to super admins only. When it is done, ops-portal is removed.

Read first: `CLAUDE.md`, `docs/PROJECT_CONTEXT.md`, `.claude/rules/frontend-ui.md`, `i18n.md`,
`clean-code.md`, `lessons.md`, `parallel-sessions.md`.

## 1. Why and the main rule

- One app, one login (SSO), one look. Operators no longer need a second URL and API key.
- **The browser never talks to ops-workflow.** Today ops-portal sends `X-API-Key` from the browser
  (`VITE_API_KEY`) straight to ops-workflow (port 8000), with scopes up to `admin` and
  `database:read`. After the move, every call goes through procurement-api, which checks the user
  and calls ops-workflow with a key kept on the server.

## 2. Who may use it: the existing super admin mechanism

How it works today (no change needed to the mechanism):
- Super admins are the SSO login names in `PROCUREMENT_API_SUPER_ADMINS` (`auth/roles.py`).
- Permissions are a matrix in `procurement-api/src/procurement_api/auth/permissions.py`;
  `scope_of(..., super_admin=True)` returns `ALL` for every permission.
- Routes check with `require("<permission>")` (`api/auth.py`).
- The web gets `permissions` in the session and turns them into flags in
  `procurement-web/src/utils/permissions.ts` (`permissionsFor`); screens show or hide by flag.

Add three permissions **with no role in the matrix** (so only super admins have them):

| Permission | Covers |
|---|---|
| `ops.read` | dashboard, runs list, run inspector (steps, logs, wire, approvals list), workflow catalogue, connector health |
| `ops.run` | trigger, replay, cancel, decide approval, delete run / logs / all runs, reload workflows |
| `ops.database` | database view (tables, query) |

Web flags: `readOps`, `runOps`, `readOpsDatabase` in `permissions.ts` (with tests in
`permissions.test.ts`). Screens use the flags, never `session.is_super_admin` directly. Later,
giving ADMIN read access is one line in the matrix (`"ops.read": {ADMIN: ALL}`).

## 3. Backend: procurement-api proxy

New module `procurement_api/ops_console.py` (client) and router `api/routes/ops.py`, prefix
`/api/v1/ops`. Follow the client pattern of `directory.py` (shared `httpx.AsyncClient`, timeouts,
one call-log line per call, errors mapped to `AppError`), and send `run_context` with triggers.

Settings: a separate key `PROCUREMENT_API_OPSFLOW_ADMIN_KEY` (scopes `runs:read`, `runs:trigger`,
`runs:delete`, `approvals:decide`, `workflows:reload`, `database:read`) next to the existing
`opsflow.api_key`, so the normal key keeps its small scope set. Empty key: the ops routes answer
503 with a clear message, and the web shows it. Add it to `.env.example` and `.env.real.example`.

Routes (mirror of `ops-portal/src/api/client.ts`):

| procurement-api | ops-workflow | Permission |
|---|---|---|
| `GET /ops/health` | `/health` | `ops.read` |
| `GET /ops/workflows` | `GET /workflows` | `ops.read` |
| `POST /ops/workflows/reload` | `POST /workflows/reload` | `ops.run` |
| `GET /ops/runs?status&workflow_name&limit&offset` | `GET /runs` | `ops.read` |
| `GET /ops/runs/{id}`, `/steps`, `/logs`, `/approvals` | same | `ops.read` |
| `POST /ops/workflows/{name}/runs` | same (idempotency key passed on) | `ops.run` |
| `POST /ops/runs/{id}/replay`, `/cancel` | same | `ops.run` |
| `POST /ops/runs/{id}/approvals/{step}` | same; `by` = the logged-in user, never from the body | `ops.run` |
| `DELETE /ops/runs/{id}`, `/ops/runs/{id}/logs`, `/ops/runs` | same | `ops.run` |
| `GET /ops/database/tables`, `/ops/database/query` | same | `ops.database` |
| `GET /ops/connectors/health` | new: server-side check of EMS / SSO reachability | `ops.read` |

- Pydantic response models at the edge (no `Any` passed through unchecked); keep ops-workflow's
  field names so the ported types stay as they are.
- Connector health is done by the server: today `ConnectorsView` calls EMS from the browser
  (including a login path). That goes away. Use logical names only, never real EMS paths.
- Write actions are recorded in the audit/call log with the user.
- Tests (pytest): permission check (non-super admin gets 403 on each group), key missing → 503,
  ops-workflow error → mapped error, `by` of approvals taken from the session. Use a mock transport,
  never a running ops-workflow.

## 4. Frontend: same look, same components

New area `src/components/views/ops/` with route `/ops/:tab` (`routes/config.ts`, `AppRoutes.tsx`,
lazy loaded) and a sidebar entry "Operations" shown only when `readOps`
(`components/layout/Sidebar.tsx`, `NavView` in `types/navigation.ts`). Tabs: Dashboard, Runs, Run
(inspector), Workflows, Connectors, Database (last one only when `readOpsDatabase`).

API: `src/services/opsApi.ts` calling `/api/v1/ops/*` through the same fetch helper and session as
`procurementApi.ts` (no API key, no `VITE_API_KEY`). Port the types of `ops-portal/src/types` to
`src/types/ops.ts`.

**Reuse procurement-web pieces where they fit.** Where a shared piece cannot do the job without
bending it (props for one caller, a second behaviour), skip the sharing: keep ops-portal's piece,
moved under `src/components/ops/` and restyled to the palette. Do not extract new shared
components just for this move.

| ops-portal piece | Use in procurement-web |
|---|---|
| `layout/Header`, `layout/Sidebar`, `App.tsx` shell | the app's `Header` / `Sidebar`; ops is only routes and views |
| `common/StatusBadge` | `common/Badge`, with one status map `utils/runStatus.ts` (like `requisitionStatus.ts`; colours from `frontend-ui.md`: running blue, waiting_approval amber, succeeded emerald, failed rose, cancelled slate) |
| `common/MetricCard` | the stat tiles of `views/DashboardView.tsx` if they fit; else keep `MetricCard` under `components/ops/` |
| run / workflow / table lists | `common/DataTable`, `SortHeader`, `FilterChips`, `FindInput` |
| `modals/TriggerRunModal`, `ReplayModal`, `JsonPreviewModal` | `common/Drawer` (forms) and `common/Confirm` (delete, cancel, replay) |
| tab bars | `common/Tabs` |
| errors (`console.error`, silent `catch {}`) | `Toast` for actions, an error panel for loads (`SaveErrorBanner` style); never a silent empty table |
| `setInterval` polling in `App.tsx` | `utils/autoRefresh.ts`; 2 s while the run is active, slower otherwise, paused when the tab is hidden |
| hard-coded English text | `t('ops.*', '...')` in `i18n/translations.ts`, en and vi with the same keys |

Keep as they are (moved, then restyled to the palette): `dag/DagVisualizer`, `telemetry/*`
(StepDetailInspector, LogConsole, WireDebugger/WireColumns, wireParse/wireXml, stepInspect,
RunOrigin, ApprovalPanel, StepOutputsCard, RunHeader, StepProgressBar), with their tests.
Put them under `src/components/ops/`.

Drop on the way: the mock data and `MOCKS_ENABLED` in `client.ts` (the app ships no sample data),
`any` types, `console.*`, hex colours and `gray/red/green/yellow` classes (use the palette),
`useDatabaseBrowser` stays but calls `opsApi`.

Split big files when they pass the limits in `clean-code.md` (`App.tsx` state moves into an
`OpsContext` or per-view hooks; views ≤ ~300 lines).

## 5. Steps (each one a commit with tests, app working after each)

1. **Permissions + proxy, read only.** Matrix entries, flags, `ops_console.py`, read routes,
   settings key, pytest. No UI yet.
2. **Read-only screens.** Route, sidebar entry, Dashboard, Runs, Run inspector (steps, logs, wire,
   DAG), Workflows. Shared components as above, i18n, vitest for flags, status map, and that a
   non-super admin sees no entry and gets a redirect on `/ops/*`.
3. **Actions.** Trigger, replay, cancel, approvals, deletes, reload, with Confirm and Toast.
4. **Connectors** (server-side health) and **Database** view (`ops.database`).
5. **Remove ops-portal.** Delete `services/frontend/ops-portal`, its start blocks and port 5174 in
   `run.ps1` / `run.sh` / `run.bat`, its service in `docker-compose.yml`, `.env` keys only it used
   (`VITE_API_KEY` …), and update `docs/PROJECT_CONTEXT.md` and the README. Ask the user before
   this step.

## 6. Checks before each commit

- procurement-api: `pytest`.
- procurement-web: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`;
  `src/i18n/translations.test.ts` and `src/test/conventions.test.ts` must pass (update the baseline
  only when totals go down).
- Manual: sign in as a super admin and as an ADMIN who is not one; compare each screen with
  the old ops-portal on the same data before step 5.

## 7. Out of scope

- Changing ops-workflow's API or scopes (only a new key with the scopes above is issued).
- Giving ADMIN or other roles access (one matrix line later, if asked).
- Real-time push (WebSocket/SSE): polling stays.
