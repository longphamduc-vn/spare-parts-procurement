---
paths:
  - "services/**/*.{py,ts,tsx}"
  - "packages/**/*.py"
---

# Configuration and hard-coded values

## Where a value belongs
| Kind of value | Where |
|---|---|
| URLs, hosts, ports, timeouts, feature switches | env (`.env`, documented in `.env.example`) read in `settings.py` / `import.meta.env.VITE_*` |
| Secrets, tokens, passwords, API keys | env only. Never in code, tests, fixtures, logs or commits |
| Business thresholds an admin may change (limits, alert hours, targets) | stored config (procurement-api `AppConfig`), edited in Settings |
| Fixed domain constants (status names, role names, code lengths) | one `constants` module per app, named and typed |
| Master data (departments, people, Q-Codes, EM Nos) | database / EMS, never a list in code |

## Rules
- No literal URL, host or port in a component or route: `localhost` defaults live only in the
  settings module, next to the env name that overrides them.
- No magic numbers in logic: name them (`MAX_ALERT_HOURS = 720`) or read them from config.
- No real person, email, employee ID, department code or plant name in code or tests.
- No `if user == 'someone'` / ID-based special cases: use roles and permissions.
- No default master id for state (a stored team `'TEAM_2'`, process `'PE'`): start empty and resolve
  from Settings and the user's position (`utils/currentScope.ts`); a built-in id breaks every other site.
- A new env variable is added to `.env.example` (and `.env.real.example` when the real setup
  needs it) with a one-line comment, in the same commit. A value the user asks to change goes in
  every env file they run with, `.env.real` included, even when it would inherit it from `.env`.
- Before widening what a value may hold (an env variable, `auth_method`), grep its readers in every
  service: "sso,windows" stopped ops-workflow's EMS session, and `=== 'sso'` put Windows users on samples.
- A user is stored and matched by employee number (owners, roles, "updated by"), never by login name:
  SSO and Windows can give one person two login names. The login name only links a session to People
  and names super admins.
- There is no data profile: behaviour comes only from env variables (`EMS_SIM_ENABLED`, the EMS/SSO
  URLs, `OPS_DB_NAME_SUFFIX`). Never add a real/sample switch back; "simulated" is derived from the
  URLs (`ems_auth.config.simulator_hosts`). A database is bound to the EMS it first ran with
  (`ems_binding`): point a new EMS at a new database, never at the old one.
- The real setup must fail loudly on missing config; it never falls back to the simulator.
- Env files take no comment at the end of a line: `run.ps1` reads `KEY=   # note` as the value
  `# note`. Put notes on their own line above the key.
- The app runs on more than one machine (clones in other folders): a path in an env file is
  relative to the repository root, never an absolute path of one PC.
- Users open the web from other PCs: what belongs to the user's PC (the SSO agent, local files) is
  never read by a service: a service-side agent call logged everyone in as the server's user. The
  real SSO token only exchanges from the PC that got it (403 from the server), so test on a client PC.
- The company server opens only the web port (8443): every browser call goes through `/papi`, never
  straight to an API port (the Windows login on :8100 never reached the server).
- Never list values that come from config (reason codes, levels) inside a label or title: the list
  changed on the server and the title kept naming codes that no longer existed.
