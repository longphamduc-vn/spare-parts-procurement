# ems-auth

SSO / EMS login shared by `procurement-api` (user login) and `ops-workflow` (its EMS session, see
[`docs/ems-access-plan.md`](../../docs/ems-access-plan.md)).
One copy of the login flow that was verified on a PC with SSO on 2026-12-05.

| Module | Does |
|---|---|
| `ems_auth.sso` | `SsoClient`: start page → local SSO agent `ws://127.0.0.1:28083` (token, or `LOGOUT`) → token exchange page (WebSEAL cookies) → login id (from the EMS start page; names from the endpoint map) |
| `ems_auth.endpoints` | The systems' page, service and form names: the local map file of `EMS_ENDPOINTS_FILE`, else the neutral names of ems-simulation |
| `ems_auth.ems` | `ems_login`: ssoId → EMS profile with `common.login.login`, sent exactly as the EMS app does (`getDefUser=Y`, `getBrowser=Chrome`) |
| `ems_auth.session` | `EmsSession`: one reused EMS session for a service (ops-workflow): logs in on first use, again only when the caller reports the session rejected (`renew(generation)`), one login at a time, waits 30 s / 2 min / 5 min after failures (`EMS_LOGIN_BACKOFF`). `sso_login` / `dev_login` |
| `ems_auth.config` | `EmsAuthConfig`: EMS / SSO hosts, ssoId source, timeout. Each service fills it from its environment |
| `ems_auth.errors` | `LoginError` (`code`, `detail`, `status_code`, `step`), `SSO_LOGIN_REQUIRED_CODES` |
| `ems_auth.calls` | `set_recorder`: the service's call log; the library reports every outside call through it |
| `ems_auth.nexacro` | Minimal Nexacro XML codec for the login |
| `ems_auth.testing` | Fake HTTP (`fake_session`, `answer`), sample hosts, config and profile for tests |

Blocking (requests, websocket-client): call from a worker thread. Never logs or returns tokens or
cookie values; the diagnostic carries cookie **names** only.

## Install

Not on a package index: each service installs it from this folder (setup scripts, CI, Docker).

```bash
pip install -e packages/ems-auth          # from the repository root, in the service's venv
```

`start.ps1` / `start.sh` install it in the venvs of ops-workflow and procurement-api when it is
missing (after a pull).

## Develop

```bash
cd packages/ems-auth
python -m venv .venv && .venv/Scripts/pip install -e ".[dev]"   # Linux/macOS: .venv/bin/pip
ruff check src tests && mypy src && pytest
```
