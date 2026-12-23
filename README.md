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
                U2["<b>procurement-web</b><br/>• Procurement Web UI & Item Registration<br/>• Work Order & Inventory Management<br/>• Operations area (super admins): runs, DAG, approvals"]
            end
        end
    end

    subgraph External["External Systems"]
        EMS["Legacy EMS (Nexacro XML/SSV)"]
        HTTP_APIS["Third-party Services & APIs"]
        DB_SYSTEMS["Enterprise Databases"]
    end

    U2 -->|"REST API (through procurement-api)"| C1
    C1 -->|"EMS Protocol"| C2
    C1 -->|"Legacy Production EMS"| EMS
    C1 -->|"HTTP Connector"| HTTP_APIS
    C1 -->|"SQL Connector"| DB_SYSTEMS
```

---

## 📂 Repository Layout

```
spare-parts-procurement/
├── README.md                                  # Platform overview & documentation
├── docker-compose.yml                         # Local orchestration for platform services
├── .env.example                               # Global environment configuration template
├── run.ps1 / run.bat / run.sh                 # Setup and start of the 4 services
├── .github/
│   └── workflows/ci.yml                       # Continuous Integration workflow
└── services/
    ├── backend/
    │   ├── ops-workflow/                      # Component 1: Core Workflow Engine & Connectors
    │   ├── procurement-api/                   # Procurement backend (requisitions, master data, replenishment)
    │   └── ems-simulation/                    # Component 2: Nexacro EMS Simulation Mock Server
    └── frontend/
        └── procurement-web/                   # Procurement web, with the Operations area of super admins
