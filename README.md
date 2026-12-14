# ops-platform — Enterprise Operations Management Platform Monorepo

> **Operations Management Platform (`ops-platform`)**: A comprehensive enterprise platform orchestrating operations automation, legacy enterprise integration (Nexacro EMS), operational workflows, and interactive administrative web portals.

---

## 🏛️ Platform Architecture & Services

The platform is organized as a unified monorepo cleanly separated into **Backend Services** and **Frontend Applications**:

```mermaid
graph TD
    subgraph OperationsPlatform["ops-platform (Monorepo)"]
        subgraph Services["Services Directory"]
            subgraph Backend["services/backend"]
                C1["<b>ops-workflow</b><br/>• Core Workflow Engine (DAG execution)<br/>• Legacy Nexacro EMS & REST/SQL connectors<br/>• Read models & ETL datasets<br/>• REST API v1 & Signed Webhooks"]
                C2["<b>ems-simulation</b><br/>• Nexacro XML/SSV Simulation Mock Server<br/>• Equipment & Inventory Datasets"]
            end
            subgraph Frontend["services/frontend"]
                U1["<b>ops-portal</b><br/>• Operations Web Portal & Debug Console<br/>• Workflow trigger dispatch & Telemetry"]
                U2["<b>procurement-web</b><br/>• Procurement Web UI & Item Registration<br/>• Work Order & Inventory Management"]
            end
        end
    end

    subgraph External["External Systems"]
        EMS["Legacy EMS (Nexacro XML/SSV)"]
        HTTP_APIS["Third-party Services & APIs"]
        DB_SYSTEMS["Enterprise Databases"]
    end

    U1 -->|"REST API / Python SDK"| C1
    U2 -.->|"REST API (planned: procurement backend)"| C1
    C1 -->|"EMS Protocol"| C2
    C1 -->|"Legacy Production EMS"| EMS
    C1 -->|"HTTP Connector"| HTTP_APIS
    C1 -->|"SQL Connector"| DB_SYSTEMS
```

---

## 📂 Repository Layout

```
ops-platform/
├── README.md                                  # Platform overview & documentation
├── docker-compose.yml                         # Local orchestration for platform services
├── .env.example                               # Global environment configuration template
├── start.sh                                   # Multi-service local dev startup script
├── .github/
│   └── workflows/ci.yml                       # Continuous Integration workflow
└── services/
    ├── backend/
    │   ├── ops-workflow/                      # Component 1: Core Workflow Engine & Connectors
    │   ├── procurement-api/                   # Procurement backend (requisitions, master data, replenishment)
    │   └── ems-simulation/                    # Component 2: Nexacro EMS Simulation Mock Server
    └── frontend/
        ├── ops-portal/                        # Component 3: Operations Portal & DAG Visualizer
        └── procurement-web/                   # Component 4: Procurement Management Web Interface
```

---

## 🚀 Component Summary

| Directory | Component | Technology | Role |
|---|---|---|---|
| [`services/backend/ops-workflow/`](services/backend/ops-workflow/) | **Core Engine** | Python ≥ 3.11, FastAPI, SQLAlchemy, APScheduler | Core automation backbone, EMS connector, data pipeline & API |
| [`services/backend/procurement-api/`](services/backend/procurement-api/) | **Procurement API** | Python ≥ 3.11, FastAPI, SQLAlchemy, Alembic | Backend of procurement-web (skeleton; plan in [`docs/procurement-api-design.md`](docs/procurement-api-design.md)) |
| [`services/backend/ems-simulation/`](services/backend/ems-simulation/) | **EMS Simulator** | Python ≥ 3.11, FastAPI, Uvicorn | Nexacro XML/SSV protocol mock server & test dataset catalog |
| [`services/frontend/ops-portal/`](services/frontend/ops-portal/) | **Operations Portal** | React 18, Vite, Tailwind CSS, Lucide | Operator UI, DAG debug console, workflow runner & DB explorer |
| [`services/frontend/procurement-web/`](services/frontend/procurement-web/) | **Procurement Web** | React 18, Vite, Tailwind CSS | Requisition portal, LEC workbench, and budget/cost views |

---

## 🚀 Khởi động Nhanh Khi Đưa Vào Máy Mới (Quickstart for New Machines)

Dự án cung cấp bộ script tự động hóa hoàn chỉnh cho cả Windows và Linux/macOS. Chỉ cần 1 thao tác duy nhất để thiết lập và chạy toàn bộ 4 dịch vụ:

### 1. Dành cho Windows (Khuyến nghị)

#### Bước 1: Cài đặt tự động toàn bộ môi trường (Setup)
Nhấp đúp chuột vào file **`setup.bat`** (hoặc mở PowerShell chạy `.\setup.ps1`):
* Tự động kiểm tra Python 3.11/3.12 và Node.js 18+ (trên Linux/WSL tự dùng `uv` nếu thiếu module `venv`).
* Tự động khởi tạo file cấu hình `.env` từ `.env.example`.
* Tự động tạo virtualenv và cài đặt dependencies cho 3 backend (`ems-simulation`, `ops-workflow`, `procurement-api`).
* Tự động cài đặt npm packages cho 2 frontend (`ops-portal`, `procurement-web`).

