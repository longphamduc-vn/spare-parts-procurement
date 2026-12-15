# Thiết kế `procurement-api` và cách hoạt động của API, Nexacro, workflow

> Trạng thái: **giai đoạn 1 (khung service) đã xong** (2026-12-04): `services/backend/procurement-api`. Quyết định kiến trúc chốt ngày 2026-12-03.
> Mục 7 là phương án tra trạng thái PO; mục 8 là kế hoạch xây dựng theo giai đoạn (cập nhật 2026-12-04).
> `procurement-web` hiện vẫn lưu dữ liệu trong localStorage, và gọi thẳng EMS qua proxy `/ems/`.

## 1. Quyết định

**Tạo một service riêng là `services/backend/procurement-api`. Không đưa nghiệp vụ mua hàng vào `ops-workflow`.**

| Service | Vai trò |
|---|---|
| `procurement-api` (mới) | Nghiệp vụ mua hàng: yêu cầu mua, master data rules, review workbench, leader session, cost overview, phân quyền người dùng. Có DB riêng. |
| `ops-workflow` (có sẵn) | Là **cổng duy nhất** nói chuyện với hệ thống cũ (EMS/Nexacro). Chạy workflow YAML, lưu lần chạy, công bố read-model, bắn webhook. |
| `ems-simulation` | Giả lập EMS khi phát triển. Môi trường thật thì thay bằng EMS thật. |

Lý do:

- `ops-workflow` là engine chung: `core/` không biết gì về hệ thống cụ thể, code riêng nằm ở `connectors/`. Nếu nhét nghiệp vụ mua hàng vào, engine sẽ thành một ứng dụng nghiệp vụ.
- Hai bên có vòng đời dữ liệu khác nhau. Phiếu mua hàng là dữ liệu CRUD có transaction và lịch sử. Lần chạy workflow và read-model là dữ liệu "chụp lại" từ EMS.
- Lỗi được tách riêng: EMS chậm hoặc chết, hay worker bị nghẽn, thì người dùng vẫn mở và sửa phiếu được.

Quy tắc: `procurement-api` **không gọi EMS trực tiếp** và **không chép code connector Nexacro**. Mọi truy cập EMS đều đi qua một workflow.

**Ngoại lệ duy nhất: đăng nhập.** `procurement-api` tự gọi `/ems/common/login/login.do` để đổi `ssoId` thành hồ sơ người dùng. Đây là định danh, không phải dữ liệu nghiệp vụ, và đăng nhập phải chạy được kể cả khi engine dừng. Xem mục 9.

## 2. Luồng tổng thể

```
procurement-web ──► procurement-api ──(REST: trigger run / đọc dataset)──► ops-workflow ──(Nexacro XML)──► EMS
                          ▲                                                    │
                          └──────────── webhook run.* (ký HMAC) ◄──────────────┘
```

Có ba kiểu tích hợp:

| Nhu cầu | Cách làm |
|---|---|
| Dữ liệu cũ tra cứu thường xuyên (tồn kho, item, tiến độ PO) | Workflow chạy theo `cron` và `publish` vào một dataset. `procurement-api` đọc qua `GET /api/v1/datasets/{dataset}`, có thể cache sang DB riêng. |
| Thao tác theo yêu cầu (kiểm tra bổ sung phụ tùng cho một danh sách mã Q) | `procurement-api` gọi `POST /api/v1/workflows/{name}/runs` và lưu `run_id` vào phiếu. Khi nhận webhook `run.succeeded`, nó gọi `GET /api/v1/runs/{run_id}/result` để lấy kết quả. |
| Workflow cần dữ liệu của procurement | Trong YAML dùng connector `type: http` và step `call` để gọi ngược lại `procurement-api`. |

## 3. API REST của `ops-workflow` (cổng 8000)

Xác thực bằng header `X-API-Key`. Mỗi key có các scope như `runs:trigger`, `runs:read`, `approvals:decide`, `database:read`, `webhooks:manage`, `admin`. Cấu hình key qua `OPSFLOW_API_KEY`, `OPSFLOW_ADMIN_KEY` và `OPSFLOW_API_KEYS_HASHED`.

