# EBOM build – handoff

State of the build of `docs/plans/ebom-plan.md` (section 12), for the next session. The user asked
to build steps 1–5 without stopping ("tự hoàn thành đến khi hoàn thiện").

## Done (committed, checked)
| Step | Commit | Checks |
|---|---|---|
| 1 backend: 13 tables, migration `0048_ebom`, API `/api/v1/ebom`, save checks, dry run, history, undo, permissions, `IN_USE`, sample `seed/sample/ebom.json` | `0ee71b4` | `check_py_changed.py --full`: all pass (291 tests) |
| 1 web: element removed (Equipment, import, sample), `ebom.edit` / `parts.edit` mirrored in `utils/permissions.ts` | `a01e0a8` | `check:changed --full`: eslint, limits, tsc, build pass; 6 test failures that already fail at HEAD (4 in `App.smoke.test.tsx` "purchase registration flow", conventions `hexColour` from `BrandLogo.tsx` and `translationKeyMissing` from `Sidebar.tsx`) |

procurement-api must be restarted to run migration 0048 (ask the user; never restart it yourself).

## Step 2 (Parts tab): written, not checked, not committed
In the working tree of procurement-web:
- New: `types/ebom.ts`, `services/ebomApi.ts` (calls, `saveProblems`, `lookupCodes` = catalogue then EMS lookup),
  `components/ebom/`:
  - `useEbom.ts`: `useEbomQuery` (load with token, key-guarded, `reload`), `useEbomProcess` (URL › current › first active), `useEbomRights`
  - `ebomUi.tsx`: table classes, `ModalFrame`, `ItemFlags`, `CodeCell`, `ProcessSelect`, `shortTime`
  - `ProblemList.tsx` (`problemText`, `errorText`: map `code` to `ebom.problem.*` / `ebom.error.*`)
  - `SaveDialog.tsx`: reason + note, dry run on open, effects, warnings, problems, per-row choice for `ROW_CHOICE_NEEDED`
  - `HistoryDrawer.tsx`: saves with changes, Undo (dry run, reason CORRECTION)
  - `parts/`: `codesDraft.ts`, `usePartsData.ts`, `CodesPanel.tsx`, `PartGroupsPanel.tsx` (`SaveRequest`, `GroupEdit`), `SubstituteDrawer.tsx`, `SubstituteImport.tsx`
  - `replenishment/SubstituteImportPreview.tsx`: preview table, columns and error rows extracted from `SubstituteImportModal.tsx` (which now uses them)
- Changed: `routes/config.ts` (`ROUTES.EBOM`, `EBOM_TABS`, `ebomTabFromSlug`, `ebomPath(tab, {process, target})`) + test,
  `AppRoutes.tsx` (lazy `EbomView`), `types/navigation.ts` (`'ebom'`), `Sidebar.tsx` (EBOM item, signed in only) + test,
  `Header.tsx`, `locales/nav.ts`, `locales/header.ts`, `setup/ProcessPicker.tsx` (optional `nameOf`, `noneText`),
  `utils/substitutes.ts` (preview `lookup` returns `unknown`).

Still to write for step 2:
1. `components/ebom/parts/SubstitutePanel.tsx` (table of groups, find, Excel menu: export via `exportGroupsTable(groups.map(asOldGroup))`, template, import; edit/delete → `SaveRequest`).
2. `components/ebom/parts/PartsTab.tsx`: `PageToolbar` with the EBOM `sections`, `ProcessSelect`, History, Save (n) for the codes draft; segmented sub-tabs codes / part groups / substitute groups; one `SaveDialog` running `ebomApi.saveParts(token, {...changes, row_choices}, meta)`; after a save: clear the draft, `reload`, toast.
3. `components/views/EbomView.tsx`: tab from the URL, process from `?process=`, signed out → empty state; Queue and Wrong use greyed "coming" (add `disabled` + `title` to `TabDef` in `common/Tabs.tsx`).
4. Locales `i18n/locales/ebom.ts` and `ebomParts.ts` (en + vi; register both in `translations.ts`); every `t('ebom.*')` / `t('ebomParts.*')` key used above. Vietnamese terms: cơ cấu (target), mã của công đoạn, mã đang dùng, nhóm phụ tùng, nhóm thay thế, mã chính, loại bắt buộc, cơ cấu tương tự, áp cho tương tự, chưa đặt; reasons: Đăng ký lần đầu, Cải tiến máy, Đổi model, Thay mã, Sửa sai, Tháo bỏ phụ tùng.
5. Tests (`codesDraft.test.ts`, a `PartsTab` render test with mocked API), `npm run check:changed`, then `-- --full`, commit with `scripts/commit-snapshot.sh` (new files).

Limits to respect: each function ≤ 50 lines (components included), files ≤ 600 lines, no `text-slate-400` on words,
`bg-white` always with `dark:bg-`, no hand-written `role="tablist"`.

## Next steps
- 3 Register tab: tree (process codes, machines › units › assemblies), By target (rows, suggestions from similar, apply to similar keep/overwrite, required types), By code, save dialog, history.
- 4 Progress tab (`GET /progress`, machine/unit, line filter, click → `ebomPath('register', {process, target})`).
- 5 Excel export (3 sheets: Registration, Required types, Parts; `utils/xlsx.ts` needs a multi-sheet writer).
- Keep the old Substitute groups tab of Suggestions; removing it needs the user's OK.
- `run.sh` changes belong to another session: leave them.
