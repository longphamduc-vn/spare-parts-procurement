# Plan: a new Settings screen in the layout of Part Lookup and Registration

Status: step 1 done (`f158e70`, shared kit); steps 2–3 Organisation and People done (`8933d9d`
pages, `932a539` shell at `/setup/:section`). The old Settings stays at `/settings` while sections
move one by one; when the last one has moved, it is removed (step 6). Not built yet: the "Open in
the new Settings" link in the old tabs and the overflow menu of `Tabs`.

Read first: `CLAUDE.md`, `docs/PROJECT_CONTEXT.md`, `.claude/rules/frontend-ui.md`, `i18n.md`,
`clean-code.md`, `lessons.md`, `parallel-sessions.md`. The first section to move is the
organisation, see `docs/plans/org-structure-plan.md`.

## 1. The shared page layout (what "in sync" means)

Part Lookup (`views/QCodeLookupView.tsx`) and Registration (`replenishment/CartTab.tsx`) are
built from the same blocks, top to bottom:

| # | Block | Built with today |
|---|---|---|
| 1 | Page title + one-line subtitle, in the app header | `layout/Header.tsx` (`viewInfo`), i18n `nav.*` |
| 2 | Toolbar line: underline tabs left; right: "x of y items", Reset (rose link), primary blue button, secondary outlined button (Export CSV) | `common/Tabs` with `actions` (`QCodeLookupToolbar.tsx`) |
| 3 | Input card: what to load or search (paste box, "Find in results") | a `section` card (`QCodeSearchBox.tsx`), `common/FindInput` |
| 4 | Results card: filter chips with counts left, view switch right (Table / other view), then the table, empty state centred (icon + one line) | `common/FilterChips`, `QCodeTable` / `common/DataTable`, `QCodeResultsSection.tsx` |
| 5 | Floating selection bar when rows are checked: count, actions, Clear | `common/SelectionBar.tsx` (`SelectionBar`, `selectionButton`; moved from `qcode/table/QCodeTable.tsx`) |
| 6 | Details and edits in a right drawer, never inline editors in the table | `common/Drawer` (`QCodeDetailDrawer`, `RuleDrawer`) |

Settings today does not follow it: two tab rows (segmented groups + tabs), banners above every
master tab (`MasterSyncBanner`, `MasterDataLinks`), and each tab has its own layout (tree with
inline editors in `OrganisationTab`, spreadsheet grid in `OrganisationGrid`, cards elsewhere).

## 2. Small shared kit (extract, do not copy a third time)

These blocks are already repeated; extract them to `components/common/` before building the new
screen, and switch the existing screens to them in the same commit (behaviour unchanged, their
tests stay green):

| New in `common/` | From | Used by today |
|---|---|---|
| `SelectionBar.tsx` (`SelectionBar`, `selectionButton`) | `qcode/table/QCodeTable.tsx` | QCodeLookupView, SubmitBar, RulesTab, SuggestionsTab, ReviewBatchBar |
| `Panel.tsx` (the `section` card: `rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm`) | `QCodeResultsSection`, `CartTab`, `QCodeSearchBox` | those three |
| `PageToolbar.tsx` (Tabs + count + reset + action slots, optional progress line) | `QCodeLookupToolbar` (generic part only), `CartTab` toolbar | those two |
| `EmptyState.tsx` (icon + line) | `QCodeResultsSection` | it |

If a block cannot be shared without bending it (one caller needs special props), leave it where it
is: no forced extraction.

## 3. The new Settings screen

- Route `/setup/:section` and a sidebar entry "Settings (new)" under SYSTEM, shown to the same
  users as Settings. (`routes/` and `layout/Sidebar.tsx` are claimed by the ops-portal session:
  check `.claude/sessions/` and claim them only after it releases them.)
- View `views/SetupView.tsx`: one `PageToolbar` whose tabs are the sections moved so far
  (Organisation, People, Lines & EM No, Departments, Items, Reasons, Alerts, SG targets,
  Sourcing, Users, SSO). No second tab row; when there are more than ~7 sections, group them in
  the tab line's overflow menu (extend `Tabs` with an overflow, backwards compatible; not built yet).
- Each section is a folder `components/setup/<section>/` with:
  - `<Section>Page.tsx`: blocks 2–6 above only (≤ ~200 lines);
  - `use<Section>.ts`: loading, filters, selection, saving (through the existing contexts:
    `MasterDataContext`, `ProcurementContext`, `services/*Api.ts`);
  - `<Section>Drawer.tsx`: create / edit one row;
  - tests next to them.
- Read-only users see the same page without the action buttons and checkboxes (flags from
  `utils/permissions.ts`), plus `ReadOnlyNotice` once at the top, instead of the banners.
- `MasterSyncBanner` / `MasterDataLinks` become a small status line in the toolbar (last EMS sync,
  link "used by …" inside the drawer), not banners above the page.
- While a section is in both screens, the old tab shows a link "Open in the new Settings" (not built yet).

## 4. Sections, in order

| Step | Section | Page content (blocks 2–6) |
|---|---|---|
| 1 | Kit extraction (section 2) | no new screen yet |
| 2 | Screen shell + **Organisation** | toolbar: count, "Paste / import organisation" (primary), "Load from EMS", Export CSV; input card: find in results; chips: All / Teams / Parts / Units / Not in EMS / Budget differs; view switch: Table / Tree; drawer: edit a team, part or unit (Budget Team editable by ADMIN, processes of a unit); import = `OrgImportModal` of `org-structure-plan.md` |
| 3 | **People** | toolbar: count, "Add from EMS" (primary), Import Excel, Export CSV; chips by role (Engineer / Technician / LEC / Leader) and "No process"; drawer: person with team, part, processes (multi), role |
| 4 | Lines & EM No | chips by status / criticality; drawer per line or EM No; existing Excel import through `ImportDialog` |
| 5 | Departments, Items (catalogue sync), Reasons, Alerts, SG targets, Sourcing, Users, SSO | same blocks; Items keeps its crawl controls in the toolbar |
| 6 | Remove the old Settings | delete the old screen at `/settings` and its now unused components, and decide the final path (keep `/setup/:section` or move it to `/settings`, with a redirect from the other); ask the user first |

Each step: one commit with tests (vitest for the hook and page; existing tests of moved logic
kept), `npm run lint`, `typecheck`, `test`, `build`; translations and conventions guards.

## 5. Rules for the work

- Same colours, spacing and type as Part Lookup (`frontend-ui.md`); compare side by side in the
  browser, light and dark, before each commit.
- Texts through `t('setup.*', '...')` with en and vi; reuse existing `settings.*` keys where the
  text is the same.
- No `any`, no `console.*`, errors in Toast / `SaveErrorBanner`, never a silent empty table.
- Do not change the API for layout reasons; API changes belong to the section's own plan
  (`org-structure-plan.md` for Organisation and People).
- Shared files (`translations.ts`, `permissions.ts`, `Tabs.tsx`, routes, sidebar): claim only for
  the edit, re-read first, commit only your paths (`lessons.md`, private index if needed).