| Method & path | Dùng để |
|---|---|
| `GET /health`, `GET /ready` | Kiểm tra service còn sống / đã sẵn sàng |
| `GET /api/v1/workflows` | Liệt kê workflow đang nạp |
| `GET /api/v1/workflows/{name}` | Xem metadata (inputs, số step, dataset publish) |
| `POST /api/v1/workflows/reload` | Nạp lại YAML từ đĩa |
| `POST /api/v1/workflows/{name}/runs?wait=N` | **Chạy workflow.** Body `{ "inputs": {...} }`. Trả về `202` với `run_id`. Header `Idempotency-Key` chặn chạy trùng. `wait=N` chờ tối đa N giây; quá thời gian thì run vẫn tiếp tục chạy nền, không bị chạy lại. |
| `GET /api/v1/runs`, `GET /api/v1/runs/{id}` | Xem danh sách run và trạng thái từng run |
| `GET /api/v1/runs/{id}/result` | Kết quả cuối của run (dữ liệu đã publish) |
| `GET /api/v1/runs/{id}/logs` | Log chi tiết của run |
| `POST /api/v1/runs/{id}/cancel` | Hủy run |
| `POST /api/v1/runs/{id}/replay` | Chạy lại: `new_run` tạo run mới, `resume_from_failed` chạy tiếp từ step lỗi |
| `GET /api/v1/runs/{id}/approvals` | Xem các bước duyệt đang chờ và quyết định đã ghi |
| `POST /api/v1/runs/{id}/approvals/{step_id}` | Duyệt hoặc từ chối một bước, run sẽ chạy tiếp. Chỉ assignee hoặc admin được làm. |
| `GET /api/v1/datasets`, `GET /api/v1/datasets/{ds}`, `GET /api/v1/datasets/{ds}/schema` | Đọc read-model đã publish (phân trang bằng cursor, có lọc và sắp xếp) |
| `GET/POST/DELETE /api/v1/webhooks/subscriptions`, `GET /api/v1/webhooks/dead-letters` | Đăng ký webhook, xem các sự kiện gửi thất bại |
| `GET /metrics` | Số liệu Prometheus |

**Trạng thái run:** `pending` → `running` → `success` / `failed` / `cancelled` / `waiting_approval`.

**Webhook:** khi run kết thúc, engine gửi sự kiện `run.succeeded`, `run.failed`, `run.cancelled` hoặc `run.waiting_approval`. Nếu workflow khai báo `publish.event` (ví dụ `spare_parts.replenishment.checked`), sự kiện đó cũng được gửi. Mỗi request có header `X-Signature` (HMAC-SHA256 của body, ký bằng `OPSFLOW_WEBHOOK_SECRET`), `X-Event-Id` và `X-Event-Type`. Gửi lỗi thì thử lại với backoff tăng dần, hết lượt thì vào dead-letter. Phía `procurement-api` phải kiểm tra chữ ký, và dùng `X-Event-Id` để bỏ qua sự kiện nhận trùng.

## 4. API Nexacro (EMS cũ) và connector

### Giao thức trên đường truyền

- Mỗi service EMS có một tên logic, ví dụ `spare_parts.stock_status.search`; đường dẫn thật nằm trong file ánh xạ endpoint (`EMS_ENDPOINTS_FILE`, chỉ ở máy dùng EMS thật), mặc định `/ems/spare_parts/stock_status/search.do` của ems-simulation.
- Luôn gửi `POST` với `Content-Type: text/xml; charset=UTF-8`, kèm cookie phiên đăng nhập.
- Request và response có cùng định dạng XML:

```xml
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId" type="string">600001</Parameter>
    <Parameter id="_ems_organizationId" type="string">20001</Parameter>
    <Parameter id="_ems_language" type="string">EN</Parameter>
  </Parameters>
  <Dataset id="ds_search">
    <ColumnInfo><Column id="organizationId" type="STRING" size="256"/></ColumnInfo>
    <Rows><Row><Col id="organizationId">20001</Col></Row></Rows>
  </Dataset>
</Root>
```

- **Parameters** là tham số đơn: thông tin phiên (`_ems_*`); trong response là `ErrorCode` và `ErrorMsg`.
- **Dataset** là bảng dữ liệu. Request gửi điều kiện tìm kiếm (`ds_search`, `ds_ItemInfo`, ...); response trả bảng kết quả (`ds_result`, `ds_List`, ...).

### Connector `nexacro` (`src/opsflow/connectors/nexacro/`) xử lý những gì

| Việc | Cách làm |
|---|---|
| Chuyển đổi dữ liệu | `codec_xml.py` chuyển `params` + `in_datasets` (JSON) thành XML, rồi chuyển XML trả về thành `{ dataset_id: [rows] }`. Nếu một cột nhận giá trị là list, dòng đó được tách thành nhiều dòng; ví dụ `item: [Q1, Q2]` thành 2 `<Row>`. |
| Chỉ cho phép service đã khai báo | Service không có trong `allowed_services` bị từ chối với mã `FORBIDDEN_OPERATION`. Đây là chốt chặn để chỉ đọc dữ liệu EMS. |
| Giới hạn tải | `limits.max_concurrent` (semaphore) và `limits.min_interval` (khoảng cách tối thiểu giữa hai lần gọi) |
| Phiên đăng nhập | Có hai cách. (1) Cookie lấy từ trình duyệt đã đăng nhập, đặt trong `headers.Cookie: ${secrets.EMS_SESSION_COOKIE}`; workflow hiện tại dùng cách này. (2) Cấu hình `auth` (login_url, username, password, session_ttl): connector tự đăng nhập, phiên hết hạn thì tự đăng nhập lại một lần. |
| Phát hiện lỗi nằm trong body | HTTP 200 vẫn có thể là lỗi. `ErrorCode` khác `0`/`1` là lỗi nghiệp vụ; nếu là mã hoặc thông báo về phiên/đăng nhập thì xếp vào lỗi `auth`. Nếu EMS trả về trang HTML thay cho XML, đó là lỗi `NOT_LOGGED_IN` (phiên hết hạn, cần cập nhật cookie). |
| Kết quả chuẩn hóa | Luôn trả `Result(ok, data, error)`. `error.kind` là một trong `timeout`, `network`, `auth`, `business`, `validation`. `retryable` quyết định step có được thử lại không. |
| SSL | `verify_ssl: false` trong cấu hình connector, hoặc biến `OPSFLOW_INSECURE_SKIP_VERIFY=1` khi EMS dùng chứng chỉ nội bộ |

