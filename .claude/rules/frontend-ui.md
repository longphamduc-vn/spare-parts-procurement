---
paths:
  - "services/frontend/**/*.tsx"
  - "services/frontend/**/*.css"
---

# UI consistency (procurement-web)

Tailwind only. No inline `style={{}}` except computed values (widths, chart positions).
No hex colours in class names or code (`bg-[#338ced]`): use the palette below.

## Colours have meanings
| Role | Use | Do not use |
|---|---|---|
| Neutral (text, borders, surfaces) | `slate` | gray, zinc, neutral |
| Primary action, links, selection | `blue-600` hover `blue-700` | indigo, sky, purple for buttons |
| Success / done | `emerald` | green, teal |
| Warning / waiting | `amber` | yellow, orange |
| Danger / error / delete | `rose` | red |
| Categories, tags, chart series only | `indigo`, `violet`, `cyan` | — |
| Simulated-environment warning badge only (`SIMULATED EMS`) | `fuchsia` | — |

### Readable text (WCAG AA, 4.5:1)
| Text | Light | Dark |
|---|---|---|
| Body | `text-slate-900` / `-700` | `dark:text-slate-200` (page default) / `-300` |
| Secondary, captions | `text-slate-500` | `dark:text-slate-400` |
| Warning / success / danger words | `text-amber-700`, `text-emerald-700`, `text-rose-600` or `-700` | the `-400` / `-300` of the same hue |

The page is `bg-slate-100`: words placed straight on it (tabs, toolbars, legends) use
`text-slate-600`, since `slate-500` and `rose-600` fall under 4.5:1 there.
`text-slate-400` (2.6:1 on white) is only for icons, placeholders and disabled controls, never for
words. Never `text-amber-500/600` or `text-emerald-600` as text, icons included (the conventions guard counts both). White text on green: `bg-emerald-700`.

### Requisition status
One map for every screen: `utils/requisitionStatus.ts` (`STATUS_BADGE_VARIANT`, labels `status.*`).
New = blue, in review = purple, waiting for someone = amber, approved / received = green,
PO ordered = cyan, rejected = rose, draft / withdrawn = grey. Never a local status → colour map.
EMS price status (UP001–UP006): show only its name from `upStatusLabel` (`utils/qcodeStatusLabels.ts`),
never the raw code; code compares the codes, the user reads the text.

### Actions
- Blue is the only primary and the only "selected" fill (toggles, chips, segmented tabs).
- Green fill only for the approve / complete action of a step.
- A toolbar with several equal actions: at most one primary, the rest secondary.
- No coloured shadows (`shadow-blue-500/20`): `shadow-sm` for cards, `shadow-2xl` for modals and drawers.

### Charts
Tailwind colours only (`fill-blue-500`, `bg-rose-600`), each with a dark-mode pair. A sequence of
stages is one hue light to dark (`blue-300` → `blue-900`, reversed in dark mode); a second series
is `amber`; over limit / over budget is `rose`.

### Dark mode & Soft / Dim mode
The app follows the system light/dark setting until the user picks one (then it is stored), and
cycles `light → dim → dark` on the theme button. `dim` applies both `dark` and `dim` classes on
`<html>` so all `dark:*` utilities activate while CSS variables in `src/index.css` soften the dark
slate surfaces (`#1c2128` / `#22272e` / `#2d333b`).
Every light surface needs its dark pair:
`bg-surface dark:bg-slate-900` for cards and panels (`surface` = a touch under white, against glare;
inputs and buttons stay `bg-white dark:bg-slate-800`), `border-slate-200 dark:border-slate-800`,
`text-slate-900 dark:text-slate-100`, muted `text-slate-500 dark:text-slate-400`.
A class string with `bg-white` and no `dark:bg-` is a bug. Something that must stay white in dark
mode (technical drawings, a badge on a blue fill) says so with `dark:bg-white`.

`src/test/conventions.test.ts` counts low-contrast text, white without a dark pair, hex colours,
red, off-palette colours and coloured shadows; a count may only go down.

## Building blocks
- A new settings screen is a section of the new Settings (`/setup`, `components/setup/`), never a tab of
  the old `/settings`: the old one is being removed.
  Before a link to an old tab is redirected or removed, compare its functions one by one with the new
  page and run the `App.*.test.tsx` that drive it: a check by tab name missed manual departments.
- Use `components/common/*` first: `Drawer`, `Confirm`, `Tabs`, `DataTable`, `Badge`, `Toast`,
  `SortHeader` (sortable column title), `FilterChips` (quick filter row with counts), and the page
  kit `PageToolbar` (tabs, count, Reset, actions), `Panel` (card), `EmptyState`, `SelectionBar`.
