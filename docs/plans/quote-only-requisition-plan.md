# Plan: requisitions for a quote only (no purchase yet)

Status: planned, not started. Decisions come from the user (2026-12-14); open points are marked **OPEN**.

Read first: `CLAUDE.md`, `docs/PROJECT_CONTEXT.md`, `.claude/rules/frontend-ui.md`, `i18n.md`,
`clean-code.md`, `sample-data.md`, `lessons.md`, `parallel-sessions.md`.

## 1. What the user wants

A user sometimes needs only the price of a code, not the part itself. Today the only way is a real
purchase requisition, which then goes to PO and counts as spend. Decided:

- **Option A**: the same requisition, with a **purpose**: *Purchase* (today) or *Quote only*.
- A quote-only requisition goes through the **normal review** (same stages, same people, same
  permissions as a purchase): nothing is skipped.
- It needs an **expected quantity** (the purchaser quotes for a quantity).
- It **never becomes a PO** and never counts as spend or budget. It ends as **Quoted** once the
  price is known; the user may then **turn it into a purchase**.
- Separate statistics of quote-only requisitions (dashboard counts, monthly figures): **later**, not
  in this plan (see §7).

## 2. How a price is obtained today (unchanged, reused)

A code without a registered EMS price (anything but UP001, `hasPrice()` in `qcodeVerdict`) gets a
`quote` state on the requisition (`types/requisition.ts` `QuoteState`: `NEEDED → REQUESTED →
RECEIVED`). LEC runs the four price steps (`utils/lecCheck.ts` `priceStep`, `utils/sourcing.ts`):
assign a purchaser, request the RFQ in EMS, mail the purchaser, read the registered price back with
Check EMS. Quote-only requisitions use exactly these steps; no new screen for them.

## 3. Data

**Document** (`RequisitionItem`, stored as `requisition.data`):

| Field | Change |
|---|---|
| `purpose` | new: `'PURCHASE' \| 'QUOTE_ONLY'`; missing = `PURCHASE` (old documents) |
| `quantity` | unchanged; labelled "Expected quantity" when `purpose = QUOTE_ONLY`; required, > 0 |
| `status` | new value `QUOTED` (end state of a quote-only requisition) |
| `quotedAt`, `quotedUnitPrice` | new: when it was closed as quoted and the price it ended with |
| `purchaseRequisitionId` | new: the purchase requisition made from it (§5), if any |
| `fromQuoteRequisitionId` | new, on the purchase: the quote-only requisition it came from |
| `quotationStatus` | today an unused leftover (`NOT_REQUIRED/PENDING/IN_PROGRESS/QUOTED`, only set in `useBatchActions`): **remove** it and its one writer, so there is one quote state (`quote`) |

**procurement-api** (`models/requisition.py`, `requisitions.py`):
- `REQUISITION_STATUSES` gains `QUOTED`.
- New column `purpose` (String 20, index, default `PURCHASE`), copied from the document on every save
  like `status` and `team`. Migration: next number in `migrations/versions/` (today the last is
  `0031_em_no_structure`; check again right before creating it), `server_default='PURCHASE'` so
  existing rows are purchases.
- Checks on save (`_apply` / `save`), each refused with a stable code (the web shows a translated text):
  - `purpose` is `PURCHASE` or `QUOTE_ONLY` → else `REQUISITION_INVALID`.
  - A quote-only requisition never goes to `ORDERED` / `FULFILLED` → `REQUISITION_QUOTE_ONLY_NO_PO`.
  - `QUOTED` only for a quote-only requisition, only from `APPROVED` → `REQUISITION_INVALID_STATUS`.
  - `purpose` cannot change after submit (draft only) → `REQUISITION_PURPOSE_LOCKED`.
- List filter: `GET /requisitions?purpose=QUOTE_ONLY|PURCHASE` (optional).

## 4. Flow

```
DRAFT ─submit→ SUBMITTED → (review as today: Leader, LEC, cost) → APPROVED ─┬→ ORDERED → FULFILLED   (purchase)
                                                                           └→ QUOTED                (quote only)
```

- Review screens, sessions, feedback and rejection work as today.
- **APPROVED → QUOTED**: LEC action "Close as quoted" on a quote-only requisition, enabled when the
  price is known: `quote.status = RECEIVED`, or the code already had a registered price (then the
  registered price is recorded). Disabled with the reason otherwise (`frontend-ui.md` States).
  Stores `quotedAt`, `quotedUnitPrice`, adds a review event.