Danh mục service EMS đã khảo sát nằm ở [`docs/api-catalog/`](api-catalog/README.md).

## 5. Workflow (YAML trong `services/backend/ops-workflow/workflows/`)

### Cấu trúc một file

```yaml
name: spare-parts-replenishment-check
connectors:            # khai báo kết nối: type nexacro | http, base_url, allowed_services, limits
trigger:               # manual | cron
inputs:                # tham số đầu vào có kiểu và giá trị mặc định
defaults:              # timeout, retry (max_attempts, backoff, on: [timeout, network])
steps:                 # các step tạo thành DAG; needs: [...] khai báo phụ thuộc
publish:               # ghi kết quả cuối vào dataset (mode upsert, key) và bắn event
```

### Các loại step

| Loại | Dùng để |
|---|---|
| `call` | Gọi connector: `connector`, `operation` (URL service), `params`, `in_datasets`, `out_datasets`. Dùng `outputs` để lấy riêng một dataset, ví dụ `rows: "$.ds_result"`. |
| `transform` | Đổi tên hoặc lọc dữ liệu bằng JMESPath, ví dụ `[].{item_code: itemName, ...}`. Dùng để đổi tên cột EMS sang tên của mình. |
| `foreach` | Gọi một step con cho từng phần tử, có `concurrency`, `on_item_error: continue`. Gom kết quả bằng `collect_rows` (gộp mọi dòng) hoặc `merge_first_rows` (mỗi phần tử một dòng). |
| `join` | Ghép hai danh sách theo khóa (`on`, `how: left`) |
| `approval` | Dừng chờ người duyệt; run chuyển sang `waiting_approval` cho đến khi có quyết định qua API hoặc hết thời gian chờ |
| `db_upsert` | Ghi hoặc gộp dòng vào một dataset read-model theo khóa |
| `notify` | Hiện mới chỉ ghi log |

**Biểu thức:** `${inputs.x}`, `${steps.<id>.outputs...}`, `${item...}` (trong foreach), `${secrets.X}`, `${ENV:-default}`. Biểu thức chạy trong sandbox (simpleeval). Secret không được ghi thẳng trong YAML và tự động bị che trong log.

**Thực thi:** các step không phụ thuộc nhau chạy song song (asyncio). Trạng thái được lưu trước mỗi step, nên khi engine bị tắt giữa chừng có thể chạy tiếp từ chỗ dừng, hoặc replay.

### Ví dụ: `spare-parts-replenishment-check.yml`

```
check_session (target-stock stock_management.target_stock.get_priv_flag)
 ├─► fetch_stock_status (stock-status) ─► stock_status ─┬─► inventory_id_list ─► fetch_po_interlocks (item-PO-status) ─► po_interlocks
 │                                                ├─► fetch_item_details (foreach item-detail) ─► item_details
 │                                                └─► fetch_item_master (foreach item-popup) ─► item_master
 └─► fetch_target_stock (target-stock, dùng privFlag) ─► target_stock
requested_items (danh sách mã Q đầu vào)
     └─► join lần lượt theo item_code ─► combine_all_data ─► publish dataset spare_parts_replenishment (upsert theo item_code)
```

Mỗi mã Q đầu vào luôn có một dòng kết quả (left join), kể cả khi EMS không biết mã đó.

## 6. Chiều gọi giữa hai service

| Nhu cầu | Ai gọi ai |
|---|---|
| Cần dữ liệu hoặc thao tác với EMS | `procurement-api` → `ops-workflow` (trigger run hoặc đọc dataset) |
| Báo run đã xong | `ops-workflow` → `procurement-api` (webhook, chỉ là thông báo; sau đó `procurement-api` tự gọi `GET /runs/{id}/result`) |
| Workflow cần dữ liệu procurement | Ưu tiên truyền qua `inputs` lúc trigger; chỉ khi bắt buộc mới dùng step `call` với connector `http` gọi `procurement-api` |

Nhờ đi theo một chiều, `ops-workflow` không cần biết `procurement-api` tồn tại, ngoài URL webhook.

## 7. Tra trạng thái PO khi EMS không có ID chung

### Vấn đề