- Reuse components, never rebuild a lookalike: when a screen should look or work like another, use
  that screen's own components; if they are still inline in its view, extract them into shared
  components first (both screens then use them), and add only what the new screen needs. Hand-made
  copies drift in titles, widths and cells (e.g. Suggestions vs Part lookup's `QCodeLookupView` table). Table rows: two lines at most (value + muted note), `table-fixed` widths, long
  text truncated with a `title`, actions on one line; short column titles (`L/T`, `Stock`). Check a
  screenshot at 1440 px (sidebar open) and 1920 px: stacked chips and 4-line rows were judged cluttered.
- Tab-line controls come from the kit, never a new button per feature: Excel template, import and
  export in the `Spreadsheet` `MenuButton` (Rules); grouping as a tree with `useTableHierarchy` +
  `HierarchyControl` (Hierarchy menu + Table/Tree) and `GenericGroupRow` (PO lines, Progress): a
  "Group by day" button, then a bare Table/Tree switch without the Hierarchy menu, were both refused.
- Several values picked in a table cell (processes): a drop-down of ticks reading the picked names
  when closed (`setup/ProcessPicker.tsx`), never a row of toggle chips: chips made rows 3-4 lines tall.
- Actions on selected rows live only in the floating `SelectionBar` (`common/SelectionBar.tsx`),
  never in a strip above the table: order primary, secondary, danger, then Clear; show only actions
  that apply to the selection (no Resume when nothing selected is paused). Whole-list actions
  ("Add due") stay on the tab line.
- Buttons (until `common/Button` exists, use exactly these):
  - primary: `px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50`
  - secondary: `px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800`
  - danger: as primary with `bg-rose-600 hover:bg-rose-700`
  - One primary button per dialog or toolbar.
- Modal overlay: `fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn`.
  z-index steps only: `z-50` modal, `z-[60]` modal over a drawer, `z-[80]` toast.
- Card: `bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm`.
  No bordered box inside a card: group its parts with spacing or a divider (box in box reads as clutter).

## Scale
- Text: `text-xs` body of dense screens, `text-sm` forms and reading text, `text-[11px]` table
  cells and badges, `text-[10px]` only for captions under a value. Never `text-[9px]`.
- Radius: `rounded-lg` buttons and inputs, `rounded-xl` cards, `rounded-2xl` modals and drawers,
  `rounded-full` pills and avatars. No other radius.
- Numbers, codes (Q-Code, EM No, PO No): `font-mono tabular-nums`, right-aligned in tables.
  Right-aligned column titles are right-aligned too, the sort icon before the title (else the title
  ends one icon short of the numbers). In a table row only the status badge has colour; other flags are grey chips.
- Dates shown as `yyyy-MM-dd` (and `HH:mm` when time matters) everywhere.

## States
Every list or table shows: loading, empty (with a one-line reason), and error states.
Disabled actions explain why (title/tooltip), they do not just disappear.
- Something that comes and goes (progress bar, notice) must not push the page: overlay it on an
  existing line or reserve its space (a refresh bar inserted in a `space-y` stack made the page jump).
- Keep admin panels calm: a summary row of figures, one toolbar, one state badge per row (the most
  important), filters as a select, and an empty screen with a single call to action. Stacked cards,
  chip rows and several badges per row were judged hard to read.
- Signed in, only an admin acting as admin picks the header's process and team (`scopeMode`); other roles (and "View as") are
  locked to their position. A screen filter that starts from them uses `useFollowedState`, never
  `useState(currentTeam)`: a copy made before the team was known hid every row.
- Filters go in `FilterBar` (`common/FilterBar.tsx`), chips in the `ChipStrip` atop the table card,
  as on Suggestions. A control on `inputClass` takes an important width (`!w-48`): every plain `w-*`
  loses to its `w-full` in the CSS order, and the filter stretches across the page.
- Rewriting or unifying a screen never removes a visible action or fact (Template, Add from EMS, a
  group's name, members' price/stock/badges) without asking: list what would go, even when its old
  backend is gone (rebuild it on the new one); the dropped component then looked dead to an audit.
- Small UI consistency work: agree one reference screen with the user first, then one agent and
  targeted checks (three parallel agents and a standard changed twice cost far too many tokens).
- A new default for a stored record (cart line, draft) also fills the records already saved, when
  their field is empty: set only at creation, the user's open cart still showed blank dates.
- Show an action when its rule helper allows it (`quoteCloseBlock`), never by repeating a status
  check: the rule widened and the button kept the old status gate.
