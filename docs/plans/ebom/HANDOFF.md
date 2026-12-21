# EBOM build – handoff

State of the build of `docs/plans/ebom-plan.md` (section 12), for the next session. The user asked
to build steps 1–5 without stopping ("tự hoàn thành đến khi hoàn thiện").

## Done (committed, checked)
| Step | Commit | Checks |
|---|---|---|
| 1 backend: 13 tables, migration `0048_ebom`, API `/api/v1/ebom`, save checks, dry run, history, undo, permissions, `IN_USE`, sample `seed/sample/ebom.json` | `0ee71b4` | `check_py_changed.py --full`: all pass (291 tests) |
| 1 web: element removed (Equipment, import, sample), `ebom.edit` / `parts.edit` mirrored in `utils/permissions.ts` | `a01e0a8` | `check:changed --full` |
| 2–5 web: EBOM menu and route, Parts tab (codes in use, part groups, substitute groups with import), Register tab (tree, By target, suggestions, apply to similar, required types, By code, save dialog, history), Progress tab, Excel export (3 sheets, `xlsxWorkbookBytes` / `downloadWorkbook` in `utils/xlsx.ts`, `utils/ebomExport.ts`), en/vi locales `ebom`, `ebomParts`, `ebomProgress` | `1078fdd`, `7f7c421`, `3cb8c82` | `check:changed --full`: eslint, limits, tsc, build pass; 6 test failures that already fail at HEAD (4 in `App.smoke.test.tsx` "purchase registration flow", conventions `hexColour` from `BrandLogo.tsx` and `translationKeyMissing` from `Sidebar.tsx` `nav.appTitle/appSubtitle`) |

procurement-api must be restarted to run migration 0048 (ask the user; never restart it yourself).

## Layout of the web code
- `components/views/EbomView.tsx`: tab from the path, process and target from the query; Queue and Wrong use greyed "coming".
- `components/ebom/`: shared pieces (`useEbom.ts`, `ebomUi.tsx`, `ProblemList.tsx`, `SaveDialog.tsx`, `HistoryDrawer.tsx`).
- `components/ebom/register/`: `RegisterTab.tsx` (toolbar, filters, save, history), `useRegister.ts` (data + draft),
  `registerDraft.ts` (draft until Save), `registerModel.ts` (tree, similar targets, suggestions, required types),
  `TargetTree`, `TargetPanel`, `RowsTable`, `SimilarPanel`, `ReqTypes`, `ProcessCodesPanel`, `ByCodePanel`, `AddCodes`.
- `components/ebom/parts/`: `PartsTab.tsx` and its panels; `components/ebom/progress/ProgressTab.tsx`.

## Open
- Not yet tried against a running procurement-api with migration 0048 (needs the restart).
- Substitute groups are edited on Suggestions only (user's decision): the Parts tab has no substitute sub-tab; a group name in Codes in use leads to Suggestions › Substitute groups.
- Later (plan section 13): Queue, Wrong use, Excel import.