- Có nhiều loại PO, mỗi loại tra ở một API khác nhau, ví dụ: PRV mua thường (`spare_parts.buy_review.list`, `spare_parts.po_request.retrieve`), PO khẩn (`spare_parts.emergency_po.list`), luân chuyển kho (`spare_parts.transfer_request.list`), báo giá (`spare_parts.estimate_request.list`).
- Phía procurement chưa có mã EMS của PO, nên không tra trực tiếp được. Phải tìm theo điều kiện (khoảng ngày, item, phòng ban, ...); kết quả trả về nhiều dòng, rồi ghép ngược lại từng PO.

### Thiết kế

**`procurement-api` tự đặt mã tham chiếu `ref`** cho từng PO cần tra, và gửi kèm các điều kiện dùng để ghép:

```yaml
inputs:
  lookups:
    type: list
    # [{ ref: "PR-001#3", po_type: "emergency", item_code: "QCAB07457",
    #    request_date: "20261120", qty: 4, dept: "MAINT-A", ems_no: "" }, ...]
```

Workflow (dự kiến tên `po-status-check`) chạy 4 bước:

```
lookups ─┬─► lọc type=emergency ─► tính khoảng tìm ─► gọi spare_parts.emergency_po.list (1 lần)        ─► chuẩn hóa ─┐
         ├─► lọc type=prv       ─► tính khoảng tìm ─► gọi spare_parts.buy_review.list (1 lần) ─► chuẩn hóa ─┼─► gộp ứng viên ─► GHÉP ngược theo ref
         └─► lọc type=transfer  ─► ...              ─► gọi spare_parts.transfer_request.list         ─► chuẩn hóa ─┘
```

1. **Lọc theo loại PO:** `transform` với `[?po_type=='emergency']`. Mỗi loại là một nhánh riêng, vì `in_datasets` của từng API khác nhau. Step `call` của mỗi nhánh có điều kiện `if` để bỏ qua khi nhánh rỗng (cú pháp `if` cần kiểm tra trong `core/expression.py`).
2. **Gọi theo lô, không gọi từng PO:** gom điều kiện thành một lần gọi, gồm khoảng ngày `min(request_date) - N` đến `max(request_date) + N`, tổ chức, và danh sách item. Connector tự tách giá trị list thành nhiều `<Row>`. Nếu API chỉ nhận một item mỗi lần, dùng `foreach` trên các item **không trùng nhau**.
3. **Chuẩn hóa:** mỗi nhánh dùng `transform` để đổi tên cột EMS về chung một dạng `{po_type, item_code, request_date, qty, status, ems_no, dept, ...}`. Trong đó `ems_no` là `poRequestNo`, `prvNo` hoặc `requestNo`, tùy API.
4. **Ghép ngược:** mỗi `ref` được gán với tối đa một dòng EMS.

### Ghép ngược: engine hiện tại làm được đến đâu

Step `join` hiện có (`steps/join.py`) có ba hạn chế:
- Chỉ ghép theo **một khóa, phải bằng nhau tuyệt đối**.
- Một PO trùng với nhiều dòng EMS thì **sinh ra nhiều dòng**, không chọn được dòng nào đúng.
- Không ngăn được việc **một dòng EMS được gán cho hai PO**.

| Trường hợp | Cách làm |
|---|---|
| Điều kiện khớp tuyệt đối | Dùng được ngay: `transform` + `compute` tạo khóa ghép, ví dụ `match_key = item_code + '\|' + request_date + '\|' + str(qty)`, ở cả hai phía, rồi `join how: left`. |
| Cần dung sai (ngày lệch ± vài ngày, chọn ứng viên tốt nhất, mỗi dòng EMS chỉ dùng một lần) | Thêm một **step chung `match`** vào engine (đặt trong `steps/`, vì không phụ thuộc nghiệp vụ procurement). |

Bản phác thảo cấu hình step `match` (chưa viết code):

```yaml
- id: match_back
  type: match
  with:
    left: "${inputs.lookups}"                 # có ref
    right: "${steps.all_candidates.outputs}"
    by_key: ems_no                            # nếu left đã có ems_no thì ghép thẳng theo khóa này
    exact: [po_type, item_code]
    near:
      request_date: { days: 3 }
      qty: { tolerance: 0 }
    one_to_one: true                          # mỗi dòng EMS chỉ gán cho 1 ref
  # output mỗi ref: match_status = matched | ambiguous | not_found
  #                 + ems_no, status khi matched; + candidates khi ambiguous
```

### Chỉ phải đoán một lần

Khi một PO đã ghép thành công (tự động, hoặc người dùng chọn trong số các ứng viên `ambiguous`), **`procurement-api` lưu `ems_no` lại** (trường `emsPrvNo` / `systemRequestId` đã có trong `RequisitionItem`). Từ lần kiểm tra sau, nó gửi kèm `ems_no` và workflow ghép bằng khóa đó, không còn phải đoán. Việc ghép theo điều kiện chỉ cần cho lần đầu.

### Cần thu thập trước khi làm

- Danh sách loại PO, mỗi loại dùng API nào, và **request dataset của từng API nhận điều kiện gì**. Catalog hiện mới ghi các cột của response.
- Những trường nào vừa có ở phía procurement vừa có trong response EMS, để dùng làm khóa ghép.
- Các API có phân trang hoặc giới hạn số dòng không. Khoảng ngày rộng có thể bị cắt mất kết quả.

