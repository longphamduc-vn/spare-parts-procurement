# Settings in the layout of Part Lookup and Registration

Built. Settings live at `/setup/:section` (`views/SetupView.tsx`); the old `/settings/:tab` only
redirects there (`setupPathForOldSettings`). The page kit is described in `.claude/rules/frontend-ui.md`.

## Page layout (as Part Lookup and Registration)
1. Page title and subtitle in the app header (`layout/Header.tsx`, `viewInfo`).
2. Toolbar line: tabs left; count, Reset, one primary and secondary buttons right (`common/PageToolbar`).
3. Input card: what to load or find (`common/Panel`, `common/FindInput`).
4. Results card: filter chips with counts, view switch, table, empty state (`common/FilterChips`,
   `common/DataTable`, `common/EmptyState`).
5. Floating selection bar for checked rows (`common/SelectionBar`).
6. Details and edits in a right drawer, never inline editors in the table (`common/Drawer`).

## A section
- A folder `components/setup/<section>/`: `<Section>Page.tsx` (blocks 2–6 only), `use<Section>.ts`
  (loading, filters, selection, saving through the contexts and `services/*Api.ts`), a drawer for
  one row, tests next to them.
- Read-only users see the same page without actions and checkboxes (flags from
  `utils/permissions.ts`), with one read-only notice at the top instead of banners.
- API changes belong to the section's own plan, never to the layout work.
