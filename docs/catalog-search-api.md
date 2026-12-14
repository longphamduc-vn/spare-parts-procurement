# Catalog search API (planned)

Status: **design note, not built yet.** The Q-Code lookup screen ("Q-Code Verification & Interlock Engine") still runs on the catalog bundled with the frontend. This note records what the backend has to provide so that the screen works with the real catalog of about **500,000 items**, and what the frontend has already prepared.

## 1. Why the catalog has to move to the server

| Limit today | With 500k items |
|---|---|
| The catalog is a TypeScript file in the bundle (`src/data/nexacroItems.ts`: 69 items, 114 KB, about 1.7 KB per item) | About 830 MB of source code: the app cannot be built or loaded |
| `spare-parts-replenishment-check` calls item-detail and item-popup once **per item** (`max_concurrent: 3`, `min_interval: 100ms`) | About 1 million calls, at least ~9 hours per refresh before EMS latency |
| `GET /api/v1/datasets/{dataset}` only pages by id; rows are one JSON column | Cannot filter, search or sort |

Measured in-browser search after the frontend changes below (Node 20, synthetic items, one call of `searchCatalogLocal`):

| Items | No filter | Keyword | Interlock exclude + price range | Sort by interlocks | Sort by price |
|---|---|---|---|---|---|
| 50,000 | 5 ms | 20 ms | 7 ms | 27 ms | 10 ms |
| 100,000 | 6 ms | 28 ms | 5 ms | 57 ms | 21 ms |
| 500,000 | 28 ms | 156 ms | 22 ms | 370 ms | 111 ms |

Search itself would survive in the browser. Loading the data (bundle size, memory, EMS refresh time) is what does not: the catalog has to be served by the backend.

## 2. What the frontend already does

- **One page at a time.** The table renders one page (50 / 100 / 200 / 500 rows) with a pager. The header checkbox selects the page; a banner offers "Select all N matching items".
- **Keyword after a pause.** The keyword is applied 300 ms after typing stops, or at once with Enter.
- **No full scans on lookup.** `lookupQCode` uses a code index: a miss no longer scans every key.
- **Cheaper filtering and sorting.** Each item's searchable text is cached. Interlock severity is computed once per item when sorting.
- **The contract is in place.** `src/services/catalogSearch.ts` defines `CatalogSearchRequest` / `CatalogSearchResult` with the same shape as the API below. `searchCatalogLocal` is the local implementation. Switching means replacing that one call with an HTTP call; the screen does not change.

## 3. Endpoints

All under `/api/v1/catalog`. Auth scope proposal: `catalog:read`.

### 3.1 `GET /items` – search the whole catalog

Query parameters map one to one to `QCodeFilters` (`src/utils/qcodeFilters.ts`):

| Parameter | Filter field | Meaning |
|---|---|---|
| `q` | `keyword` | Words that must all match; `-word` excludes; `"exact phrase"`. Fields searched: code, model, description, maker, vendor, Q4 group, team custom name |
| `q4` | `q4` | Catalog group |
| `maker`, `vendor` | `maker`, `vendor` | Exact match |
| `price_status` | `priceStatus` | `UP001` / `UP003` / `UP004` / `UP005` |
| `stock_dept` | `stockDept` | Stock department (empty string = none) |
| `stock` | `stock` | `AVAILABLE`, `OUT_OF_STOCK`, `TRANSFER_AVAIL`, `REPAIR_AVAIL`, `ON_ORDER` |
| `interlock` | `interlock` | Single interlock or `CLEARED` |
| `must_have`, `exclude` | `mustHave`, `exclude` | Comma lists of `STOP_PO, DISUSE, AGING, NO_PRICE, TRANSFER, WAIT_REPAIR, CI` |
| `price_min`, `price_max` | `priceMin`, `priceMax` | Unit price SP |
| `avail_min`, `avail_max` | `availMin`, `availMax` | Available quantity |
| `lead_time_max` | `leadTimeMax` | Days; items without a lead time are excluded |
| `aging_min` | `agingMin` | Aging days (aging interlock on) |
| `media` | `media` | `IMAGE`, `NO_IMAGE`, `DRAWING` |
| `process`, `line`, `machine` | `process`, `line`, `machine` | Where used (section 4.2) |
| `status` | `status` | App progress: see section 5, needs app data on the server |
| `sort` | `sort.field` | `item_code, model, maker, vendor_name, catalog_group, description, name, unit_price_sp, onhand_qty, moq, po_qty, interlocks, lead_time` |
| `dir` | `sort.direction` | `asc` / `desc` |
| `limit` | `pageSize` | 1–500, default 100 |
| `cursor` | `page` | Opaque keyset cursor. The frontend uses a page number locally; the API uses cursors |

