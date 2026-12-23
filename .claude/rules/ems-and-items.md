---
paths:
  - "services/backend/ems-simulation/**"
  - "services/backend/procurement-api/src/procurement_api/item*.py"
  - "services/backend/procurement-api/src/procurement_api/ems*.py"
  - "services/frontend/procurement-web/src/components/qcode/**"
  - "services/frontend/procurement-web/src/components/replenishment/**"
  - "services/frontend/procurement-web/src/components/setup/organisation/**"
  - "services/frontend/procurement-web/src/utils/qcode*.ts"
  - "services/frontend/procurement-web/src/data/nexacro*.ts"
---

# EMS and the item catalogue

## Real EMS vs simulation
- Real and simulated EMS run the same web and API code: only `EMS_BASE_URL` and the FDM settings
  differ. `isSsoDataMode() === false` in the web is signed-out/tests, not the simulation.
- Never report a pattern in `procurement-sim.db` as an EMS finding before reading the simulator case
  that made it (`po_sample.py`): the issue price at 92% of the PO price and PRV codes QP004/QP013 are invented.
- The EMS department search (`departments/ems/search`, via ops-workflow) takes up to a minute:
  never per row or on load; a list that shows department names needs a stored copy.
- Search screens over EMS data offer only what EMS searches by (Q-Code list, category): no extra
  filter dropdowns over loaded rows, which look like EMS queries but only narrow a pasted list.
- EMS search by conditions (planned): item popup `purchasing.item.popup_retrieve` takes `item`
  (with `%`), `itemDescription`, `maker`, `makerPart`, `itemCategoryId`, `itemType` in `ds_Search`;
  stock-status only a category or a code list. Check `%` on real EMS first.
- An EM No's level is its length: 10 characters a machine, 12 a unit, 14 an assembly (its
  description reads machine-unit-assembly, the machine name holding the line number). Element is
  not an EMS level and the app keeps none: the user dropped it from equipment and EBOM.
- On screens, name a machine, unit or assembly by its path (machine › unit › assembly) and line; the
  EM No is only a muted second line or a tooltip: users do not work by EM No.
- Q4 catalog groups (categories) are one flat level; item `model` is the maker's part model, not a
  production model.

## Item catalogue
- Only price status UP001 is a price; every other status is "no price": use `hasPrice()`
  (qcodeVerdict), never a local code list. No price warns, it does not block (LEC asks a quote).
- Never show "no price" as a price: `displayPrice()` (registered, else reference, else the lowest
  other site's, with its source) or "—" (`PriceText`).
- The catalogue is the whole EMS item list (Settings > Items: category list, then each category's
  items). Stored Q-codes may be samples or lookups: never the list to refresh.
- No code deletes `item` rows (the crawl upserts, EMS lookups insert), so a new table may hold a
  foreign key to `item.item`. Refer to a category (`item_category`) by `catalog_group_id`: its name
  may change in EMS and the user calls its `code` not needed.
- Signed in, `lookupQCode` knows only codes in use: screens judging typed or imported codes read the
  unknown ones first (`useItemCheck`), else real codes show as "not in catalog".
- Never start a long EMS job (crawl, sync, bulk refresh) myself, even to test: the user starts each
  step from the screen.
