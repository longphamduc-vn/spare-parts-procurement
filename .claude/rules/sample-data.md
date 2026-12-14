---
paths:
  - "services/backend/procurement-api/seed/**"
  - "services/backend/procurement-api/src/procurement_api/sample_seed.py"
  - "services/backend/ems-simulation/**"
  - "services/frontend/procurement-web/src/test/**"
  - "services/frontend/procurement-web/scripts/export-sample-seed.ts"
  - "**/tests/**"
  - "**/*.test.{ts,tsx}"
---

# Sample data, fixtures and the simulation

## Three kinds, three places
| Kind | Lives in | Used by |
|---|---|---|
| Sample profile seed (demo, SSO test PC) | `procurement-api/seed/sample/*.json` | `procurement-api seed-sample`, profile `sample` only |
| EMS simulation responses | `ems-simulation/catalog/fixtures/*.json` | ems-simulation (port 9000) |
| Test fixtures | `procurement-web/src/test/fixtures`, `*/tests/` | tests only |

- Master data and People for the seed come from `procurement-web/src/test/sample/*` through
  `scripts/export-sample-seed.ts`. Change the source, re-run the export, commit both. Never hand-edit
  the exported master-data files.
- The app ships no sample data: no fallback lists in components or contexts. If the API is down,
  show an error, not fake rows.
- Profile `sample` is refused in production (`settings.py`). Keep it that way.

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
- Consistent: references between files must resolve (a requisition's department, Q-Code and
  people exist in the seed). `test_sample_seed.py` guards this; extend it when adding a file.

## The EMS simulation
- Answer with every column the real EMS returns: compare with a captured answer
  (`catalog/fixtures`). A missing column shows as a blank on screen.
- One source per kind of data: items and stock live in the simulator's database (edited on the
  demo page `/ui`); fixtures give columns and templates, not a second item list.
- Captured rows can be shifted (a description cut at its commas moves every later value): check
  that UOM, status and quantities look like UOM, status and quantities before using a row.
- Values the database lacks (prices, buyer, lead time) are derived from the item code, so one item
  always shows the same value; people come from the simulator's employee directory.
- Verify a simulated system with the real client code end to end (e.g. `opsflow.fdm.FdmClient`
  through the simulated SSO), not only with requests shaped by hand: the client's steps are the contract.

## Tests
- A test creates or loads exactly the data it needs; no test depends on another test's data.
- Never point tests at the real EMS/SSO or at the developer's `*.db` files.
