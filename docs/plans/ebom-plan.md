# Plan: EBOM registration

Status: design approved by the user on 2026-12-20 (reviews 2, 3 and 5); no code yet. Start step 1
(section 12) only when the user asks.

The Vietnamese review pages and the user's answers are in `docs/plans/ebom/` (its README lists them).
Where this plan differs from them, this plan wins; section 13 lists what was settled while writing it.

Read first: `CLAUDE.md`, `docs/PROJECT_CONTEXT.md`, `.claude/rules/ems-and-items.md`, `frontend-ui.md`,
`i18n.md`, `sample-data.md`, `clean-code.md`, `testing.md`.

## 1. Problem and scope

- The lines were set up without an EBOM list and improved many times since: registering everything
  again in one review is impossible.
- Users issue stock to the wrong equipment and buy more than the EBOM quantity.
- So: periodic supplementary registration, progress tracking, and later catching wrong registration
  and wrong use.

First release: registration (Register and Parts tabs), progress (Progress tab) and Excel export. The
Queue and Wrong use tabs are shown greyed out as "coming". Section 14 lists what comes later.

## 2. Concepts

| Term | Meaning |
|---|---|
| Process | `process.code`, e.g. PA. Every row, process code and required type belongs to one process; teams play no part. |
| Target | Where a row is registered: machine = first 10 characters of an EM No, unit = first 12, assembly = the 14-character EM No, counting only EM Nos of the process. Characters 7–8 give the line (`equipment.line_id`), so a machine or unit sits on one line. |
| Process code | A code known to be used in the process but not placed on a target yet. No quantity. |
| EBOM row | (process, target, code, quantity, note). A target has many rows; a code can sit on many targets. Machine and unit rows are real registrations: some codes serve a whole machine or unit. |
| Similar targets | Targets of one process with the same machine name without its line number, unit name and assembly name (FA CP CLN 201 › LOADER › LOADING BUFFER STAGE and FA CP CLN 305 › LOADER › LOADING BUFFER STAGE). Computed, never stored; used only for suggestions and bulk selection, so a wrong match cannot damage data. |
| Part group | A user-defined name for what a code is (Diaphragm Lower, Fiber Sensor). A code has at most one. |
| Item model | The production models a code is limited to (QCAC00001 → Model_D201). A code with none serves every model. |
| Substitute group | Interchangeable codes with one primary code (the one to buy) and a direction (`TWO_WAY` / `ONE_WAY`) used by the Suggestions screen. A code is in at most one group. In the EBOM the codes of a group share one row and one quantity, whatever the direction. |
| Required type | "Minimum to run the line": a name plus one or more Q4 categories and/or part groups, defined per process and attached to machines (the default), units or assemblies. |
| Effective row | Its code has no item model, or one of its models is planned (`production_model.is_planned`) on the target's line for the process. Other rows are shown dimmed and do not count for required types. |

## 3. Decisions of the user

1. The REQUESTOR of the process registers; no approval for now.
2. No common EBOM with per-line overrides: each target has its own list. Lines are kept alike by
   "apply to similar targets" (it copies rows, no hidden link) and by suggestions.
3. Levels follow the EM No length (10 machine, 12 unit, 14 assembly). There is no element anywhere:
   `equipment.element` is dropped with its data.
4. Similar targets are matched by name (machine name without the line number + unit + assembly) and
   never stored.
5. Two entry modes: many codes to one target, one code to many targets.
6. When the EBOM cannot be entered yet, codes are registered for the process first, without quantity.
7. Machine and unit rows are real. Matching an issue or a purchase request back to the EBOM (a later
   step) uses a per-process setting: the first assembly of the machine or unit, or the 10/12-character
   code itself. It becomes a column on `process` (default: first assembly), added with that step.
8. Part groups and item models are in the first release, shared by every process; replenishment
   rules will read item models later.
9. A code is in at most one part group.
10. A row of a code with item models counts only while one of its models is planned on the
    target's line.
11. Substitute groups get their own tables, moved from the JSON documents; `ONE_WAY` / `TWO_WAY` is
    kept for the Suggestions screen.
12. A required type is met when at least one effective row of the type is at the target, below it or
    above it (a machine or unit row serves the targets under it). Default level: machine; unit and
    assembly allowed.
13. Quantities are integers above 0.
14. Who edits (section 6): EBOM data of a process, its REQUESTOR and ADMIN; part groups and item
    models, every REQUESTOR and ADMIN, after the screen shows the processes affected; substitute
    groups, today's editors, unchanged.