## 8. Kế hoạch xây dựng `procurement-api`

### Hiện trạng

`procurement-web` lưu toàn bộ dữ liệu trong localStorage (`usePersistentState`), và các quy tắc nghiệp vụ nằm trong `context/` (nhất là `ProcurementContext.tsx`, khoảng 1.150 dòng):

| Nhóm | Dữ liệu (localStorage key) |
|---|---|
| Phiếu yêu cầu | `RequisitionItem`: trạng thái, review stage, SLA, `reviewHistory`, `changeLog`, `feedbacks`, quyết định của leader và cost, giao hàng, `emsPrvNo` |
| Master data | processes, lines, teams, personnel, LEC reviewers, policy settings, demand reasons, EM No (`ops_procurement_*`) |
| Replenishment | rules, substitute groups, lead times, custom names, purchase prep cart, snooze |

### Các giai đoạn

| # | Giai đoạn | Nội dung | Kết quả nghiệm thu |
|---|---|---|---|
| 0 | Chuẩn bị | Chốt các quyết định mở (bên dưới). Thu thập request dataset của các API PO từ trace EMS thật. | Có danh sách quyết định; catalog API PO bổ sung phần request. |
| 1 ✅ | Khung service | `services/backend/procurement-api`: FastAPI, SQLAlchemy 2 (async), Alembic, settings qua env, `/health`, `/ready`, Dockerfile, thêm vào `docker-compose.yml` và các script `start.*`/`setup.*`, pytest + ruff + mypy, xuất OpenAPI. | `docker compose up` chạy cả 5 service; test xanh. |
| 2 | Master data & replenishment | Bảng và CRUD cho processes, lines, teams, personnel, LEC reviewers, policy, demand reasons, EM No, rules, substitute groups, lead times, custom names, cart, snooze. | Endpoint có test; dữ liệu mẫu nạp được. |
| 3 | Phiếu yêu cầu | Bảng `requisitions`, cùng các bảng con `review_events`, `field_changes`, `feedbacks`. CRUD và danh sách có lọc / phân trang. **Chuyển trạng thái phiếu lên server**: các action submit, review, leader decision, cost decision, withdraw đều đi qua endpoint riêng, server kiểm tra trạng thái hợp lệ và tính SLA. | Tất cả action của workbench có endpoint; trạng thái sai trả `409`. |
| 4 | Chuyển `procurement-web` sang API | API client (TypeScript, sinh từ OpenAPI), thay `usePersistentState` trong từng context bằng gọi API, từng nhóm một (master data → replenishment → phiếu). Công cụ nhập: xuất localStorage ra JSON và `POST /admin/import`. | Web không còn dữ liệu nghiệp vụ trong localStorage (chỉ còn theme và ngôn ngữ). |
| 5 | Tích hợp `ops-workflow` | Client gọi engine (trigger có `Idempotency-Key`, result, datasets). Bảng `workflow_runs` (`run_id`, workflow, đối tượng liên quan, trạng thái). Endpoint nhận webhook (kiểm tra `X-Signature`, bỏ trùng theo `X-Event-Id`). Nối "kiểm tra bổ sung" với `spare-parts-replenishment-check`. | Bấm kiểm tra trên web → run chạy → kết quả về phiếu qua webhook. |
| 6 | Tra trạng thái PO (mục 7) | Step `match` trong engine (có test). Workflow `po-status-check`. Bảng `po_links` (`ref`, `po_type`, `ems_no`, `match_status`, lần kiểm tra cuối). Màn hình chọn ứng viên cho trường hợp `ambiguous`. | PO được ghép tự động; PO mơ hồ được người dùng chọn một lần; lần sau ghép theo `ems_no`. |
| 7 | Dọn dẹp & vận hành | Bỏ proxy `/ems/` trong `nginx.conf` và `fetchPoProgress` gọi thẳng EMS. Cron đồng bộ trạng thái PO đang mở. Backup DB, log, metrics. Cập nhật `PROJECT_CONTEXT.md`. | Web chỉ gọi `procurement-api`; không còn đường nào gọi thẳng EMS. |

Các giai đoạn 2–4 có thể làm cuốn chiếu theo từng nhóm dữ liệu: làm API cho một nhóm rồi chuyển web của nhóm đó ngay. Giai đoạn 6 phụ thuộc vào phần thu thập ở giai đoạn 0.

### Phác thảo endpoint