```powershell
# Hoặc chạy qua PowerShell:
.\setup.ps1
```

#### Bước 2: Khởi động toàn bộ 4 dịch vụ (Run)
Nhấp đúp chuột vào file **`start.bat`** (hoặc mở PowerShell chạy `.\start.ps1`):
* Tự động kiểm tra giải phóng cổng xung đột (9000, 8000, 8100, 5174, 5173).
* Khởi chạy song song cả 4 dịch vụ trong nền.
* Tự động kiểm tra trạng thái sức khỏe (Health Check).
* Tự động mở trình duyệt Web Portal.
* Nhấn `Ctrl + C` để dừng đồng thời và sạch sẽ toàn bộ 4 dịch vụ.

```powershell
# Hoặc chạy qua PowerShell:
.\start.ps1
```

---

### 2. Dành cho Linux / macOS / WSL

```bash
# Bước 1: Thiết lập môi trường tự động
chmod +x setup.sh start.sh
./setup.sh

# Bước 2: Khởi chạy toàn bộ hệ thống
./start.sh
```

---

### 3. Khởi động bằng Docker Compose (Tùy chọn)

```bash
# Build và chạy toàn bộ qua Docker Compose:
docker compose up --build

# Hoặc dùng script tiện ích:
.\start.ps1 -Docker      # Trên Windows
./start.sh --docker      # Trên Linux/macOS
```

---

## 🌐 Danh sách Cổng & Địa chỉ Dịch vụ

| Dịch vụ | Loại | Cổng mặc định | URL Truy cập |
|---|---|---|---|
| **Opsflow Portal Console** | Frontend UI | `5174` | [http://localhost:5174](http://localhost:5174) |
| **Procurement Web UI** | Frontend UI | `5173` | [http://localhost:5173](http://localhost:5173) |
| **Opsflow Core Engine API** | Backend API | `8000` | [http://localhost:8000](http://localhost:8000) (Docs: `/api/v1/docs`) |
| **Procurement API** | Backend API | `8100` | [http://localhost:8100](http://localhost:8100) (Docs: `/api/v1/docs`) |
| **EMS Simulation Mock Server**| Backend Sim | `9000` | [http://localhost:9000](http://localhost:9000) (Health: `/health`) |

---

## 🔐 Cấu hình, Bảo mật & Dữ liệu

* **Cấu hình**: mọi biến môi trường nằm trong [`.env.example`](.env.example) (chỉ liệt kê các biến được code thực sự đọc). Chi tiết engine: [ops-workflow README › Configuration](services/backend/ops-workflow/README.md#%EF%B8%8F-configuration).
* **API key**: ở `OPSFLOW_ENV=development` dùng sẵn `test_api_key` (operator) và `admin_key` (admin). Ở môi trường khác **bắt buộc** đặt `OPSFLOW_API_KEY` / `OPSFLOW_ADMIN_KEY` hoặc `OPSFLOW_API_KEYS_HASHED`. Không đưa admin key vào `VITE_API_KEY`. `procurement-api` tương tự: dev dùng `procurement_dev_key` / `procurement_admin_key`, môi trường khác bắt buộc đặt `PROCUREMENT_API_KEY` / `PROCUREMENT_API_ADMIN_KEY`.
* **Dữ liệu thật**: trace Nexacro thô và `Data.xlsb` chứa dữ liệu cá nhân, **không được commit** (đã chặn trong `.gitignore`). Đặt chúng ngoài repo, ví dụ `../procurement-system-private/`, và trỏ `EMS_TRACE_FILE` tới trace khi chạy `scripts/extract_catalog.py`. Fixture sinh ra phải được ẩn danh trước khi commit.
* **Phê duyệt (approval)**: quyết định chỉ được ghi qua `POST /api/v1/runs/{id}/approvals/{step}` bởi consumer có scope `approvals:decide` (và nằm trong `assignees` nếu có) – không thể tự duyệt qua input khi trigger run. Giao diện duyệt có trong ops-portal › Run Inspector.

---

## 🧪 Kiểm thử & CI

| Thành phần | Lệnh |
|---|---|
| ops-workflow | `cd services/backend/ops-workflow && ruff check src tests && mypy src && pytest` |
| procurement-api | `cd services/backend/procurement-api && ruff check src tests scripts && mypy src && pytest` |
| ems-simulation | `cd services/backend/ems-simulation && ruff check src tests && mypy src && pytest` |
| ops-portal / procurement-web | `npm run lint && npm run typecheck && npm test && npm run build` |

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) chạy toàn bộ các bước trên, sau đó build `docker compose` và smoke-test một workflow thật qua simulator.

---

## 💻 Getting Started with Docker Compose

Spin up all platform services locally:

```bash
# Build and start all active platform services
docker compose up -d

# Check logs
docker compose logs -f ops-workflow

# Access Core API
curl http://localhost:8000/ready
curl -H 'X-API-Key: test_api_key' http://localhost:8000/api/v1/workflows

# Access Web Interfaces:
# - Ops Portal:         http://localhost:5174
# - Procurement Web:    http://localhost:5173
# - EMS Simulator:      http://localhost:9000
```