```

---

## 🚀 Component Summary

| Directory | Component | Technology | Role |
|---|---|---|---|
| [`services/backend/ops-workflow/`](services/backend/ops-workflow/) | **Core Engine** | Python ≥ 3.11, FastAPI, SQLAlchemy, APScheduler | Core automation backbone, EMS connector, data pipeline & API |
| [`services/backend/procurement-api/`](services/backend/procurement-api/) | **Procurement API** | Python ≥ 3.11, FastAPI, SQLAlchemy, Alembic | Backend of procurement-web: requisitions, master data, organisation, EBOM, EMS PO tracking (design: [`docs/procurement-api-design.md`](docs/procurement-api-design.md)) |
| [`services/backend/ems-simulation/`](services/backend/ems-simulation/) | **EMS Simulator** | Python ≥ 3.11, FastAPI, Uvicorn | Nexacro XML/SSV protocol mock server & test dataset catalog |
| [`services/frontend/procurement-web/`](services/frontend/procurement-web/) | **Procurement Web** | React 18, Vite, Tailwind CSS | Requisition portal, LEC workbench, budget/cost views; Operations area (runs, DAG, approvals, connectors, database) for super admins |

---

## 🚀 Khởi động nhanh trên máy mới

Một script cho cả cài đặt và chạy 4 dịch vụ: `run.bat` / `run.ps1` (Windows), `run.sh` (Linux, macOS, WSL).
Lần chạy đầu tự cài môi trường: kiểm tra Python 3.11/3.12 và Node.js 18+, tạo `.env` từ `.env.example`,
tạo virtualenv cho 3 backend và cài npm packages cho `procurement-web`.

| Việc | Windows | Linux / macOS |
|---|---|---|
| Chạy 4 dịch vụ (tự cài nếu cần) | nhấp đúp `run.bat` hoặc `.\run.ps1` | `./run.sh` |
| Chỉ cài môi trường | `.\run.ps1 setup` | `./run.sh setup` |
| Dùng EMS / SSO thật | `.\run.ps1 start -EnvFile .env.real` | `./run.sh start --env-file .env.real` |
| Xem tình trạng các dịch vụ | `.\run.ps1 status` | `./run.sh status` |
| Dừng (từ cửa sổ bất kỳ) | `.\run.ps1 stop` | `./run.sh stop` |
| Thêm dữ liệu mẫu (simulator, dừng dịch vụ trước) | `.\run.ps1 sample` | `./run.sh sample` |
| Docker Compose | `.\run.ps1 docker` | `./run.sh docker` |

Khi chạy, script giải phóng các cổng 9000, 8000, 8100, 8443 (chỉ dừng tiến trình python / node; cổng do
chương trình khác giữ thì báo tên và dừng lại), kiểm tra health; bản Windows mở luôn trình duyệt. `Ctrl + C` dừng cả 4 dịch vụ.
Log ở `logs/`, log của lần chạy trước giữ lại thành `*.prev.log`.

---

## 🌐 Danh sách Cổng & Địa chỉ Dịch vụ

| Dịch vụ | Loại | Cổng mặc định | URL Truy cập |
|---|---|---|---|
| **Procurement Web UI** | Frontend UI | `8443` | `http://<IP của máy>:8443` (script tự tìm IP và in ra khi chạy) |
| **Opsflow Core Engine API** | Backend API | `8000` | [http://localhost:8000](http://localhost:8000) (Docs: `/api/v1/docs`) |
| **Procurement API** | Backend API | `8100` | [http://localhost:8100](http://localhost:8100) (Docs: `/api/v1/docs`) |
| **EMS Simulation Mock Server**| Backend Sim | `9000` | [http://localhost:9000](http://localhost:9000) (Health: `/health`) |

---

## 🔐 Cấu hình, Bảo mật & Dữ liệu

* **Cấu hình**: mọi biến môi trường nằm trong [`.env.example`](.env.example) (chỉ liệt kê các biến được code thực sự đọc). Chi tiết engine: [ops-workflow README › Configuration](services/backend/ops-workflow/README.md#%EF%B8%8F-configuration).
* **API key**: ở `OPSFLOW_ENV=development` dùng sẵn `test_api_key` (operator) và `admin_key` (admin). Ở môi trường khác **bắt buộc** đặt `OPSFLOW_API_KEY` / `OPSFLOW_ADMIN_KEY` hoặc `OPSFLOW_API_KEYS_HASHED`. Trình duyệt không giữ khóa nào của engine: mục Vận hành của procurement-web đi qua procurement-api, dùng `PROCUREMENT_API_OPSFLOW_ADMIN_KEY` đặt trên server. `procurement-api` tương tự: dev dùng `procurement_dev_key` / `procurement_admin_key`, môi trường khác bắt buộc đặt `PROCUREMENT_API_KEY` / `PROCUREMENT_API_ADMIN_KEY`.
* **Dữ liệu thật**: trace Nexacro thô và `Data.xlsb` chứa dữ liệu cá nhân, **không được commit** (đã chặn trong `.gitignore`). Đặt chúng ngoài repo, ví dụ `../procurement-system-private/`, và trỏ `EMS_TRACE_FILE` tới trace khi chạy `scripts/extract_catalog.py`. Fixture sinh ra phải được ẩn danh trước khi commit.
* **Phê duyệt (approval)**: quyết định chỉ được ghi qua `POST /api/v1/runs/{id}/approvals/{step}` bởi consumer có scope `approvals:decide` (và nằm trong `assignees` nếu có) – không thể tự duyệt qua input khi trigger run. Giao diện duyệt có trong procurement-web › Vận hành › Lần chạy (chỉ super admin).

---

## 🧪 Kiểm thử & CI

| Thành phần | Lệnh |
|---|---|
| ops-workflow | `cd services/backend/ops-workflow && ruff check src tests && mypy src && pytest` |
| procurement-api | `cd services/backend/procurement-api && ruff check src tests scripts && mypy src && pytest` |
| ems-simulation | `cd services/backend/ems-simulation && ruff check src tests && mypy src && pytest` |
| procurement-web | `npm run lint && npm run typecheck && npm test && npm run build` |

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
# - Procurement Web:    http://<IP của máy>:8443
# - EMS Simulator:      http://localhost:9000
```
