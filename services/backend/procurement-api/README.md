# procurement-api

Backend of `procurement-web`: requisitions, master data and replenishment.
Apart from the user login (`common.login.login`), it never calls the legacy EMS itself: EMS data comes
through `ops-workflow` workflows.
Design and build plan: [`docs/procurement-api-design.md`](../../../docs/procurement-api-design.md).

| | |
|---|---|
| Port | `8100` (`PROCUREMENT_API_PORT`) |
| Stack | Python 3.11+, FastAPI, SQLAlchemy 2 (async), Alembic |
| DB | SQLite by default (`procurement.db`); PostgreSQL by URL + `pip install -e ".[postgres]"` |
| Auth | Users: `Authorization: Bearer <session>` from `POST /api/v1/auth/login` (SSO or test login). Services: `X-API-Key` (`PROCUREMENT_API_KEY`, `PROCUREMENT_API_ADMIN_KEY`) |
| Docs | `http://localhost:8100/api/v1/docs` (Swagger UI, served offline) |

## Run locally

```bash
python -m venv .venv
.venv/Scripts/pip install -e ../../../packages/ems-auth   # SSO / EMS login (local package)
.venv/Scripts/pip install -e ".[dev]"        # Linux/macOS: .venv/bin/pip
procurement-api serve --reload                # applies migrations, then starts on :8100
```

In development (`PROCUREMENT_API_ENV=development`) and with no key configured, the keys
`procurement_dev_key` (web) and `procurement_admin_key` (admin) are accepted. Outside
development there are no built-in keys.

## Commands

| Command | Does |
|---|---|
| `procurement-api serve [--port 8100] [--reload] [--no-migrate]` | Start the API (migrates first) |
| `procurement-api migrate [REVISION]` | Apply migrations (default `head`) |
| `procurement-api downgrade REVISION` | Revert migrations (`-1`, `base`, ...) |
| `alembic revision --autogenerate -m "..."` | Create a migration from model changes (needs `PROCUREMENT_API_DATABASE_URL` pointing at a migrated DB) |
| `python scripts/export_openapi.py` | Regenerate `openapi/openapi.yaml` (a test fails when it is stale) |
| `ruff check src tests && mypy src && pytest` | Lint, type check, tests |

## Endpoints

| Path | Auth | |
|---|---|---|
| `GET /health` | none | Liveness |
| `GET /ready` | none | DB reachable and migrated to head; otherwise `503` |
| `GET /api/v1/me` | key | Who the API key belongs to |
| `GET /api/v1/auth/config` | none | Login mode (`sso` / `dev`) and the codes meaning "log in to SSO first" |
| `POST /api/v1/auth/login` | none | SSO: no body. Dev: `{"sso_id": "..."}`. Returns the session token and user |
| `GET /api/v1/auth/session` | bearer | The current session (401 when expired or revoked) |
| `POST /api/v1/auth/logout` | bearer | Revoke the session |
| `POST /api/v1/auth/sso/diagnose` | dev env, or admin key | Run the SSO steps and report each one (cookie **names**, URLs, status; no secrets) |
| `GET /api/v1/users` | bearer, role ADMIN | Users (signed in or granted a role) and their roles |
| `PUT /api/v1/users/{sso_id}/role` | bearer, role ADMIN | Grant a role `{"role": "APPROVER"}`, also before the first sign-in |
| `DELETE /api/v1/users/{sso_id}/role` | bearer, role ADMIN | Back to the default role |

## Roles

`ADMIN`, `REQUESTOR` (Engineer), `APPROVER` (LEC), `AUDITOR` (Lead, read only), `VIEWER` (read only, the
default): the same names as the web's roles. See docs/plans/permissions-plan.md.
The session (`/auth/login`, `/auth/session`) carries `role` and `is_super_admin`; the role is read
on every session check, so a change applies without signing in again.

* `PROCUREMENT_API_SUPER_ADMINS`: comma-separated login names (`ds_UserInfo.ssoId`, case
  ignored). Always `ADMIN`; their role cannot be changed through the API.
* Granting or removing `ADMIN` needs a super admin (`SUPER_ADMIN_REQUIRED`); any `ADMIN` grants
  the other roles. `ROLE_LOCKED` when the target is a super admin.
