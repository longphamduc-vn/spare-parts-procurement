# EBOM registration – design in review

Status: **design only, no code yet**. The user reviews the design as an HTML page and answers in it;
code starts only after the user approves the design.

## Files
| File | What |
|---|---|
| `ebom-plan.html` | Design, review 3 (Vietnamese, for the user). Open it in Chrome or Edge. |
| `ebom-plan-v2.html` | Review 2, kept for reference (rejected the "common EBOM + overrides" layers). |
| `ebom-feedback-v2.md` | The user's answers to review 2. |
| `ebom-feedback.md` | Answers to review 3, once the user saves them (not there yet). |

## How the user answers
- Each section of the HTML has a comment box; section 13 has the open decisions (agree / disagree /
  other + note); a last box takes general comments.
- Answers are kept in the browser's localStorage (key `ebom-plan-v3-feedback`) of that PC only.
- "Lưu file ý kiến" writes `ebom-feedback.md` into a folder the user picks (pick this folder);
  "Sao chép" copies the text to paste into the chat. Read that file or the pasted text.
- A new review round: copy the page to `ebom-plan-v<N>.html`, rewrite it, and change the
  localStorage key, so old answers do not show up under new sections.

## Problem (from the user)
- No EBOM list from the first line setup; lines were improved many times since, so a one-off review
  to register everything again is impossible.
- Users issue stock to the wrong equipment and buy more than the EBOM quantity.
- So: periodic supplementary registration, progress tracking, catching wrong registration and use.
- First release: **registration only** (plus progress). The other parts get tabs marked "coming".

## Decided by the user
- The REQUESTOR of the process registers; no approval for now. Entry is per process; teams do not matter.
- No "common EBOM + overrides": each mechanism (machine, unit, assembly) has its own code list.
  Lines are kept alike by "apply to similar mechanisms" (copies rows), and by suggestions.
- EM No levels by length: 10 machine, 12 unit, 14 assembly. Element is not in EMS: an optional
  label that splits an assembly, the EM No stays.
- Similar mechanisms are matched implicitly by name (machine name without the line number +
  unit + assembly); used for suggestions and bulk selection, not stored.
- Two entry modes: many codes to one mechanism, one code to many mechanisms.
- When an EBOM cannot be entered yet, codes can be registered at process level first.
- Items get a user-defined group ("Diaphragm Lower") and production models
  (QCAC00001 Diaphragm -> Diaphragm Lower, Model_D201). Replenishment rules will use the same
  data later. The model layer is in the first release.
- Substitute codes are interchangeable; a new code is registered in addition (old stock remains);
  they sit in one EBOM row with one shared quantity. Substitute groups get their own tables
  (today they are JSON `replenishment_doc` rows used by the purchase suggestions screen).
- Required types ("minimum to run the line"): a name plus one or more Q4 categories and/or user
  item groups; met when at least one registered code of the type exists. Q4 categories are one
  flat level, loaded from the old category API (`common.popup.retrieve_category_code`, 48 rows);
  its code column is not needed.
- No "issued in the last 12 months" panel in the first release: registration first.
- Later, not now: EMS stock issues and purchase requests feed a queue that suggests EBOM and rule
  registration.

## Open (review 3, section 13)
1. Process-level codes carry no quantity?
2. Required types attach at machine level by default, unit/assembly allowed?
3. Who edits item groups, item models and substitute groups (shared by every process)?
4. At most one item group per code?
5. Drop the `element` column from `equipment` (data loss: ask before migrating)?
6. Keep ONE_WAY substitute groups for the purchase suggestions screen?
7. A model-bound row counts when the model is planned on the line (Models tab)?
8. Similar-mechanism match: machine name without the line number + unit + assembly?

## Proposed tables (review 3, section 9)
`part_group`, `item_part`, `item_model`, `substitute_group`, `substitute_member`, `ebom_row`
(`target_code` empty = process, 10/12/14 chars = machine/unit/assembly), `ebom_req_type`,
`ebom_req_source`, `ebom_req_target`, `ebom_log` (save id, reason, before/after, undo).

## Next steps
1. Read `ebom-feedback.md` (or the pasted answers) and settle section 13.
2. Write the approved design in English as `docs/plans/ebom-plan.md`.
3. Build in the order of section 12: backend tables + substitute migration + API + tests,
   then the Items tab, the Register tab, the Progress tab, Excel export.

## Other open items from the same session
- Schema v7 is committed (`b3ddf65`, progress in `docs/plans/schema-v7-progress.md`). The running
  procurement-api needs a restart to get the equipment `IN_USE` check; the user has not yet
  answered whether to restart with a fresh database without the sample seed (ask first).
- The user asked for no tests or checks until a feature is declared final.
