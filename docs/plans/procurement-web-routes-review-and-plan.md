# `procurement-web` — Route Review & Improvement Plan

> Ngày tạo: 2026-12-19  
> Phạm vi: `services/frontend/procurement-web/src/routes/config.ts`, `AppRoutes.tsx`, `SetupView.tsx`, `ProgressView.tsx`, `OpsView.tsx`, `SuggestionsView.tsx`, `RequisitionsView.tsx` và toàn bộ các lời gọi `navigate(...)`.

---

## 1. Bản review hiện trạng route (`BrowserRouter`)

| Route | View / Hành vi | Tab con trên URL | Guard quyền | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `/` | Redirect → `/qcode-lookup` | — | — | Mặc định |
| `/qcode-lookup` | `QCodeLookupView` | — *(1 tab)* | — | Part Lookup |
| `/suggestions` | `SuggestionsView` | ❌ Không có trên URL (`To buy`, `Rules`, `Substitute groups` lưu state) | — | Mất tab khi F5 / không share link trực tiếp được |
| `/purchase-prep` | `PurchasePrepView` | — | — | Registration |
| `/progress`, `/progress/:tab` | `ProgressView` | ✅ `requisition`, `batch`, `po-lines` | `can.readRequisitions` / `can.readEmsPo`; không có tab → `/` | Slug sai → tab đầu tiên khả dụng |
| `/po-tracking` | Redirect → `/progress/po-lines` | Legacy redirect | — | Bookmark cũ |
| `/dashboard` | `DashboardView` | — | — | Dashboard |
| `/requisitions` | `RequisitionsView` | ❌ Không có trên URL (các perspective: Appraisal, PO Request, Leader Session…) | — | Mất perspective khi F5 / không share link trực tiếp được |
| `/settings`, `/settings/:tab` | Redirect → `setupPathForOldSettings()` | Legacy redirect (`equipment`, `personnel`→`people`, `reasons`/`alerts`→`policy`, `sg`→`sg-targets`, `sourcing`→`contacts`, `users`; còn lại → `organisation`) | — | Bookmark cũ |
| `/setup`, `/setup/:section` | `SetupView` | ✅ 10 section: `organisation`, `people`, `processes`, `equipment`, `models`, `contacts`, `sg-targets`, `policy`, `users`, `ems-sync` | Ẩn `users` (`!grantRoles && !editPersonnel`), ẩn `ems-sync` (`!syncEmsPo`) | Slug sai hoặc bị ẩn → `/setup/organisation` |
| `/ops`, `/ops/:tab` | `OpsView` | ✅ `dashboard`, `runs`, `run`, `workflows`, `connectors`, `database` | `can.readOps` (false → `/`); `database` thêm `can.readOpsDatabase` (false → `/ops/dashboard`) | Super admin |
| `/ops/run/:runId` | `OpsView` | Run inspector | `can.readOps` | Chi tiết run |
| `*` | Redirect → `/qcode-lookup` | Catch-all | — | — |

### Các điểm đã làm tốt
* **0 dead link nội bộ:** toàn bộ `navigate(...)` trong dự án đều trỏ tới route hợp lệ:
  * `DashboardBlocks` → `ROUTES.REQUISITIONS` (kèm `state`)
  * `CodeIssuePanel` → `setupPath('contacts')`
  * `LeaderSessionPanel`, `LecOverview` → `setupPath('sg-targets')`
  * `LineDrawer` → `setupPath('models')`
  * `OpsView`, `DashboardTab`, `RunsTab`, `RunActions`, `RunInspectorTab`, `WorkflowsTab` → `opsPath(...)` / `opsRunPath(...)`
  * `ProgressView` → `/progress/:tab`
  * `SetupView` → `setupPath(next)` (kèm `useLeaveGuard` cảnh báo khi có thay đổi chưa lưu giữa các tab Settings)
* **`migrateLegacyHash()`** xử lý sạch các bookmark cũ dạng `/#/path?query` trước khi `BrowserRouter` khởi chạy.

---

## 2. Các vấn đề / điểm cần cải tiến

1. **Tab con chưa đồng bộ lên URL ở 2 màn hình lớn:**
   * `SuggestionsView`: chưa có `/suggestions/:tab` (`to-buy`, `rules`, `substitute-groups`).
   * `RequisitionsView`: chưa có `/requisitions/:tab` cho các perspective (Appraisal, PO Request, Leader Session…).