* Nobody granted a role: `PROCUREMENT_API_DEFAULT_ROLE` (`VIEWER`).
* Data scopes (`scopes.py`): department / team / part / process from the user's position;
  `PROCUREMENT_API_ENFORCE_SCOPES=0` checks roles only.
* Table `app_users`: profile kept at each sign-in, the granted role, by whom and when.

Errors are RFC 7807 `application/problem+json` with a stable `code`
(`UNAUTHORIZED`, `NOT_FOUND`, `CONFLICT`, ...). Services raise `AppError` subclasses from
`procurement_api.errors` (`NotFoundError`, `ConflictError`, `ForbiddenError`).

## User login

```
sso:  EMS /ems/start (SSO login page) -> SSO agent ws://127.0.0.1:28083 (token, or LOGOUT)
      -> token exchange page?url=<start page> (WebSEAL cookies) -> start page: login id (encrypted, 32 hex)
      -> EMS common.login.login (profile) -> session
dev:  typed ssoId -> EMS common.login.login (simulator: ops_user) -> session
```

* `PROCUREMENT_API_AUTH_MODE=sso` (default) needs the SSO agent of the **user's PC**:
  procurement-api must run on that PC (as with `start.ps1`). In Docker the default is `dev`.
* `dev` is for machines without SSO and is refused when `PROCUREMENT_API_ENV=production`.
* `ssoId` is read from EMS's start page, which runs
  `application.addVariable("gv_SsoId", "<32 hex>")`. It is an encrypted value, not the login
  name, and is sent as is to `common.login.login`. Override with `PROCUREMENT_API_SSO_SSOID_SOURCE`
  (`cookie:<NAME>` or `page:<URL>|<REGEX>`, URL relative to `EMS_BASE_URL` when it starts
  with `/`, first regex group = ssoId). Verified on a PC with SSO on 2026-12-05. When it fails, use
  `POST /api/v1/auth/sso/diagnose` (cookie **names**, URLs, status per step). procurement-web
  shows it under the sign-in error screens ("SSO diagnostic") and in Settings > System; its
  "Copy report" masks the ssoId.
* Error codes the web reacts to: `SSO_AGENT_UNAVAILABLE`, `SSO_NOT_LOGGED_IN` (ask the user to
  log in to SSO, retry automatically); `SSO_CONFIG_PLACEHOLDER` (the agent said `LOGOUT` and
  `EDMS_SSO_HOST` / `EMS_BASE_URL` still hold the `example.corp` host), `SSO_START_UNREACHABLE`,
  `SSOID_SOURCE_INVALID`,
  `SSOID_NOT_FOUND`, `SSO_EXCHANGE_FAILED`, `EMS_*` (shown as errors).
* Sessions: random token, only its SHA-256 is stored (`user_sessions`), valid
  `PROCUREMENT_API_SESSION_HOURS` (12). The SSO / EMS cookies are not kept.
* `common.login.login` is the only EMS call procurement-api makes itself (identity, not business data).

## Layout

```
src/procurement_api/
├── api/
│   ├── main.py          # app factory, CORS, problem+json handlers, Swagger UI
│   ├── auth.py          # X-API-Key -> Consumer / Admin; Bearer -> CurrentUser
│   ├── routes/          # one router per area (health, system, ...)
│   └── static/          # Swagger UI assets
├── auth/                # login per mode (authenticator.py), app sessions, roles
│                        #   (SSO agent + common.login.login: packages/ems-auth, shared with ops-workflow)
├── models/              # ORM models; import each module in models/__init__.py
├── migrations/          # Alembic env + versions (shipped in the package)
├── db.py                # engine, sessions, Base, TimestampMixin
├── schema_migrations.py # upgrade / downgrade / revision helpers
├── errors.py            # AppError hierarchy
├── call_log.py          # logs/procurement-api-calls.log: one line per call to SSO / EMS
├── settings.py          # environment configuration
└── cli.py               # serve | migrate | downgrade
```

## Adding a feature (from phase 2 on)

1. Model in `models/<area>.py`, imported in `models/__init__.py`.
2. `alembic revision --autogenerate -m "<area>"`, then review the generated file.
3. Pydantic schemas and a router in `api/routes/<area>.py`, included in `api/main.py`.
   Use `session: AsyncSession = Depends(get_session)` and the `Consumer` / `Admin` dependencies.
4. Tests in `tests/`, then `python scripts/export_openapi.py`.
