---
paths:
  - "services/backend/ems-simulation/**"
  - "services/frontend/procurement-web/src/test/**"
  - "**/tests/**"
  - "**/*.test.{ts,tsx}"
---

# Sample data, fixtures and the simulation

## Two kinds, two places
| Kind | Lives in | Used by |
|---|---|---|
| EMS simulation responses | `ems-simulation/catalog/fixtures/*.json` | ems-simulation (port 9000) |
| Test fixtures | `procurement-web/src/test/fixtures`, `*/tests/` | tests only |

- procurement-api starts empty, like a first install; `.\run.ps1 sample` adds `seed/sample/*.json`
  on request only (missing rows, simulator only, `cli seed-sample`). Never load it at start.
  Keep it on the current schema: a test seeds an empty DB and checks every status (`test_sample_seed.py`).
  Sample ids follow how the app stores them (team id = its code): `TEAM_2` clashed with the same
  team entered by hand. Try it on a copy of a used DB first, not only on an empty one.
- The app ships no sample data: no fallback lists in components or contexts. If the API is down,
  show an error, not fake rows.
- Settings that point at ems-simulation are refused in production (`settings.py`). Keep it that way.

## What sample data looks like
- Fictional and anonymous: invented names (Vietnamese-style names are fine), `@example.com`
  emails, IDs with a recognisable prefix (`EMP-S001`, `QC-S0001`). A captured EMS row may give the
  shape, but anonymise it before commit: people (`Employee 001`), emails, phones, employee numbers
  (`VH5xxxxx`), login IDs, company and site names (`CORP…`, `example.corp`). Raw captures, HAR files
  and spreadsheets stay out of the repo. Real EMS/FDM/webmail paths and form names never go in
  the repo: they live in the local endpoint map (`EMS_ENDPOINTS_FILE`); code, tests and docs use the
  logical names.
- When anonymising by text replacement, skip values that are already fake and map to a range
  nothing uses: chained replacements once shuffled fake IDs (`VH9…` -> `VH0…`) and broke tests.
- Realistic in shape: same field formats, code lengths and value ranges as the real system, so
  validation and UI are tested for real. Cover edge cases on purpose: empty, very long text,
  zero/large amounts, past and future dates, every status.
- Small: enough rows to show each case (tens, not thousands). Dates relative to a stated
  reference month, so the demo does not age.
- Consistent: references between fixture files must resolve (a requisition's department, Q-Code
  and people exist in the same fixtures). Renaming a master id (line ids `Line #201` -> `#201`) means
  rewriting `src/test/fixtures/*.json` too, not only `src/test/sample`: the fixture checks then fail.

## The EMS simulation
- Answer with every column the real EMS returns: compare with a captured answer
  (`catalog/fixtures`). A missing column shows as a blank on screen.
- One source per kind of data: items and stock live in the simulator's database (edited on the
  demo page `/ui`); fixtures give columns and templates, not a second item list.
- Captured rows can be shifted (a description cut at its commas moves every later value): check
  that UOM, status and quantities look like UOM, status and quantities before using a row.
- Only some categories of the category list have simulator items (Q4.Gas has none): an empty
  search by category in the simulation is missing data, not a bug; try Q4.Hose/Tube (QCAC0501).
- Values the database lacks (prices, buyer, lead time) are derived from the item code, so one item
  always shows the same value; people come from the simulator's employee directory.
- The monthly PO lists (buy_review, prv_detail, emergency_po, issue_history) answer generated lines
  (`po_sample`, `WO-S…`, last 12 months from today) beside the captured rows of those dates: a test
  that counts captured rows filters `WO-S` out, and fixes today (`po_lists._today`).
- PO lines empty in the simulation: they reach procurement-api only through the EMS sync (off by
  default). Run it from Settings > EMS sync with the first month a year back (2016-01 takes ~20 min);
  never add a seed file for them: the generator is the one source.
- A feature that reads the login (position, team, lead, plant) is checked with a login user who
  is also in the employee directory: the seed SSO users (`ops_user`…) are not, so People-based
  scoping looks empty in the simulation and differs from real EMS.
- Verify a simulated system with the real client code end to end (e.g. `opsflow.fdm.FdmClient`
  through the simulated SSO), not only with requests shaped by hand: the client's steps are the contract.

## Tests
- A test creates or loads exactly the data it needs; no test depends on another test's data.
- Never point tests at the real EMS/SSO or at the developer's `*.db` files.
- Anonymising: inventory every integration and scan by shape (paths, form fields, Korean text),
  not by a word list: a list misses what nobody listed (webmail form fields slipped through).