15. Every save has a reason, is recorded, and can be undone as a whole.
16. No "issued in the last 12 months" panel in the first release.
17. The 16 fixes of the review 5 self-review are accepted; sections 4 and 5 include them.

## 4. Database

SQLite with foreign keys on (`db.py`). ⏱ marks tables with `TimestampMixin` (`created_at`,
`updated_at`) and `updated_by` (employee no). Link tables have no timestamps, like `person_process`;
their history is in `ebom_change`.

### 4.1 Existing tables

| Table | Change |
|---|---|
| `equipment` | Drop `element`. Settings › Equipment refuses (`IN_USE`) deleting an EM No, or moving it to another process, when it is the target of an `ebom_row` or `ebom_req_target`, or the last EM No of a machine or unit that is. The EM No import ignores an Element column without an error. |
| `replenishment_doc` | Rows of kind `substitute-group` move to `substitute_group` + `substitute_member` and are deleted. `/api/v1/replenishment/substitute-groups` keeps its JSON (`id`, `name`, `direction`, `primaryCode`, `codes`, `note`, `createdBy`, `updatedAt`) and its `version` check; only its source changes. |
| `item` | Unchanged; now a foreign-key target (no code deletes `item` rows). A typed code is looked up in EMS (`POST /api/v1/items/lookup`), which inserts it into `item` before the save. |
| `item_category` | Unchanged. Required types pick categories here, by `catalog_group_id`. |
| `production_model` | Unchanged. `item_model` does not block deleting a model; the Parts tab warns instead. |
| `process` | Unchanged in the first release. A process with EBOM data cannot be deleted (`IN_USE`). |

### 4.2 Parts, shared by every process

`part_group` ⏱

| Column | Type | Rules |
|---|---|---|
| `id` | integer | PK, autoincrement |
| `name` | varchar(100) | not empty; unique ignoring case |
| `note` | varchar(1000) | default '' |

A group that still has codes, or that a required type uses, cannot be deleted; merging moves its
codes first.

`item_part` ⏱, the part group of a code

| Column | Type | Rules |
|---|---|---|
| `item` | varchar(50) | PK; FK → `item.item` |
| `part_group_id` | integer | FK → `part_group.id` |

`item_model`, production models of a code

| Column | Type | Rules |
|---|---|---|
| `item` | varchar(50) | PK with `model_code`; FK → `item.item` |
| `model_code` | varchar(100) | PK; a model of Settings › Models when saved |

A model deleted later from Settings › Models stays here and is flagged on the Parts tab.

`substitute_group` ⏱

| Column | Type | Rules |
|---|---|---|
| `id` | varchar(80) | PK; old ids kept (`grp-s-1`), new ids made by the server |
| `name` | varchar(200) | not empty |
| `direction` | varchar(10) | CHECK `TWO_WAY` or `ONE_WAY` |
| `note` | varchar(1000) | default '' |
| `version` | integer | +1 on each save; a save names the version it read |
| `created_by` | varchar(100) | shown by the screen; the old `createdBy` text is kept |

`substitute_member`

| Column | Type | Rules |
|---|---|---|
| `item` | varchar(50) | PK (a code is in at most one group); no FK: old groups may hold codes never loaded |
| `group_id` | varchar(80) | FK → `substitute_group.id`, ON DELETE CASCADE |
| `is_primary` | boolean | unique index on `group_id` WHERE `is_primary`, like `uq_person_process_default`; the server checks exactly one per group |
| `sort_order` | integer | keeps the order of `codes` |

### 4.3 EBOM, per process

`ebom_process_item` ⏱, codes of the process

| Column | Type | Rules |
|---|---|---|
| `process_code` | varchar(20) | PK with `item`; FK → `process.code` |
| `item` | varchar(50) | PK; FK → `item.item` |
| `note` | varchar(1000) | default '' |

`ebom_row` ⏱, a code on a target

| Column | Type | Rules |
|---|---|---|
| `id` | integer | PK, autoincrement |
| `process_code` | varchar(20) | FK → `process.code`; the process of the target's EM Nos |
| `target_code` | varchar(14) | CHECK length 10, 12 or 14 |
| `item` | varchar(50) | FK → `item.item`; the code entered. The other codes of its substitute group show on the same row |
| `qty` | integer | not null; CHECK > 0 |
| `note` | varchar(1000) | default '' |

Unique (`process_code`, `target_code`, `item`); index on `item` for the By code mode and the Parts tab.

