# ops-workflow (`opsflow`) — Component 1: Core Workflow & Integration Engine

> **Management System Component 1**: The resilient backbone, workflow orchestration engine, and external integration layer of the overall Operations Management System.

Configuration is entirely environment driven (see [Configuration](#-configuration)); the root `.env.example` documents every variable.

---

## 🏛️ System Architecture & Component 1 Role

Within the broader Operations Management System, **`ops-workflow` (Component 1)** acts as the central integration engine and ETL/automation pipeline:

```mermaid
graph TD
    subgraph Consumers["Downstream Management System Components"]
        C2["Component 2: Operations Web Portal & Dashboard"]
        C3["Component 3: Incident Management & Alerting"]
        C4["Component 4: Analytics & BI Reporting"]
    end

    subgraph Component1["Component 1: ops-workflow (This Service)"]
        API["Public REST API v1 (/api/v1)<br/>• OpenAPI 3.1 Contract<br/>• Idempotency-Key Support"]
        WH["Outbound Webhooks / Events<br/>• HMAC-SHA256 Signed<br/>• Exponential Backoff & DLQ"]
        RM["Published Read Models / Datasets<br/>• Cursor Pagination<br/>• Filter & Sort"]
        ENG["DAG Engine & Scheduler<br/>• YAML Workflow Definitions<br/>• Parallel Async Execution<br/>• State Machine & Crash-Resume"]
        SEC["Security & Secrets<br/>• SimpleEval Sandbox<br/>• Auto-masking Secrets"]
        CONN["Connector Registry<br/>• Rate Limits & Concurrency Guards<br/>• Read-only Service Whitelisting"]
    end

    subgraph External["External & Legacy Systems"]
        EMS["Legacy EMS (Nexacro XML/SSV)<br/>• Read-Only<br/>• Session Auto-Relogin"]
        EXT_API["REST / HTTP Services"]
        EXT_DB["SQL Databases"]
    end

    C2 -->|"REST API / Python SDK"| API
    C3 <--|"Signed Webhooks"| WH
    C4 -->|"Query Read Models"| RM

    API --> ENG
    ENG --> RM
    ENG --> WH
    ENG --> SEC
    ENG --> CONN

    CONN -->|"Protected Calls"| EMS
    CONN --> EXT_API
    CONN --> EXT_DB
```

### Component Roles & Boundaries

| Component | Scope & Responsibilities | Integration with Component 1 |
|---|---|---|
| **Component 1: `ops-workflow`** *(This Repository)* | • Core YAML workflow execution & DAG scheduling<br/>• External connector gateway (Legacy Nexacro EMS, HTTP, SQL)<br/>• Data normalization & snapshot read-model storage<br/>• Outbound signed webhook events & Prometheus observability | **Host service**: Exposes `/api/v1`, OpenAPI contract, and webhooks. |
| **Component 2: Operations Web Portal** | • Visual monitoring dashboard for operations personnel<br/>• Manual trigger dispatch & workflow inspection<br/>• Interactive approval requests | Consumes **Component 1 REST API** & **Python SDK** via authenticated API keys. |
| **Component 3: Incident Management** | • Automated ticket creation and SLA tracking<br/>• Escalation workflows and on-call paging | Subscribes to **Component 1 Webhook Events** (e.g., `equipment.status.updated`). |
| **Component 4: Analytics & Reporting** | • Historical metrics, trends, and BI dashboards<br/>• Compliance and reliability reports | Queries **Component 1 Datasets** (`/api/v1/datasets/*`) or read views. |

---

## 🚀 Key Features & Architectural Invariants

1. **Isolation Invariant**: The `core/` package never imports concrete connectors (Nexacro, HTTP, SQL). Connectors are plugged in dynamically via registries.
2. **Normalized Results**: All connectors return a standardized `Result(ok: bool, data: Any, error: ErrorInfo | None)`.
3. **Secret Masking & Zero Secrets in YAML**: YAML definitions only reference `${secrets.*}`. Secrets are resolved at runtime and auto-masked from all logs, context traces, and error outputs.
4. **Sandboxed Expressions**: Live expressions (`${steps.x...}`, `${inputs...}`) are evaluated using a restricted sandboxed evaluator (`simpleeval`) without arbitrary code execution.
5. **Read-only Legacy Safeguard**: Nexacro/EMS access enforces strict `allowed_services` whitelisting and concurrency/interval rate limits.
6. **Parallel DAG Scheduling & Crash-Resume**: Independent steps run concurrently via `asyncio`. State changes are committed before step execution, enabling zero-loss crash-resume and replay.
7. **Production Observability**: Native Prometheus-compatible exposition endpoint (`/metrics`) tracking run counts, durations, step statuses, connector latency, and session re-logins.

---

## 📋 Milestone Completion Status

| Milestone | Scope | Status | Acceptance Verification |
|---|---|:---:|---|
| **M0** | Skeleton, tooling, CI, Dockerfile | ✅ Done | `pytest`, `ruff`, `mypy` green; Docker image builds |
| **M1** | Parser, Validator (10 semantic rules), DAG, JSON Schema, CLI validate | ✅ Done | 10 validator rules verified with field paths & suggested fixes |
| **M2** | Context, sandboxed expressions, executor, parallel scheduler, SQLite repository | ✅ Done | Topological scheduling, retry backoff with jitter, crash-resume |
| **M3** | Standard steps (`call`, `transform`, `foreach`, `join`, `db_upsert`), HTTP connector | ✅ Done | Golden workflow runs end-to-end against mock HTTP |
| **M4** | **Nexacro XML Connector**: XML codec, session TTL, `allowed_services`, in-body errors | ✅ Done | Contract tests on real XML fixtures (`pytest -m contract`), auto re-login |
| **M5** | Public REST API v1, API-key auth, read models, `Idempotency-Key`, OpenAPI spec | ✅ Done | Trigger runs, poll status, cursor-paginated datasets, RFC 7807 problem details |
| **M6** | Cron triggers, outbound webhooks (HMAC-SHA256 `X-Signature`), Dead-Letter Queue | ✅ Done | APScheduler cron jobs, signed webhooks with retry backoff & DLQ |
| **M7** | `approval` step, Prometheus `/metrics`, CLI `run`/`replay`, Python SDK | ✅ Done | Full CLI suite, Python SDK client, metrics registry & tests |

---

## 💻 Getting Started

### Local Setup (Virtual Environment)
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

### Running Checks & Tests
```bash
# Lint and format
ruff check .
ruff format .

# Type checking
mypy

# Run full test suite
pytest

# Run only Nexacro EMS contract tests
pytest -m contract
```

### Docker
```bash
# Build production image
docker build -t opsflow:latest .

# Run API server container (data lives in /app/data)
docker run --rm -p 8000:8000 opsflow:latest
```

---

## 🛠️ CLI Usage (`opsflow`)

The `opsflow` CLI provides full control over validation, execution, and replay:

```bash
# Validate workflow YAML against schema and 10 semantic rules
opsflow validate workflows/equipment_status_lookup.yml

# List available workflows in a directory
opsflow list --dir workflows/

# Execute a workflow run locally
opsflow run workflows/equipment_status_lookup.yml --inputs '{"equipment_id": "EQP-01"}'

# Execute with comprehensive dev logging (calls, transforms, wire responses, secret masking)
opsflow run workflows/spare-parts-inventory-audit.yml --dev

# Replay an interrupted or failed run from database
opsflow replay run_01H12345 --db sqlite+aiosqlite:///opsflow.db

# Launch the REST API server (with 100% offline Swagger UI at /docs)
opsflow api --host 0.0.0.0 --port 8000
```

### 🔍 Development Logging Mode (`--dev` / `OPSFLOW_DEV=1`) & File Logging

When developing or debugging workflows, enable dev mode with `--dev` (or `-d`) or by exporting `OPSFLOW_DEV=1`:
```bash
# Output rich dev logging to terminal and default logs/opsflow_dev.log
opsflow run workflows/spare-parts-inventory-audit.yml --dev

# Specify a custom persistent log file destination
opsflow run workflows/spare-parts-inventory-audit.yml --dev --log-file logs/audit_run.log

# Start API server with dev logging and file logging enabled
opsflow api --dev --log-file logs/api_server.log
```

Dev mode outputs rich real-time execution telemetry to your terminal, file, and logger:
- **`▶ STEP`**: Step start, parameters, and step-type badges.
- **`⮞ CALL`**: Connector call details (`connector`, `op`, `params`, `in_datasets`).
- **`⚡ WIRE REQ / WIRE RESP`**: Full wire-level HTTP telemetry (URL, headers, cookies, raw XML body, status code, latency).
- **`⮜ RESP`**: Logical wire responses, dataset names, row counts, and latency in ms.
- **`⚡ TRANSFORM`**: Data transformations (engine, expression preview, item counts in/out).

**Flat rows from `foreach` over Nexacro calls.** Each call returns a dict of datasets, so by default
the step output is one dict per item. `collect_rows: ds_List` returns every row of that dataset from every
call as one list; `merge_first_rows: [ds_Item, ds_Inv, ds_Summary]` returns one row per item with the first
row of each dataset merged (on a repeated column the earlier dataset wins).

**Computed fields in `transform`.** JMESPath cannot do arithmetic, so a transform may add per-row fields with
`compute` (evaluated in order, sandboxed with simpleeval: arithmetic, comparisons, `x if c else y`) and pass
constants with `vars`. Helpers: `num(x, default=0)` (EMS text to number), `blank`, `flag` (Y/N), `coalesce`,
`ceil_to(qty, step)` (round up to MOQ), `ceil`, `floor`, `round`, `abs`, `max`, `min`, `str`, `len`.

```yaml
- id: evaluate_items
  type: transform
  with:
    input: "${steps.join_all.outputs}"
    vars: { org: "${inputs.organization_id}" }
    compute:
      shortage_qty: "max(0, num(target_qty) - num(onhand_qty))"
      order_qty: "ceil_to(shortage_qty, max(1, num(min_order_qty)))"
```
- **`↺ FOREACH` / `⨝ JOIN` / `💾 DB_UPSERT`**: Iteration, relational merge, and database upsert metrics.
- **`🔒 Secret Masking`**: Automatic runtime masking of all secrets and credentials.
- **`📁 File Logging`**:
  - Global aggregated log file (`logs/opsflow_dev.log` or `--log-file <path>`).
  - Isolated per-run log files in `logs/runs/<run_id>.log`.
  - Accessible via REST API endpoint: `GET /api/v1/runs/{run_id}/logs`.

---

### 🔌 Connecting to Real Nexacro EMS (Troubleshooting & Best Practices)

When replacing `ems-simulation` with a real enterprise EMS backend:

```yaml
connectors:
  ems:
    type: nexacro
    base_url: https://real-ems-host:8443
    format: xml
    verify_ssl: false         # Bypass self-signed internal enterprise SSL certificates
    follow_redirects: true    # Automatically follow HTTP-to-HTTPS or proxy redirects
    timeout: 60s              # Increased timeout for slow legacy database queries
    auth:
      login_url: /login.do
      username: ${env.EMS_USERNAME}
      password: ${secrets.EMS_PASSWORD}
      session_ttl: 30m
    allowed_services:
      - /ems/spare_parts/stock_status/search.do
      - /ems/spare_parts/item_detail/retrieve.do
```

**The engine's EMS session (SSO).** The real EMS signs users in through the company SSO. With
`auth: {type: ems}` the connector uses the engine's own EMS session, made by
[`packages/ems-auth`](../../../packages/ems-auth/README.md) (the same login as procurement-api):

* `OPSFLOW_EMS_AUTH_MODE=sso`: SSO agent on this PC -> ssoId -> `common.login.login`; the engine must run on
  the PC where a user is logged in to SSO. `dev`: `common.login.login` with `OPSFLOW_EMS_DEV_SSO_ID`
  (simulator). Empty: same as `PROCUREMENT_API_AUTH_MODE`.
* One session per EMS for the whole engine, reused by every run. It is renewed only when EMS
  answers the login page instead of data (then the call is sent once more), one login at a time;
  after a failed login the next one waits 30 s, then 2 min, then 5 min, and calls fail at once with
  `auth / EMS_LOGIN_BACKOFF` meanwhile (docs/ems-access-plan.md, section 4).
* `OPSFLOW_EMS_MAX_CONCURRENT` (default 3) caps the requests sent to that EMS at once by all runs.
* `GET /api/v1/auth/ems/session` shows the session (no cookie); `POST /api/v1/auth/ems/session/login`
  logs in if needed (scope `edms:auth`). Every SSO / EMS call is in `logs/opsflow-calls.log`.

`spare-parts-replenishment-check` works this way and checks the session first with `stock_management.target_stock.get_priv_flag`.

With `auth: {type: ems}`, a value `"@session.<field>"` in `params` / `in_datasets` is replaced, at call
time, by that field of the EMS user the session is logged in as: `user_id`, `organization_id`,
`employee_number`, `employee_name`, `department_code`, `department_name` (never the ssoId). EMS
screens send `_ems_userId: "@session.user_id"` and `_ems_organizationId: "@session.organization_id"`.

**EMS employee directory** (`common.popup.retrieve_employee`, the EMS employee popup) feeds the dataset
`ems_employees` (key `employee_no`), which people screens read instead of calling EMS:

| Workflow | Trigger | Does |
|---|---|---|
| `employee-directory-search` | manual | One search; needs one of `employee_no`, `employee_name`, `email`, `department`, `department_code` with 3+ characters (an `assert` step stops the run before any EMS call otherwise). Upserts the people found |
| `employee-directory-sync` | cron `30 7 * * 1-5` | One search per department of `department_codes` (default empty: nothing is sent). Weekday mornings, not at night: in `sso` mode the login needs a user logged in to SSO on the PC |

```yaml
connectors:
  ems:
    type: nexacro
    base_url: ${EMS_BASE_URL}
    auth:
      type: ems
```

Without `auth` the connector never logs in: a workflow can still send a session cookie copied from
the browser (`headers: {Cookie: ${secrets.EMS_SESSION_COOKIE}}`). An expired session comes back as the
HTML login page and the call fails with `auth / NOT_LOGGED_IN` (never as an empty result).

**Common Enterprise EMS Issues & Fixes**:
1. **SSL Certificate Verification Failed (`[SSL: CERTIFICATE_VERIFY_FAILED]`)**:
   - Set `verify_ssl: false` under the connector config or export `OPSFLOW_INSECURE_SKIP_VERIFY=1`.
2. **Server Returned HTML / 404 / 500 Instead of XML**:
   - The engine automatically logs the exact raw HTML or text returned by the server under `[WIRE: RESP]` in `logs/runs/<run_id>.log` or console so you can see if Apache/Tomcat/Nginx intercepted the request.
3. **Session Authentication Failure**:
   - Inspect the exact login wire request and server error message under `[WIRE: REQ connector=ems_auth]` in the log file.

---

## ⚙️ Configuration

All settings are read from environment variables by `opsflow.settings` (legacy un-prefixed names in parentheses are still accepted).

| Variable | Default | Purpose |
|---|---|---|
| `OPSFLOW_ENV` (`ENGINE_ENV`) | `development` | Outside development there are **no** built-in API keys and the DB explorer is off by default |
| `OPSFLOW_DATABASE_URL` (`DATABASE_URL`) | `sqlite+aiosqlite:///opsflow.db` | Run store + read models |
| `OPSFLOW_WORKFLOWS_DIR` (`WORKFLOWS_DIR`) | `workflows` | Directory scanned at startup and on `POST /workflows/reload` |
| `OPSFLOW_LOG_DIR` | `logs` | Dev log + per-run log files (`<dir>/runs/<run_id>.log`) |
| `OPSFLOW_WORKER_CONCURRENCY` | `5` | Maximum runs executing at the same time (others queue) |
| `OPSFLOW_ENABLE_CRON` | `1` | Schedule `trigger.type: cron` workflows |
| `OPSFLOW_APPROVAL_SWEEP_SECONDS` | `60` | How often approval timeouts are evaluated (`0` disables) |
| `OPSFLOW_ENABLE_DB_EXPLORER` | dev: `1`, else `0` | Read-only SQLite browser (procurement-web's Operations > Database, through procurement-api) |
| `OPSFLOW_EMS_SIM_DATABASE_PATH` | next to the engine DB | Simulator DB shown in the DB explorer |
| `OPSFLOW_CORS_ORIGINS` | `*` | Comma separated allowed origins |
| `OPSFLOW_API_KEY` / `OPSFLOW_ADMIN_KEY` | – | Operator / admin keys |
| `OPSFLOW_API_KEYS` / `OPSFLOW_API_KEYS_HASHED` | – | JSON maps of extra consumers (`{"<key or sha256>": {"consumer_id": "...", "scopes": [...]}}`) |
| `EMS_BASE_URL`, `EMS_USERNAME`, `EMS_PASSWORD` | `http://localhost:9000` | Used by the bundled workflows via connector placeholders |
| `OPSFLOW_EMS_AUTH_MODE` | `PROCUREMENT_API_AUTH_MODE`, else `sso` | EMS session of `auth: {type: ems}`: `sso` (SSO agent on this PC) or `dev` (simulator; refused in production) |
| `OPSFLOW_EMS_DEV_SSO_ID` | `ops_user` | ssoId of the `dev` login |
| `OPSFLOW_EMS_MAX_CONCURRENT` | `3` | Requests sent to one EMS at once by the whole engine |
| `OPSFLOW_EMS_SSOID_SOURCE` | `PROCUREMENT_API_SSO_SSOID_SOURCE`, else EMS's `/ems/start` | Where ssoId is read after the SSO exchange |
| `EMS_SESSION_COOKIE` | – | Cookie of a logged-in EMS session (secret), for workflows without `auth` |
| `EDMS_HOST`, `EDMS_SSO_HOST`, `EDMS_WS_AGENT_URL` | example hosts | EDMS SSO (`pip install "opsflow[edms]"`) |

Connector configuration in workflow YAML may use `${VAR}`, `${VAR:-default}` and `${secrets.NAME}`; secret values are registered for masking in every log line.

### Authentication & scopes

Send `X-API-Key: <key>` (or `Authorization: Bearer <key>`). The `admin` scope implies all others.

| Scope | Grants |
|---|---|
| `workflows:read` | list / inspect workflows |
| `workflows:reload` | reload definitions from disk (also refreshes cron jobs) |
| `runs:read` / `runs:trigger` / `runs:delete` | inspect, start/cancel/replay, delete runs and logs |
| `approvals:decide` | approve / reject waiting approval steps (assignee list is enforced) |
| `datasets:read` | query published read models |
| `database:read` | DB explorer (only when enabled) |
| `webhooks:manage` | manage own webhook subscriptions |
| `edms:auth` | EDMS SSO endpoints |

In development, `test_api_key` (operator scopes) and `admin_key` (admin) work out of the box.

---

## 🌐 Public REST API v1

The OpenAPI document is committed at [`openapi/openapi.yaml`](openapi/openapi.yaml) and checked against the app in CI (regenerate with `python scripts/export_openapi.py`). Interactive docs: `/docs`.

- `GET /health`, `GET /ready` (checks the database), `GET /metrics`
- `GET /api/v1/workflows`, `GET /api/v1/workflows/{name}`, `POST /api/v1/workflows/reload`
- `POST /api/v1/workflows/{name}/runs` – start a run (`Idempotency-Key`, `?wait=<seconds>` blocks without ever re-running)
- `GET /api/v1/runs`, `GET /api/v1/runs/{id}`, `.../steps`, `.../result`, `.../logs`
- `POST /api/v1/runs/{id}/cancel` – stops the running task; `POST /api/v1/runs/{id}/replay`
- `GET /api/v1/runs/{id}/approvals`, `POST /api/v1/runs/{id}/approvals/{step_id}` – human-in-the-loop gates
- `DELETE /api/v1/runs/{id}`, `DELETE /api/v1/runs`, `DELETE /api/v1/runs/{id}/logs`
- `GET /api/v1/datasets`, `GET /api/v1/datasets/{name}` (cursor pagination), `.../schema`
- `GET|POST /api/v1/webhooks/subscriptions`, `DELETE /api/v1/webhooks/subscriptions/{id}`, `GET /api/v1/webhooks/dead-letters`

### Run lifecycle

`pending → running → success | failed | cancelled | waiting_approval`. Runs left `pending`/`running` by a crash are marked `failed` on the next start. A run in `waiting_approval` resumes (re-using successful step results) when a decision is recorded or when the step's `timeout` elapses (`on_timeout: approve|reject`).

### Read models

`publish.mode` controls how a successful run writes its dataset: `snapshot` (default, dataset replaced atomically), `append`, or `upsert` with `publish.key: [col, ...]`. `db_upsert` steps merge rows by `key` into the dataset named by `table`.

An `assert` step (`with: {that: <condition, same syntax as if>, message: ...}`) fails the run with
`validation / ASSERTION_FAILED` when the condition is false, before the steps that need it.

### Webhooks

Subscriptions are persisted. Events: `run.succeeded`, `run.failed`, `run.cancelled`, `run.waiting_approval`, plus the workflow's `publish.event` on success (`*` = all). Bodies are signed with HMAC-SHA256 in `X-Signature`; undeliverable events are listed under `/webhooks/dead-letters`.

---

## 📦 Python SDK Client

External Python services can interact directly with the Opsflow API using the async SDK:

```python
import asyncio
from opsflow.sdk import OpsflowClient

async def main():
    async with OpsflowClient(base_url="http://localhost:8000", api_key="secret_token") as client:
        # Trigger workflow with idempotency protection
        run = await client.trigger_run(
            workflow_name="equipment-status-lookup",
            inputs={"equipment_id": "EQP-01"},
            idempotency_key="request-uuid-001",
            wait=10,
        )
        print(f"Run finished: {run['status']}")

        # Query published datasets
        dataset = await client.query_dataset("equipment_status", limit=10)
        for item in dataset["items"]:
            print(f"Equipment: {item['equipment_id']} -> {item['status']}")

asyncio.run(main())
```

---

## 📊 Prometheus Metrics

The `/metrics` endpoint exposes metrics ready for Prometheus scraping:
- `opsflow_runs_total{status="...", workflow="..."}`
- `opsflow_run_duration_seconds_sum / count`
- `opsflow_step_executions_total{status="...", step_id="...", workflow="..."}`
- `opsflow_failures_total{kind="...", step_id="...", workflow="..."}`
- `opsflow_connector_requests_total{connector="...", status="..."}`
- `opsflow_connector_latency_seconds_sum / count`
- `opsflow_session_relogins_total{connector="..."}`