```
GET/POST/PATCH/DELETE  /api/v1/master/{processes|lines|teams|personnel|lec-reviewers|demand-reasons|em-nos}
GET/PUT                /api/v1/master/policy
POST                   /api/v1/master/org/import?dry_run     (mục 11)
PUT                    /api/v1/master/{teams|parts|units}/{key}/budget   (mục 11)
GET/POST/PATCH/DELETE  /api/v1/replenishment/{rules|substitute-groups}
GET/PUT                /api/v1/replenishment/{lead-times|custom-names|snooze}
GET/PUT                /api/v1/replenishment/cart            (theo team)
GET/POST               /api/v1/requisitions                  (lọc theo status, stage, team, khoảng ngày)
GET/PATCH              /api/v1/requisitions/{id}
POST                   /api/v1/requisitions/{id}/{submit|withdraw|review|leader-decision|cost-decision|confirm}
POST                   /api/v1/requisitions/{id}/ems-check   → trigger workflow, trả run_id
GET                    /api/v1/po-links?status=ambiguous
POST                   /api/v1/po-links/{ref}/resolve        (người dùng chọn ứng viên)
POST                   /webhooks/opsflow                     (nhận sự kiện run.* từ engine)
POST                   /api/v1/admin/import                  (nhập dữ liệu localStorage cũ)
```

### Quyết định cần chốt ở giai đoạn 0

| Câu hỏi | Gợi ý |
|---|---|
| DB | SQLite khi phát triển (giống `ops-workflow`); PostgreSQL nếu chạy nhiều người dùng thật. Viết bằng SQLAlchemy và Alembic để đổi được. |
| Xác thực người dùng | Hiện web chưa có đăng nhập (chọn người trong danh sách personnel). Bước đầu: API key cho web + header người thao tác; sau đó nối SSO / EDMS (engine đã có `/auth/edms`). |
| Quy tắc nghiệp vụ nằm ở đâu | Trạng thái, SLA, quyền duyệt phải kiểm tra ở server. Web chỉ hiển thị và gửi action. |
| Dữ liệu mẫu (`sampleData.ts`) | Chỉ dùng cho test. DB không có seed: mọi database bắt đầu trống, master data nhập ở Settings. |
| Cách nhận kết quả workflow | Webhook là chính; `?wait=N` cho thao tác ngắn người dùng đang chờ. |

## 9. Đăng nhập người dùng (đã làm, 2026-12-05)

`procurement-web` không còn chọn người dùng bằng tay: khi mở trang, web **tự kiểm tra phiên** và **tự đăng nhập bằng SSO**.

```
web mở ─► GET /auth/config ─► có token? ─► GET /auth/session ─► hợp lệ ─► vào app
                                   │ không / hết hạn
                                   ▼
                     POST /auth/login (SSO, không cần nhập gì)
                       ├─ thành công ─► lưu token ─► vào app
                       ├─ SSO_AGENT_UNAVAILABLE / SSO_NOT_LOGGED_IN
                       │     ─► màn hình "Cần đăng nhập SSO trước", tự thử lại mỗi 10 giây
                       │        và ngay khi quay lại cửa sổ
                       └─ lỗi khác (cấu hình ssoId, EMS) ─► màn hình lỗi + nút thử lại
Khi đang dùng: kiểm tra phiên mỗi 5 phút và khi quay lại cửa sổ; phiên hết hạn ─► SSO lại (im lặng).
Đăng xuất: không tự đăng nhập lại cho đến khi người dùng bấm "Đăng nhập bằng SSO".
```

EMS nằm sau một cổng SSO (WebSEAL). Mở EMS khi chưa có phiên sẽ nhận trang đăng nhập SSO (form `/sso-login.form`). JavaScript của trang này lấy token từ SSO agent, rồi chuyển tới trang trao đổi token (`sso.exchange_path` của file ánh xạ) với `url=<trang EMS>&token=...`. `procurement-api` làm đúng như vậy:

1. Mở trang bắt đầu, mặc định là `EMS_BASE_URL/ems/start`. Lúc này chưa có phiên, nên nhận về trang đăng nhập SSO.
2. Lấy token từ SSO agent trên máy (`EDMS_WS_AGENT_URL`). Agent không chạy → `SSO_AGENT_UNAVAILABLE`; agent trả `LOGOUT` hoặc rỗng (chưa đăng nhập SSO) → `SSO_NOT_LOGGED_IN`. Trình duyệt IE dùng cổng JSONP `localhost:28082`; ta không dùng cổng này.
3. Đổi token tại `EDMS_SSO_HOST/sso/exchange?url=<trang bắt đầu>`, nhận cookie phiên WebSEAL.
4. Đọc `ssoId` theo `PROCUREMENT_API_SSO_SSOID_SOURCE`. Mặc định là
   `page:/ems/start|addVariable\(\s*"gv_SsoId"\s*,\s*"([0-9A-Fa-f]{16,})"`: trang bắt đầu của EMS truyền
   `application.addVariable("gv_SsoId", "<32 hex>")` cho ứng dụng Nexacro.
   URL bắt đầu bằng `/` được hiểu là tương đối với `EMS_BASE_URL`. Nếu trang trả về lại là trang đăng nhập SSO, bước này báo "the SSO session was not accepted".
