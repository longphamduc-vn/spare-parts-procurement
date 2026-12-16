# EMS PO tracking: monthly sync, status, actual price, corrections

Status: agreed with the user; steps 1-5 done (2469578, 0435587, a4c0b27, d96cac6, d20ce25, 085bda0, c424219, 52b3b32, d269748).

## Goal
Follow every EMS purchase (normal and emergency PO) of the organisation until it is closed, with the
status kept up to date by a scheduled sync, the actual price taken from the issue history, and the
wrong EMS data (budget team, EM No, requestor, department) corrected by an Admin.

## Facts about the EMS data (measured on a capture)
- One PRV gives one PO and one Q-code. Many requests are grouped into one PO request (`WOP-…`),
  each line keeps its own WO and PO No.
- Emergency POs often have no PRV (42 of 72 in the capture). Every line has a **WO number**, unique
  and paired with one PO No: the WO number is the tracking key; PRV, PO request and PO No may be empty.
- PRVs are never deleted, only rejected or cancelled.
- `poCancelFlag` is not the truth: a cancelled PO may be received in full.
- The PO price follows the current item price; the actual price is the unit price of the issue
  transactions (173 of 181 issue rows carry the PO No; one price per PO).
- Budget team, EM No, requestor and department on EMS are often wrong: they cannot filter the sync.

## Sources (logical service names)
| Data | Services | Block |
|---|---|---|
| Normal PO lines | `spare_parts.buy_review.list` then `spare_parts.prv_detail.list`, same filter and session, merged by PRV | month of request date |
| Emergency PO lines | `spare_parts.emergency_po.list` | month of request date |
| Issue history (price) | `spare_parts.issue_history.list` | month of issue date (split when too big) |

Always send a date range: without it EMS answers the whole history.

## Status rules (per WO line)
| Case | Status | Open |
|---|---|---|
| received >= PO qty | Received (label "cancelled but received" when the cancel flag is set) | no |
| cancel flag, received < PO qty | PO Cancel (partial cancel included) | no |
| PRV rejected | Needs action; LEC may "Ignore" with a note | no |
| otherwise | Waiting / Partly received / Late (past the confirmed delivery date) | yes |

## Price
Issued: unit price of the issue rows joined by PO No. Received but not issued: the PO's current
price, labelled "provisional".

## Sync
- Monthly blocks for the whole organisation (no scope filter). First load from the latest month
  back to 2016-01: about 130 months, a few minutes each, run in SSO hours over 2-3 days, with
  progress, pause and resume; a block that times out is split (half month, then weeks).
- Scheduled run (settings: on/off, weekdays, times; off by default): reload the current month and
  the months of the last `reload_months` that still hold open lines (normal and emergency). Closed
  months are not reloaded unless picked in the month grid. Re-reading open PRVs one by one by PRV
  number is a later optimisation, once it is checked on real EMS.
- To check on real EMS before the first load: the normal-PO workflow sends `search_type`
  `REV_CONFIRM_Q` (the value of the capture); confirm it returns every PRV of a month, or find the
  value that does.
- Every run keeps a change log per line (status, quantities, dates) and a run history.
- procurement-api owns the schedule and the data; ops-workflow makes the EMS calls.

## Corrections
Admin only, per line or in bulk (Excel export: the value in use, then "EMS <column>"; the same file is the import, through
ImportDialog with preview and validation). A correction keeps the EMS value it replaced: when EMS
changes that field, the line shows "EMS changed". A reload never removes corrections.

## Requests of this app
A request links to a WO line (PRV number, or a confirmed suggestion: same Q-code, quantity, dates).
Grouped requests (same Q-code, same budget team, grouped after the leader review) share one line;
the received quantity goes first to the earliest usage date (replanned date when set).
"Create PO bundle" is only a disabled button for now.

## Steps (one commit each)
1. Endpoint map and ems-simulation catalog for `spare_parts.prv_detail.list` and
   `spare_parts.issue_history.list`.
2. Storage (WO lines, issue rows, corrections, change log, sync blocks), sync jobs, status and price
   rules, scheduler, first load. Needs a stack restart: ask first.
3. Sync management screen (month grid per source, progress, schedule settings, run now).
4. PO tracking screen: labels, Admin corrections, Excel export/import, LEC ignore.
5. Progress screen reads the stored lines (`POST /api/v1/ems-po/progress`, requisition read right); a
   requisition links by `emsWoNo`, else `emsPrvNo`; requisitions on one line share its received quantity, the
   first used served first; an unlinked purchase gets up to 3 lines of its item requested since and linked to
   none, LEC links one; disabled "Build PO bundle" on the batch tab.

Later: PO bundle creation, `woDesc` parsing (building, line, process, reason).