`ebom_req_type` ⏱

| Column | Type | Rules |
|---|---|---|
| `id` | integer | PK, autoincrement |
| `process_code` | varchar(20) | FK → `process.code` |
| `name` | varchar(100) | unique within the process, ignoring case |
| `note` | varchar(1000) | default '' |

Sources and targets of a type: three link tables, each with a primary key on both columns and
`req_type_id` FK → `ebom_req_type.id` ON DELETE CASCADE.

| Table | Second column | Rules |
|---|---|---|
| `ebom_req_category` | `catalog_group_id` varchar(50) | in `item_category.catalog_group_id` when saved (976 shows "Q4.Pressure Sensor/Pressure Switch") |
| `ebom_req_part_group` | `part_group_id` integer | FK → `part_group.id` |
| `ebom_req_target` | `target_code` varchar(14) | CHECK length 10, 12 or 14; a target of the type's process |

### 4.4 History and undo

`ebom_save`, one save

| Column | Type | Rules |
|---|---|---|
| `id` | varchar(36) | PK (uuid) |
| `changed_by` | varchar(100) | not null; employee no |
| `changed_at` | timestamp | not null |
| `reason` | varchar(20) | CHECK one of the reasons below |
| `note` | varchar(1000) | default ''; e.g. the improvement ticket number |
| `undo_of` | varchar(36) | nullable; FK → `ebom_save.id`; unique, so a save is undone once at most |

`ebom_change`, one change; rows are only inserted

| Column | Type | Rules |
|---|---|---|
| `id` | integer | PK, autoincrement |
| `save_id` | varchar(36) | FK → `ebom_save.id` |
| `process_code` | varchar(20) | default ''; '' = shared parts data. Per change, because one save can touch several processes |
| `entity` | varchar(30) | the table: `ebom_row`, `ebom_process_item`, `ebom_req_*`, `part_group`, `item_part`, `item_model`, `substitute_group`, `substitute_member` |
| `entity_key` | varchar(200) | natural key of the row, e.g. `PA\|FABMTL21100101\|QC-3104` |
| `target_code` | varchar(14) | default ''; history per target |
| `item` | varchar(50) | default ''; history per code |
| `old_value`, `new_value` | JSON, nullable | no old value = added; no new value = deleted |

Indexes: `save_id`; (`process_code`, `target_code`); `item`.

| Reason | When |
|---|---|
| `INITIAL` | First registration, or adding missing codes |
| `IMPROVEMENT` | Machine improvement: codes added or removed, quantity changed; the ticket number goes in the note |
| `MODEL_CHANGE` | Codes for a new model, or the models of a code changed |
| `REPLACEMENT` | A discontinued code replaced by a new one (substitute group) |
| `CORRECTION` | Fixing a wrong registration, or undoing a save |
| `REMOVED` | The part was taken off the target |

Undo: every change of the save must still hold its `new_value`; otherwise the undo is refused with
the rows changed since. When allowed, a new save (reason `CORRECTION`, `undo_of` = the undone save)
writes the reversed changes.

### 4.5 Computed when read