5. Gọi EMS `common.login.login` với `ssoId` → hồ sơ (`ds_UserInfo`) → tạo phiên (token ngẫu nhiên, DB chỉ lưu SHA-256, hạn `PROCUREMENT_API_SESSION_HOURS`).
   Request giống hệt request ứng dụng EMS gửi (bản ghi ngày 2026-12-05):
   - các tham số không có `type`;
   - `ssoId`, `getDefUser=Y`, `getBrowser=Chrome`;
   - các tham số còn lại rỗng: `userId`, `employeeNumber`, `organizationId`, `responsibilityId`, `defaultLang*`, `defaultTheme`, `defaultFont`, `_ems_*`;
   - header `Origin`/`Referer` trỏ về `/ems/start`, `X-Requested-With: XMLHttpRequest`.

   Nếu thiếu `getDefUser=Y`, EMS báo lỗi khi ghi log kết nối (một cột bắt buộc bị trống).

**`ssoId` là chuỗi mã hoá** (32 ký tự hex, chiều dài đúng một khối AES), **không phải tên đăng nhập**. `ds_UserInfo.ssoId` trả về mới là tên đăng nhập dạng chữ thường. Chuỗi này được gửi nguyên văn. Việc này chưa kiểm chứng; nếu đúng, có thể lưu lại cho từng người dùng.

**Đã chạy được trên máy có SSO:** SSO agent → trang trao đổi token → mã đăng nhập từ trang bắt đầu của EMS → `common.login.login` → phiên. Khi có lỗi, dùng `POST /api/v1/auth/sso/diagnose` (hoặc mục "Chẩn đoán SSO" trên web): kết quả liệt kê từng bước với **tên** cookie, URL, mã HTTP, không có giá trị bí mật.

**Lối khác chưa dùng:** đăng nhập bằng form của cổng SSO với tên và mật khẩu. Cách này phải giữ mật khẩu của người dùng nên không dùng.

**Máy không có SSO** (máy test, Docker): trỏ các địa chỉ EMS/SSO vào ems-simulation (`.env` mặc định, `EMS_SIM_ENABLED=true`), đăng nhập qua **SSO mô phỏng** của ems-simulation, đi đủ các bước như SSO thật (docs/sso-simulation-and-api-data-plan.md). Người đang đăng nhập SSO chọn tại `http://127.0.0.1:9000/admin/sso/ui`. Chế độ `dev` (gõ ssoId) đã bỏ. Khi `PROCUREMENT_API_ENV=production`, các địa chỉ EMS/SSO trỏ vào simulator bị từ chối.

**Giới hạn:** SSO agent nghe trên `127.0.0.1` của máy người dùng, nên ở chế độ `sso` thì `procurement-api` phải chạy trên chính máy đó (như `start.ps1` hiện nay). Nếu sau này chạy trên máy chủ chung, bước lấy token phải chuyển sang trình duyệt.

**Chưa làm:** cookie SSO / phiên EMS không được giữ lại, nên workflow vẫn dùng `EMS_SESSION_COOKIE`. Việc chuyển phiên của người dùng sang workflow thuộc giai đoạn 5.

## 10. Quyền người dùng (2026-12-05)

- **Nơi lưu quyền:** `procurement-api`, bảng `app_users`. Web chỉ hiển thị.
- **Các vai trò:** `ADMIN`, `REQUESTOR` (Engineer), `APPROVER` (LEC), `AUDITOR` (Lead, chỉ xem), `VIEWER` (chỉ xem, mặc định), trùng tên với `UserRole` của web. BUYER đã bỏ. Xem `plans/permissions-plan.md`.
- **Quản trị cao nhất:** khai báo bằng `PROCUREMENT_API_SUPER_ADMINS`, đặt trong `.env`, không ghi vào repo.
  - Luôn là `ADMIN`.
  - Không đổi quyền được qua API.
  - Là người duy nhất được cấp hoặc gỡ `ADMIN`.
- **Các `ADMIN` khác:** cấp được các vai trò còn lại. Người chưa được cấp quyền có vai trò `PROCUREMENT_API_DEFAULT_ROLE` (mặc định `REQUESTOR`).
- **Phiên đăng nhập** (`/auth/login`, `/auth/session`) trả về `role` và `is_super_admin`. Vai trò được đọc lại ở mỗi lần kiểm tra phiên, nên đổi quyền thì có hiệu lực mà không cần đăng nhập lại.
- **Web:**
  - Header hiện người đăng nhập thật và vai trò cố định. Chỉ `ADMIN` có ô "Xem như" để xem giao diện theo vai trò khác, và URL `?role=` không nâng quyền được.
  - Quyền được cấp ở Settings › System › Người dùng & quyền.
- **API:** `GET /api/v1/users`, `PUT|DELETE /api/v1/users/{sso_id}/role`.
## 11. Organisation and EM No (built, 2026-12-14)

Plan and decisions: `plans/org-structure-plan.md`. Code: `org_import.py` (reads the paste),
`org_import_apply.py` (compares and writes), `em_no_code.py`, `em_no_rules.py`,
`api/routes/master_data.py`. Migrations `0030_org_from_ems`, `0031_em_no_structure`.

