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
- A new env variable is added to `.env.example` (and `.env.real.example` when the real profile
  needs it) with a one-line comment, in the same commit.
- The real profile must fail loudly on missing config; it never falls back to sample/simulation.