- Similar key of a target: process + machine name without its line number + unit name + assembly
  name (the levels the target has). The line number is `line_id` without "#" (201 for #201), removed
  as a whole word; names are trimmed and compared ignoring case. The name of a machine or unit is the
  one its EM Nos carry (the most frequent if they differ).
- Placed count of a process code: rows of the process with the same code or a code of its substitute
  group. Zero means still to do.
- Planned models of a target: `production_model` rows of its line and process with `is_planned`.
- Required type R is met at target T when an effective `ebom_row` d of R's process sits at T, below T
  (`d.target_code` starts with T) or above T (T starts with `d.target_code`), and d's code or a code
  of its substitute group has `item.catalog_group` equal to the current name
  (`item_category.description`) of one of R's categories, or is in one of R's part groups.

## 5. Rules checked on save

Data
- Codes and targets are upper-cased and trimmed. A target is an EM No of the process, or the first 10
  or 12 characters of one.
- A code must be in `item`; the input looks it up in EMS first. An unknown code is refused; a Stop PO
  or disuse code gives a warning and is saved.
- One row per substitute group on a target, and one process code per substitute group in a process (a
  code outside groups is a group of its own). A code typed where its group already has a row goes into
  that row.
- The same code or substitute group on a target and on a target above or below it: warning.
- Two or more codes of one part group on a target, none with an item model: warning (each variant
  would count).
- `item_model.model_code` must be in Settings › Models; the categories of a required type must be in
  `item_category`, its targets in its process.

Substitute groups
- At least one code and exactly one primary code.
- Adding a code to a group while a target holds separate rows for two codes of that group is refused,
  with the targets to merge by hand.
- Removing a code from a group, or deleting a group, while EBOM rows hold that code: the request says
  for each row whether it moves to the primary code or keeps the removed code; otherwise it is
  refused. These row changes join the same save and may span several processes.

Saving
- A reason is required.
- A save is a batch, like Settings: one wrong change and nothing is saved. A row changed by someone
  since it was read (`updated_at`; substitute groups: `version`) is refused. On link tables, adding a
  pair that exists or removing one that is gone is refused.
- With `dry_run` the save runs every check and returns its effects (targets, lines and processes
  touched) and warnings without writing; the screen shows them, then sends the same request again.

Other screens
- Settings › Equipment and deleting a process: `IN_USE` as in 4.1.
- Settings › Models is never blocked by EBOM data; the Parts tab warns about item models that are on
  no line.

## 6. Permissions

One permission per action, in `auth/permissions.py` and the web's `utils/permissions.ts`:

| Permission | Who (scope) | Covers |
|---|---|---|
| reading | every signed-in user, all processes | EBOM, Parts, Progress, history, export |
| `ebom.edit` (new) | REQUESTOR (`PROCESS`: their current process, without the common-item exception of `scopes.check_process`); ADMIN (`ALL`) | process codes, EBOM rows, required types |
| `parts.edit` (new) | REQUESTOR and ADMIN (`ALL`) | part groups, the part group of a code, item models |
| `replenishment.substitute.edit` (unchanged) | REQUESTOR and LEC (groups carry no team, so the scope narrows nothing), super admins | substitute groups, and the EBOM rows of any process that a group change moves |

- Each change in a save needs its own permission; a save holding one change the user may not make is
  refused whole.
- Undoing a save needs the permissions its changes needed.

## 7. API outline

Settled while building step 1; not reviewed by the user. Prefix `/api/v1/ebom`; errors and conflicts
as in master data.

| Call | Does |
|---|---|
| `GET /processes/{code}` | Targets of the process (machines › units › assemblies from `equipment`, with line, names, similar key, planned models), process codes with placed counts, rows, required types with their status per target |
| `POST /processes/{code}/save` | One save: `reason`, `note`, `dry_run`, and the upserts and deletes of process codes, rows and required types (with their sources and targets); returns the save id, the keys changed, the effects and the warnings |
| `GET /parts?process=` | Codes in use in the process (process codes and rows): category, part group, models, substitute group, stock, status, targets using each |
| `GET /part-groups` | Part groups with their number of codes and targets |
| `POST /parts/save` | One save of shared data: part groups, part groups of codes, item models, substitute groups (with `version`) and, for removed members, the choice per row (`MOVE_TO_PRIMARY` or `KEEP`) |
| `GET /history?process=&target=&item=&save=` | Saves and their changes, paged |
| `POST /saves/{id}/undo` | Undo a save; `dry_run` too |
| `GET /progress?process=&line=&level=` | The Progress tab |

`/api/v1/replenishment/substitute-groups` keeps its JSON for the Suggestions screen. Until step 2
moves group editing to EBOM › Parts, its PUT and DELETE write through the same service with reason
`REPLACEMENT`, and refuse a change that needs a choice per row.

The Excel export is built in the web (`utils/xlsx.ts`) from these reads.

## 8. Screens

### 8.1 EBOM menu

A new EBOM item in the left menu with five tabs: Register, Parts, Progress, Queue (greyed, "coming"),
Wrong use (greyed, "coming"). Each tab has a process selector; texts in en and vi (`i18n.md`).

### 8.2 Register tab

Header: process, line filter, mode (By target / By code), search on EM No, name or code.

By target (many codes to one target):
- Left: a tree. First "Codes of the process" (N codes, M not placed), then machines (line, missing
  required types), units and assemblies (number of rows, or "no codes").
- Right, for the selected target: its path (machine › unit › assembly), line and planned models;
  Excel, History, Save (number of unsaved changes).
  1. Registered codes: code (with its substitute codes; a stopped code shows "stopped, use up stock
     (12)"), name, part group, models (planned or not), quantity, how many similar targets have it,
     delete. Rows that are not effective are dimmed. "+ Add codes" (type or paste many) and "+ Take
     from the codes of the process".
  2. Suggestions from the similar targets: codes they have and this target lacks, with how many have
     each and their usual quantity; "Add selected".
  3. Apply the unsaved changes to similar targets: a checklist of similar targets (line filter) and a
     summary before saving ("add QC-3104 ×4 to 12 targets without it; 2 have another quantity (6):
     keep / overwrite"). Only the rows just changed are copied; another quantity is kept unless
     overwrite is chosen.
  4. Required types of the machine: met or missing, and where missing; "Edit required types" (define
     the types of the process, attach them to targets, suggestions from similar machines).

By code (one code to many targets): pick a code and a common quantity; similar groups are listed with
their targets (EM No, line, has it, quantity); tick a whole group or single targets. Ticking a machine
or unit registers at that level. Save (N targets).

Typing or pasting codes: look up the catalogue, else EMS; unknown codes are refused, Stop PO and
disuse codes warned; a code whose substitute group already has a row on the target goes into that row.

Saving: one reason and note for the whole save, which may cover many targets; the dry run shows the
targets and lines touched, and the warnings, first.

### 8.3 Parts tab

Shared by every process; replenishment rules will read it later. Sub-tabs:
- Codes in use: every code of the process (process codes and rows), with category, part group,
  models, substitute group, stock, status and the targets using it; part group, models and substitute
  group are edited in the table. Choosing a part group suggests the codes of the same group, to give
  them models.
- Part groups: create, rename, merge; the number of codes and targets using each.
- Substitute groups: takes over the Substitute groups tab of the Suggestions screen (list, edit,
  import) on the new tables. A new code added to a group (and made primary) shows on every EBOM row of
  the group; removing a code asks, for each row holding it, to move to the primary code or keep it.

Before saving, the screen lists the processes using the codes changed. Warnings: item models on no
line; codes of one part group on one target without models.

### 8.4 Progress tab

Filters: process, line, by machine or by unit. One line per machine (or unit):

| Column | Meaning |
|---|---|
| Assemblies with codes | assemblies with at least one row of their own / all assemblies, and the percentage |
| Required types met | met / attached, with the names missing |
| Rows at machine or unit level | a count; these rows are real registrations (decision 7), shown so they can be reviewed |
| Differs from similar targets | assemblies missing a code that more than half of their similar targets have, or holding a code that fewer than half have (similar groups under 3 targets skipped). A real improvement or a wrong registration: worth a look |
| Updated | the last save on it |

A last line counts the codes of the process: N codes, M not placed. Progress measures coverage, not
correctness. Clicking a line opens the Register tab on that machine.

### 8.5 History

By target, by code or by save: who, when, reason, note, and the old and new value of each row. A
whole save can be undone (section 4.4).

### 8.6 Excel export

Export only (import later), for a process or the current filter, three sheets:
- Registration: process, level, target, name, code, substitute codes, quantity, models.
- Required types: type, categories, part groups, targets, status.
- Parts: code, name, category, part group, models, substitute group.

## 9. Migration and sample data

One migration after the current head (0047 when this was written):
1. Create the 13 tables.
2. Copy each `substitute-group` document to `substitute_group` (id, name, direction, note,
   `createdBy`, version) and `substitute_member` (codes in order, `is_primary` for `primaryCode`),
   then delete the documents.
3. Drop `equipment.element` (Alembic batch mode, as earlier migrations).

Downgrade: drop the 13 tables, write the groups back as documents, add `element` back empty.

Sample data (`sample-data.md`): drop `element` from `seed/sample/equipment.json` (all 530 EM Nos have
one); add part groups, item models, process codes, rows at machine, unit and assembly level, a
required type and saves in the history, with codes from the sample item data. The shape, on process
PA, line #201:

| Target | Code | Qty | Shows |
|---|---|---|---|
| FABMTL2110 (machine) | QC-5001 | 2 | serves the whole machine |
| FABMTL211001 (unit) | QC-6002 | 1 | serves the whole unit |
| FABMTL21100101 (assembly) | QC-3104 | 4 | a vacuum pad |
| FABMTL21100101 | QC-2001 | 1 | shown with QC-2009, the primary of its substitute group; one quantity |
| FABMTL21100101 | QCAC00001 | 2 | counts only while Model_D201 is planned on #201 for PA |

Process codes QC-7700 (not placed) and QC-3104 (placed once). Part groups Diaphragm Lower (QCAC00001,
QCAC00002) and Fiber Sensor (QC-2001, QC-2009). Required type Sensor (category 976, part group Fiber
Sensor) on FABMTL2110: met through the QC-2001 row.

## 10. Acceptance scenarios

| | Situation | The requestor | Result |
|---|---|---|---|
| A | A process with no EBOM | pastes 23 codes into the codes of the process (`INITIAL`) | Progress: 23 codes, 23 not placed |
| B | A vacuum pad on 48 buffer stages over 4 lines | By code: QC-3104, ticks the similar group, quantity 4, saves | 48 rows in one save; the code is placed |
| C | Line #305 improved: one more sensor on one assembly | By target: adds the code, not applied to similar targets (`IMPROVEMENT`, ticket number) | the assembly counts under "differs from similar targets", with its reason in the history |
| D | Model D201 → D202, with another diaphragm | Parts: Model_D202 and Diaphragm Lower on QCAC00002; the app suggests the 12 targets holding the group with another model; adds QCAC00002 (`MODEL_CHANGE`) | once D202 is planned in Settings › Models, the QCAC00002 rows count and the D201 rows are dimmed; nothing is deleted |
| E | QC-2001 discontinued, QC-2009 bought instead | Parts: QC-2009 added to the group of QC-2001 as primary (`REPLACEMENT`) | the 40 targets with QC-2001 show QC-2009 on the same row, same quantity; QC-2001 shows "stopped, use up stock (12)" |
| F | A wrong code registered on 48 targets | History: that save, Undo | a new `CORRECTION` save restores them |
| G | QC-2001's stock used up | Parts: QC-2001 removed from the group, its rows moved to the primary (`REPLACEMENT`) | each row with QC-2001 now holds QC-2009; one save, which can be undone |

Step 1 also tests a full registration on an empty database, and the substitute-group move before and
after (same groups, codes, primary codes and API JSON).

## 11. Risks

| Level | Risk | Mitigation |
|---|---|---|
| High | A wrong bulk action (one code on 48 targets) spreads fast | the dry run shows the targets and lines; reason required; a whole save can be undone; another quantity is overwritten only when chosen |
| High | Shared parts data: process A's requestor gives a code a model or a substitute group, and process B's EBOM changes | the processes affected are shown before saving; history and undo |
| Medium | Name matching fails when names differ between lines | matching only suggests, nothing is stored; a later Equipment view of near-identical names helps clean them |
| Medium | Rows left at a coarse level | Progress shows the codes not placed and the rows at machine or unit level; its main figure counts assemblies |
| Medium | Missing item models: every variant of a part counts | warning for codes of one part group on a target without models |
| Medium | Settings › Models incomplete, so model rows do not count | each target shows its planned models; warning for item models on no line |
| Medium | Moving substitute groups under the running Suggestions screen | the migration copies everything; a before/after test compares groups, codes, primary codes and the API JSON |
| Low | EMS `ebomQty` and the app's EBOM drift apart | accepted in the first release; export to compare; sync when EMS has an EBOM API |

## 12. Build order

| Step | Content |
|---|---|
| 1 | Backend: migration, models, the substitute-group move, API, checks, history, undo, permissions, `IN_USE` for equipment and processes. Element removed everywhere: API, Settings › Equipment (table, drawer, import), types, i18n, seed. Tests as in section 10. |
| 2 | Parts tab: codes in use, part groups, item models, substitute groups. The Suggestions screen's Substitute groups tab moves here: ask the user before removing the old tab. |
| 3 | Register tab: tree, By target and By code, suggestions, apply to similar targets, required types, reason, history. |
| 4 | Progress tab. |
| 5 | Excel export. |

## 13. Settled while writing this plan

- Substitute-group editors stay as in the code: REQUESTOR, LEC and super admins. Review 5 listed ADMIN
  by mistake; the user chose "keep as today".
- Saves take a dry run, which gives the effects and warnings the screens show before saving.
- `ebom_change.entity_key` holds natural keys, so an undo finds a row deleted and added again.
- The Progress figure "rows at machine or unit level" is information, not a to-do: decision 7 made
  these rows real (review 3 called them rows to move down).
- "Differs from similar targets" is defined as in 8.4.
- The old substitute-group API keeps writing until step 2 (section 7).
- The export has no element column.

## 14. Later, not in the first release

- Queue: EMS stock issues and purchase requests suggest EBOM and rule registration.
- Matching back to the EBOM with the per-process setting (decision 7), and the Wrong use report.
- Replenishment rules read item models.
- Periodic registration rounds and reminder mails.
- Excel import.
- Sync with EMS `ebomQty` when EMS offers an EBOM API.