2. **Chưa có route cho EBOM** (nếu triển khai màn hình đăng ký EBOM):
   * Chưa có `/setup/ebom` trong `SETUP_SECTIONS` (và chưa có backend endpoint `/api/v1/ebom`).
   * Ghi chú tham khảo: trường `ebomQty` hiện chỉ mới tồn tại trong `ems-simulation` (`POST /ems/equipment/em_no/lowest_list.do`, dataset `ds_List`).
3. **Legacy query param `?part=alerts`:**
   * `/settings/alerts` redirect về `/setup/policy?part=alerts` — cần kiểm tra `PolicyPage` có đọc đúng query param `part` không khi dọn legacy.
4. **Cảnh báo mất dữ liệu chưa lưu trong `SetupView`:**
   * `useLeaveGuard` hiện chỉ chặn chuyển tab/group **bên trong Settings**. Khi bấm sang menu Sidebar khác (`Suggestions`, `Dashboard`…) hoặc reload trang (`beforeunload`), chưa có cảnh báo.
5. **Comment cũ trong `SetupView.tsx` (dòng 99):**
   * Vẫn ghi *"The old Settings stays at /settings until it is removed"*, trong khi `/settings` thực tế chỉ còn là redirect.

---

## 3. Kế hoạch thực hiện (ưu tiên từ cao → thấp)

### Bước 1 — Đồng bộ URL sub-route cho `Suggestions` & `Requisitions`
* **File:**
  * `src/routes/config.ts`: thêm `SUGGESTIONS_TABS`, `suggestionsPath(tab)`, `REQUISITIONS_TABS`, `requisitionsPath(tab)`.
  * `src/routes/AppRoutes.tsx`: thêm route `/suggestions/:tab` và `/requisitions/:tab`.
  * `src/components/views/SuggestionsView.tsx`: đọc `useParams<{ tab?: string }>()`, redirect slug sai về `/suggestions/to-buy`, chuyển tab bằng `navigate(...)`.
  * `src/components/views/RequisitionsView.tsx`: đọc `useParams<{ tab?: string }>()`, giữ tương thích với `location.state` từ `DashboardBlocks`.
* **Mục tiêu:** F5 giữ nguyên tab, nút Back/Forward hoạt động tự nhiên, gửi link trực tiếp mở đúng tab.

### Bước 2 — Xác minh legacy `?part=alerts` & dọn comment cũ
* Kiểm tra `src/components/setup/policy/PolicyPage.tsx` có đọc `useSearchParams().get('part')` không; nếu chưa thì bổ sung để `/settings/alerts` hoạt động đúng.
* Cập nhật comment dòng 99 của `src/components/views/SetupView.tsx` cho đúng thực tế (`/settings` là legacy redirect).

### Bước 3 — Cảnh báo unsaved changes khi rời `SetupView`
* Bổ sung listener `beforeunload` trong `UnsavedChangesProvider` (`src/components/setup/unsavedChanges.tsx`) khi tổng số thay đổi chưa lưu > 0.
* (Tùy chọn) Mở rộng guard khi điều hướng qua `Sidebar`.

### Bước 4 — Chuẩn bị route cho EBOM *(khi bắt đầu làm tính năng EBOM)*
* Chốt vị trí đặt màn hình (`/setup/ebom` trong nhóm `Master data` hoặc tab riêng trong `Purchasing`).
* Thêm section vào `SETUP_SECTIONS`, `SECTION_ICONS`, `SECTION_LABEL_KEYS`, `SECTION_GROUP` trong `SetupView.tsx`.

---

## 4. Lệnh kiểm tra sau khi sửa (chạy trên máy khác)

```powershell
Set-Location services/frontend/procurement-web
npx tsc --noEmit
npx vitest run
```

Kiểm tra thủ công trên trình duyệt:
* `/suggestions/rules`, `/suggestions/substitute-groups` (F5 giữ nguyên tab, Back/Forward đúng).
* `/requisitions/<tab>` và link từ `Dashboard` vẫn vào đúng perspective kèm bộ lọc.
* `/settings/alerts` mở đúng phần Alerts trong `PolicyPage`.
* `/setup/unknown-slug` redirect về `/setup/organisation`.
* Có thay đổi chưa lưu ở `Organisation` → thử reload trình duyệt xem có cảnh báo `beforeunload`.