### Organisation: Department › Team › Part › Unit › Process

- **Department, Team, Part, Unit** are entries of the EMS department list (`code` = EMS department
  code), read through `OpsflowDirectory.search_departments` (workflow `department-directory-search`),
  never EMS directly. EMS gives no Part → Team or Team → Department link: those come from the paste.
  The EMS parent of an entry is its budget department, unless that is itself.
- **Process** is typed and belongs to a **Unit** (`unit.processes`, JSON list). `part.processes` and
  `team.processes` are **derived**: the union of their units', recomputed on every org save; read only.
- **Budget Team** on team, part and unit: `budget_code`, `budget_name` (editable) and
  `ems_budget_code` (last value read from EMS; when it differs, the UI warns). Team and part start
  with their EMS budget department, a unit with the pasted value.
  `PUT /api/v1/master/{teams|parts|units}/{key}/budget` with `{budget_code, budget_name}`, permission
  `master.budget.edit` = ADMIN.
- **People:** `personnel.processes` (list, may be empty) beside `personnel.process`, the current
  process, which is "" or one of the list. An Engineer's processes must be processes of their part
  (`PROCESSES_NOT_IN_PART`); a current process outside the list → `PROCESS_NOT_IN_LIST` (both 422).
  Personnel role `TECHNICIAN`: sees the whole part, read only (no write permission).

### Organisation import

`POST /api/v1/master/org/import?dry_run=true|false` (default `true`). Permission `master.org.import`
= LEC; super admins have every permission; ADMIN and the other roles get 403.

```
{"rows": [{"department", "team", "part", "unit", "process", "budget_team"}]}   (≤ 5000 rows)
```

One row per Unit–Process pair; a row with only Department and Team is a support team. Names must
match EMS **exactly** (only spaces around a cell are dropped); each distinct name is looked up once.

Response (`OrgImportOut`, same shape for dry run and apply): `dry_run`, `applied`, `departments`
(tree: teams › parts › units, each with `budget_*` and `ems_budget_*`, units with `processes`),
`teams_without_department`, `rows` (`{row, errors, warnings}`, row is 1-based), `changes` per kind
(`added` / `changed` / `removed` keys of departments, teams, parts, units, processes), `counts`,
`in_use`.

| Row errors (block the apply) | Row warnings |
|---|---|
| `TEAM_REQUIRED`, `UNIT_WITHOUT_PART`, `PROCESS_WITHOUT_UNIT`, `PROCESS_TOO_LONG` (> 20), `NOT_IN_EMS`, `AMBIGUOUS` (name is several EMS entries), `CONFLICTING_PARENT`, `CONFLICTING_BUDGET` | `DEPARTMENT_SKIPPED` (not in EMS: team kept without department), `BUDGET_NOT_IN_EMS`, `BUDGET_DIFFERS` (≠ EMS budget department), `EMS_PARENT_DIFFERS` |

`dry_run=false` replaces every Department, Team, Part, Unit and the unit processes in **one
transaction**. It keeps a team's id, name, lines, leader and location, a Budget Team already set
by ADMIN on a team or part, `active` and notes; new process codes are created (name = code).
- Any row error → **422 `ORG_IMPORT_INVALID`** (`rows`), nothing saved.
- An entry that would disappear while used (people, requisitions, **EM Nos**, item stock, common
  items), or an Engineer whose processes would leave their part → **409 `ORG_IMPORT_IN_USE`**
  (`in_use: [{kind, key, name, used_by}]`), nothing saved.

### EM No

`em_no` is 14 characters, e.g. `HWBMTL21EC0101`. The server decodes it on every save; what a client
sends for the derived fields is ignored.

| Chars | Field | Example |
|---|---|---|
| 1–2 | `factory` (letters) | `HW` |
| 3 | `zone` (letter or digit) | `B` |
| 4–6 | `group_line` (letters) | `MTL` |
| 7 | `floor` (digit) | `2` |
| 8 | `line` = `#` + floor + hex value on 2 digits | `1` → `#201`, `A` → `#210` |
| 9–14 | not decoded | `EC0101` |

- Errors (rows of `MASTER_DATA_INVALID`): `EM_NO_FORMAT` (pattern), `EM_NO_LINE_CODE` (char 8 not
  `1`–`F`), `PROCESS_NOT_ON_LINE` (the decoded line does not run the process), `OUT_OF_SCOPE`.
- `team` (Team id) is **required**. Budget Team (`budget_code`, `budget_name`): empty → the team's;
  left out → the stored one while the team stays, else the team's; any other value needs
  `master.budget.edit`.
- Scope of `master.emno.edit`: Engineer = EM Nos of their team, LEC = of their department's teams
  (the new team and the stored one).
- A Team used by EM Nos cannot be deleted, nor removed by the organisation import.
- Migration 0031 drops `factory_id`, `line_hex`, `status`, `criticality`, `notes`, `extra`,
  `updated_by`, derives the fields again from the code, and renames line ids `Line #201` → `#201`
  (`line.id`, `team.lines`, `em_no.line`).
