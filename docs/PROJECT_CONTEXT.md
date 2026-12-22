# PROJECT_CONTEXT.md — Agent & Developer Quick Reference

> **Purpose**: This file provides an immediate, dense architectural and structural summary of `ops-platform`.
> AI agents and developers should read this single file first to understand project boundaries, ports, schemas, and flows without reading individual source files.

---

## 1. Monorepo Map & Responsibilities

```
ops-platform/
├── .env.example                               # Platform-wide environment template
├── docker-compose.yml                         # Unified multi-service runner
├── start.sh                                   # Local development runner
├── packages/
│   └── ems-auth/                              # SSO / EMS login shared by procurement-api (user login) and ops-workflow (EMS session)
├── scripts/external_calls_report.py           # Counts calls to SSO / EMS from logs/*-calls.log
└── services/
    ├── backend/
    │   ├── ops-workflow/                      # Port 8000 (Python FastAPI, SQLAlchemy, APScheduler)
    │   ├── procurement-api/                   # Port 8100 (Python FastAPI, SQLAlchemy async, Alembic)
    │   └── ems-simulation/                    # Port 9000 (Python FastAPI, SQLite, Nexacro XML Mock)
    └── frontend/
        └── procurement-web/                   # Port 8443 (React 18 + Vite + Tailwind, Requisition, replenishment, master data, Operations)
```

| Service | Port | Tech Stack | Entry Point | Key Responsibility |
|---|---|---|---|---|
| `backend/ops-workflow` | `8000` | Python 3.11, FastAPI, SQLAlchemy | `src/opsflow/cli.py`, `src/opsflow/api/main.py` | DAG Workflow Engine, EMS Connector, Read-Models, REST API |
| `backend/procurement-api` | `8100` | Python 3.11, FastAPI, SQLAlchemy, Alembic | `src/procurement_api/cli.py`, `src/procurement_api/api/main.py` | Procurement backend (requisitions, master data, replenishment). Phase 1: skeleton only. Plan: `docs/procurement-api-design.md` |
| `backend/ems-simulation` | `9000` | Python 3.11, FastAPI, Uvicorn | `src/ems_sim/cli.py`, `src/ems_sim/server/app.py` | Nexacro XML/SSV simulator, equipment/inventory/WIP catalog |
| `frontend/procurement-web` | `8443` | React 18, Vite, Tailwind CSS | `src/main.tsx`, `src/App.tsx` | Procurement workspace (client-side state in localStorage; no backend yet) |

---

## 2. Ports & Network Interfaces

| Source | Target | Protocol | Default URL | Description |
|---|---|---|---|---|
| Browser / UI | `procurement-web` | HTTP | `http://<PROCUREMENT_WEB_HOST>:8443` | Procurement Portal |
| `procurement-web` (Operations, super admins) | `procurement-api` | REST / JSON | `/papi/api/v1/ops/*` | Runs, workflows, approvals, connector health, database view; procurement-api calls ops-workflow with `PROCUREMENT_API_OPSFLOW_ADMIN_KEY` (the browser holds no engine key) |
| `procurement-api` | `ops-workflow` | REST / JSON | `http://localhost:8000/api/v1` | (planned, phase 5) trigger runs, read datasets; never calls EMS directly except `common.login.login` for user login |
| `ops-workflow` | `ems-simulation` | Nexacro XML | `http://localhost:9000` | Legacy EMS XML Session & RPC (services by logical name, paths from the endpoint map) |
| External / Alert | `ops-workflow` | Webhook | Outbound HMAC-signed | Event notifications on workflow status changes |

---

## 3. Core Engine Invariants (`ops-workflow`)

1. **Connector Isolation**: `core/` contains generic DAG logic; system-specific code lives strictly in `connectors/` (e.g. `connectors/nexacro/`).
2. **Normalized Data Contract**: All connectors return a standardized payload `{ dataset_id: [...rows] }`.
3. **Execution Pipeline**: `Parser` ➔ `Validator` ➔ `DAG Executor` ➔ `Storage Repository` ➔ `Read Models` ➔ `Webhook Publisher`.
4. **Step Types**: `call` (HTTP/EMS connector), `transform` (expressions/JMESPath), `foreach` (batch iteration), `join` (merge datasets), `approval` (human gate → run status `waiting_approval`), `db_upsert` (merge rows by key into a read-model dataset), `notify` (log-only placeholder).
5. **Runtime** (`opsflow/runtime.py`): owns run tasks (real cancel, `?wait=` never re-runs), pooled connectors, worker concurrency, cron triggers, approval timeouts and webhook dispatch.
6. **Configuration** (`opsflow/settings.py`): environment only; API keys + scopes (`workflows:reload`, `runs:delete`, `approvals:decide`, `database:read`, `webhooks:manage`, `edms:auth`, `admin`).