Response:

```json
{
  "items": [{ "item_code": "QCAC06726", "...": "same fields as NexacroItemInfo" }],
  "total": 12345,
  "next_cursor": "eyJrIjoi...",
  "as_of": "2026-11-25T02:00:00Z"
}
```

`total` is needed for "Rows 1–100 of 12,345" and "Select all 12,345 matching items". An exact count is fine up to a few hundred thousand rows with the indexes below. If it becomes slow, return `total_estimate: true`.

### 3.2 `POST /items/lookup` – code list mode

Body `{ "codes": ["QCAC06726", "..."] }`, at most 5,000 codes. Returns `{ "items": [...], "unknown": ["NOPE-1"] }`, in the order the codes were given. This replaces `lookupQCode` for the "Code list" mode and for every screen that holds a list of codes (cart, review, leader session).

### 3.3 `GET /items/{code}` – one item with the EMS detail

Returns the item plus the per-item detail (item-detail `ds_Item` / `ds_Inv`, item-popup). This is the only place the per-item EMS calls happen, on demand, with a short cache (section 6).

### 3.4 `GET /facets` – choices for the dropdowns

Distinct values with counts for `q4, maker, vendor, price_status, stock_dept, process, line, machine`. It takes the same filter parameters (except the facet itself), so dropdown counts follow the other conditions. Today the frontend builds these lists by scanning every item.

### 3.5 Bulk actions by query

Selecting "all matching" must not send 500k codes back and forth. The endpoints take the same filter parameters as `/items`:

- `POST /exports` → starts a CSV export on the server, returns a download link when done. Replaces the in-browser Export CSV for large results.
- `POST /selection` → returns a selection id for a query. Add to cart and create rules accept `selection_id` or a list of codes.

## 4. Storage

### 4.1 `catalog_item`

Typed columns, not a JSON blob:

- **Key:** `item_code` (PK, stored upper case).
- **Text fields:** `model`, `description`, `maker`, `vendor_name`, `catalog_group`, `uom`, `stock_department`, `status`.
- **Price fields:** `unit_price_sp`, `unit_price_spr`, `unit_price_status_code`, `min_order_qty`, `mpq`, `lead_time_days`.
- **Stock fields:** `onhand_qty`, `allocated_qty`, `available_qty`, `transfer_qty`, `wait_repair_qty`, `request_qty`, `po_standby_qty`, `po_remained_qty`, plus `on_order_qty` as a generated column (request + standby + remained).
- **Interlock flags:** `interlock_stop_po`, `interlock_disuse`, `interlock_aging`, `aging_days`, `interlock_transfer`, `interlock_wait_repair`, `interlock_ci_flag`, `interlock_po_opt_target`, `interlock_qlty_mgt_target`. Add `interlock_severity` as a stored column, with the weights of `activeInterlocks()`: Stop PO 1000, Disuse 900, No price 50, Aging 40, WH2 30, Repair 20, Quality 10, PO opt 5, CI 1.
- **Links:** `image_url`, `fdm_url`, `ci_code`, `eol_replacement_code`, `duplicate_code`.
- **Sync fields:** `synced_at`, `source_run_id`.

**Indexes:**
- B-tree on `maker`, `vendor_name`, `catalog_group`, `unit_price_status_code`, `stock_department`.
- Partial indexes on the interlock flags that are rarely true.
- `(unit_price_sp)`, `(available_qty)`, `(interlock_severity, item_code)` for sorting with keyset pagination.