- Mail/notification to the requestor when it is quoted: reuse the existing requisition mail if there
  is one for status changes; **OPEN** whether a new mail is wanted.
- A quote-only requisition for a code that **already has a registered price**: the form warns
  ("this code already has a price in EMS: …") but does not block (the user may want a new quote).

## 5. Turn into a purchase

- On a `QUOTED` requisition, the requestor (or anyone who may create requisitions for that team)
  has "Create purchase requisition".
- It opens the normal new-requisition form prefilled from the quote-only one (code, team, EM No,
  usage, quantity) with `purpose = PURCHASE`, the quoted price as the estimate, and
  `fromQuoteRequisitionId`. Saving links both ways (`purchaseRequisitionId` on the quote-only one,
  one review event on each). The quote-only requisition stays `QUOTED`.
- One purchase per quote-only requisition; a second click opens the existing one.

## 6. Where quote-only must not count as purchase (web)

Every place that reads statuses as "to buy" or "spent" skips `purpose = QUOTE_ONLY`; keep the
rule in one helper (`isPurchase(req)` in `utils/requisitionStatus.ts` or a small `utils/purpose.ts`)
instead of a check in each file:

| File | What changes |
|---|---|
| `utils/cost.ts` | `OPEN_SPEND`, cost steps: quote-only is never spend |
| `utils/dashboard.ts` | `SPENT`, `OPEN_DEMAND`, "Approved, to order", ordered/purchased counts: purchases only |
| `utils/progress.ts`, `components/progress/useProgressFilters.ts` | no PO matching for quote-only; it is done when `QUOTED` |
| `utils/overdue.ts` | no ETD/ETA overdue for quote-only |
| `context/ProcurementContext.tsx` | `ORDERED` refused for quote-only (same rule as the API); new action `closeAsQuoted` |
| `utils/review.ts`, `hooks/useReviewBatch.ts`, `RequisitionsView.tsx` | `QUOTED` as an end state like `FULFILLED` |
| `utils/requisitionStatus.ts` | `QUOTED`: badge variant and label `status.QUOTED` (grey/neutral end state, or **OPEN** emerald like "done") |

## 7. Screens

- **New requisition form**: a choice *Purchase / Quote only* at the top (segmented, blue selected,
  default Purchase). Quote only: quantity label "Expected quantity", the price warning of §4, help
  text "Not ordered; you get a price and may turn it into a purchase later".
  All other fields as for a purchase (EM No, usage plan, ...). **OPEN**: should any field be optional
  for a quote only (e.g. usage plan, target delivery date)? Default: no, same as purchase.
- **Requisitions list**: a grey chip "Quote only" in the row (only the status badge has colour,
  `frontend-ui.md`); filter Purpose (All / Purchase / Quote only) as a select.
- **LEC check / review**: the chip "Quote only" next to the code; "Close as quoted" in the row
  actions of approved quote-only requisitions (in the `SelectionBar` for several at once).
- **Requisition detail**: purpose, expected quantity, quoted price and date, link to the purchase
  requisition made from it (or "Create purchase requisition").
- i18n: every text through `t()`, en and vi (glossary: quote = "báo giá", "Chỉ báo giá",
  "Đã báo giá", "Số lượng dự kiến", "Tạo yêu cầu mua").

**Later (not in this plan)**: separate statistics of quote-only requisitions (dashboard tile,
counts by month and team, time to quote).

## 8. Steps (each one a commit with tests, app working after each)

1. **API**: purpose column + migration, `QUOTED`, save checks, list filter, openapi; pytest for each
   check (purpose default, no PO for quote-only, QUOTED only from APPROVED, purpose locked after
   submit, filter).
2. **Web data**: types (`purpose`, `QUOTED`, link fields), `isPurchase` helper, status map, remove
   `quotationStatus`; cost/dashboard/progress/overdue skip quote-only; vitest for the helper and each
   figure (a quote-only approved requisition adds nothing to spend or "to order").
3. **Web screens**: form choice, list chip and filter, LEC "Close as quoted", detail, "Create purchase
   requisition"; vitest for the form (expected quantity required), close action (disabled without a
   price) and the conversion (prefilled, linked both ways).

## 9. Checks before each commit

procurement-api: `pytest` (without an extra `-q`), `ruff check src tests scripts`, `mypy src`,
`python scripts/export_openapi.py`. procurement-web: `npm run lint`, `npm run typecheck`, `npm test`
(translations and conventions guards), `npm run build`. Commit with explicit paths, no push.