---

## 4. Key Configuration & Environment Variables

| Variable | Default | Service | Description |
|---|---|---|---|
| `OPSFLOW_PORT` | `8000` | `ops-workflow` | Engine REST API port |
| `EMS_SIM_PORT` | `9000` | `ems-simulation` | Simulator HTTP/XML port |
| `PROCUREMENT_API_PORT` | `8100` | `procurement-api` | Procurement REST API port |
| `PROCUREMENT_API_DATABASE_URL` | `sqlite+aiosqlite:///procurement.db` | `procurement-api` | Procurement DB (migrated by Alembic on `serve`) |
| `PROCUREMENT_API_KEY` / `PROCUREMENT_API_ADMIN_KEY` | dev: `procurement_dev_key` / `procurement_admin_key` | `procurement-api` | X-API-Key authentication |
| `PROCUREMENT_API_AUTH_MODE` | `sso` | `procurement-api` | User login. `sso`: SSO agent on the user's machine (the simulated agent by the service) -> ssoId -> EMS `common.login.login`. `windows` (stand-in while SSO cannot log in other PCs): the browser's Windows account (Negotiate, `GET /auth/windows?h=<id>` through the web's `/papi` proxy; `h` ties the NTLM rounds) -> EMS employee directory by e-mail; needs `PROCUREMENT_API_WINDOWS_DOMAINS`. `sso,windows`: the web tries SSO, then Windows when SSO fails |
| `PROCUREMENT_API_SUPER_ADMINS` | empty | `procurement-api` | Login names that are always ADMIN and alone grant ADMIN (Settings > System > Users & roles) |
| `PROCUREMENT_API_DEFAULT_ROLE` | `REQUESTOR` | `procurement-api` | Role of users nobody granted a role to |
| `PROCUREMENT_API_SSO_SSOID_SOURCE` | empty = EMS `/ems/start` (`gv_SsoId`) | `procurement-api` | Override: `cookie:<NAME>` or `page:<URL>\|<REGEX>`; check with `POST /api/v1/auth/sso/diagnose` |
| `PROCUREMENT_WEB_PORT` | `8443` | `procurement-web` | Procurement web port |
| `PROCUREMENT_WEB_HOST` | empty = `localhost` | run scripts | Address users open the web with (this PC's IP); printed and opened by `run.ps1` / `run.sh` |
| `OPSFLOW_ENV` | `development` | `ops-workflow` | Built-in dev keys only in development |
| `OPSFLOW_API_KEY` / `OPSFLOW_ADMIN_KEY` | dev: `test_api_key` / `admin_key` | `ops-workflow` | X-API-Key authentication |
| `OPSFLOW_DATABASE_URL` | `sqlite+aiosqlite:///opsflow.db` | `ops-workflow` | Run store + read models |
| `EMS_BASE_URL` | `http://localhost:9000` | workflows | EMS endpoint (`http://ems-simulation:9000` in Docker) |
| `EMS_USERNAME` / `EMS_PASSWORD` | empty | workflows | Nexacro login (password masked in logs) |
| `PROCUREMENT_API_OPSFLOW_ADMIN_KEY` | dev: `admin_key` | `procurement-api` | ops-workflow key of the Operations area (operator scopes), kept on the server |

---

## 5. Development Shortcuts & Scripts

- **First-time Setup on New Machine**:
  - Windows: Double-click `setup.bat` (or PowerShell `.\setup.ps1`)
  - Linux/macOS: `./setup.sh`
- **Run All 5 Services**:
  - Windows: Double-click `start.bat` (or PowerShell `.\start.ps1`)
  - Linux/macOS: `./start.sh`
- **Start all via Docker**: `docker compose up -d` (or `.\start.ps1 -Docker` / `./start.sh --docker`)
- **Start all natively**: `./start.sh`
- **Sample data** (simulator only): stop the services, then `.\run.ps1 sample` (or `procurement-api seed-sample`)
  adds `services/backend/procurement-api/seed/sample/*.json` to the procurement DB: only missing rows; refused
  when EMS is the real one.
- **Run Backend Tests**: `cd services/backend/ops-workflow && pytest`
- **Run Procurement API Tests**: `cd services/backend/procurement-api && pytest` (migrations: `procurement-api migrate`; new migration: `alembic revision --autogenerate -m "..."`)
- **Run Simulator Tests**: `cd services/backend/ems-simulation && pytest`
- **Frontend checks**: `npm run lint && npm run typecheck && npm test` (in each frontend)
- **Regenerate OpenAPI**: `cd services/backend/ops-workflow && python scripts/export_openapi.py`
- **Private data**: raw traces / `Data.xlsb` live outside the repo (`../procurement-system-private/`), never commit them.