**Keyword search:** SQLite FTS5 on code, model, description, maker, vendor and group; or Postgres `pg_trgm` GIN indexes if we move to Postgres. Substring search on codes (e.g. `13053`) needs trigram matching, plain FTS tokens do not do it.

### 4.2 `item_usage` – where used

`(item_code, process, line, machine, source)`, where `source` is `EM_NO`, `RULE` or `REQUISITION`. Today the frontend builds this with `buildUsageIndex()` from:
- EM No master `associatedQCodes`;
- rules (`processStep`);
- requisitions (`processStep`, `machineLines`, `machineName`).

Index on `(process, item_code)`, `(line, item_code)` and `(machine, item_code)`.

## 5. Data that only exists in the browser today

These are kept in `localStorage` by the frontend (`ReplenishmentContext`). Server-side filters cannot use them until they move to the backend:

| Data | Storage key | Used by |
|---|---|---|
| Team custom names | `customNames` | keyword search, `status=CUSTOM_NAME`, sort by name |
| Replenishment rules | `ops_procurement_replenishment_rules_v2` | `status=HAS_RULE`, where-used process |
| Purchase prep cart | `ops_procurement_purchase_prep_v2` | `status=IN_CART` |
| Substitute groups | `ops_procurement_substitute_groups_v1` | `status=IN_GROUP` |
| Lead times entered by users | `ops_procurement_lead_times_v1` | `lead_time_max`, sort by lead time |
| Requisitions | in memory (`ProcurementContext`) | `status=OPEN_REQ` / `NO_OPEN_REQ`, where used |
| Saved searches | `ops_qcode_saved_searches_v1` | per user, can stay in the browser |

Until they move: the frontend keeps these conditions local and applies them to the page it gets back. This is correct only when the server-side conditions are selective, so show a hint when a page comes back short. Long term: store them server-side and join them in the query.

## 6. Sync from EMS

- **List data in bulk.** Stock, price and status come from the list APIs that return many items per call: stock-status `spare_parts.stock_status.search`, target-stock `stock_management.target_stock.search`, item-PO-status `purchasing.item_po_status.list` (takes `invItemList`). Refresh nightly, and incrementally during the day for changed items if EMS offers a change date.
- **Per-item detail only on demand.** item-detail `spare_parts.item_detail.retrieve` and item-popup `purchasing.item.popup_retrieve` are called when a user opens an item, registers a purchase or a review needs it. Cache for a few hours. Do not run them in a `foreach` over the whole catalog.
- **Show the age of the data.** Every response carries `as_of` so the screens can say how old the numbers are.

## 7. Frontend switch plan

1. Replace `searchCatalogLocal(...)` in `QCodeLookupView` with an `apiSearchCatalog(request)` that calls `GET /items`, keeping `CatalogSearchRequest` / `CatalogSearchResult`. Use `next_cursor` for "Next", and keep the cursors already seen so "Previous" works.
2. Code list mode → `POST /items/lookup`.
3. Dropdown options → `GET /facets` instead of scanning `NEXACRO_ITEMS_DB`.
4. "Select all matching", add to cart, create rules and Export CSV → bulk endpoints by query (section 3.5).
5. Turn `lookupQCode` into a cache filled by `/items/lookup` and `/items/{code}`. It is called from 17 files, so it needs an async version (or a prefetch per screen) before the bundled catalog can be removed.
6. Move the other whole-catalog scans to the server:
   - `SubstituteGroupsTab` → `proposeGroupsFromEms(Object.values(NEXACRO_ITEMS_DB))`;
   - `sampleData.ts` → sample groups built from the catalog;
   - `QCodeLookupView` → `allItems` for the Whole catalog mode.
7. Remove `src/data/nexacroItems.ts` from the bundle; keep a small fixture for tests.

## 8. Open questions

- SQLite (current ops-workflow / ems-sim) or Postgres for the catalog? Postgres + `pg_trgm` is the simpler path for substring search over 500k rows.
- Does EMS expose a change date per item for incremental sync?
- Who may see prices (SP/SPR)? If not everyone, the API has to filter fields by role.
- Should team custom names become shared master data (searchable for everyone) or stay per team?
