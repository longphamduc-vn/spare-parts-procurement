#!/usr/bin/env bash
# ==============================================================================
# Ops Platform - Unified Runner & Setup Script (Linux / macOS / WSL)
# Usage:
#   ./run.sh [start]          Start all 5 services locally (auto-setups if needed)
#   ./run.sh start --env-file .env.real   Read .env.real on top of .env (e.g. real EMS and SSO)
#   ./run.sh setup          Run environment & dependency setup only
#   ./run.sh docker [args]    Run with Docker Compose (default: up --build)
#   ./run.sh --help           Show this help message
# ==============================================================================

set -eo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

BLUE='\033[0;34m'
CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

show_help() {
  echo -e "${CYAN}${BOLD}Ops Platform - Unified Runner${NC}"
  echo ""
  echo "Usage:"
  echo "  ./run.sh [start]        Start all 5 services locally (auto-setups if needed)"
  echo "      --env-file <path>   read this env file on top of .env (e.g. .env.real: real EMS and SSO)"
  echo "                          EMS_SIM_ENABLED=false skips ems-simulation; OPS_DB_NAME_SUFFIX names the DB files"
  echo "  ./run.sh setup          Run environment & dependency setup only"
  echo "  ./run.sh docker [args]  Run via Docker Compose (default: up --build)"
  echo "  ./run.sh --help         Show this help message"
}

do_setup() {
  echo -e "${CYAN}${BOLD}"
  echo "================================================================"
  echo "    OPS PLATFORM - AUTOMATED ENVIRONMENT SETUP                 "
  echo "================================================================"
  echo -e "${NC}"

  # 1. Check Node.js and npm
  echo -e "${BLUE}[1/5] Checking Node.js and npm...${NC}"
  if ! command -v node >/dev/null 2>&1; then
    echo -e "${RED}[ERROR] Node.js is not installed. Please install Node.js 18+.${NC}"
    exit 1
  fi
  if ! command -v npm >/dev/null 2>&1; then
    echo -e "${RED}[ERROR] npm is not installed.${NC}"
    exit 1
  fi
  echo -e "  [${GREEN}OK${NC}] Node: $(node -v), npm: $(npm -v)"

  # 2. Check Python 3.11 / 3.12 (3.12 is the tested version)
  echo -e "${BLUE}[2/5] Checking Python 3.11+...${NC}"
  export PATH="$HOME/.local/bin:$PATH"
  USE_UV=0
  PYTHON_BIN=""
  for py in python3.12 python3.11 python3 python; do
    if command -v "$py" >/dev/null 2>&1; then
      VER=$("$py" -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>/dev/null || true)
      if [[ "$VER" =~ ^3\.(1[1-9]|[2-9][0-9])$ ]] && "$py" -c "import ensurepip, venv" >/dev/null 2>&1; then
        PYTHON_BIN="$py"
        break
      fi
    fi
  done

  if [[ -z "$PYTHON_BIN" ]]; then
    if command -v uv >/dev/null 2>&1; then
      USE_UV=1
      echo -e "  [${YELLOW}INFO${NC}] No usable python venv module found - using uv with Python 3.12"
      uv python install 3.12 >/dev/null
    else
      echo -e "${RED}[ERROR] Python >= 3.11 with the venv module was not found.${NC}"
      echo "Install one of:"
      echo "  - Debian/Ubuntu: sudo apt install python3.12 python3.12-venv"
      echo "  - Without sudo:  curl -LsSf https://astral.sh/uv/install.sh | sh   (then re-run ./run.sh setup)"
      exit 1
    fi
  else
    echo -e "  [${GREEN}OK${NC}] Python interpreter: $($PYTHON_BIN --version) ($PYTHON_BIN)"
  fi

  make_venv() {
    if [[ -d "$1" ]]; then return 0; fi
    if [[ "$USE_UV" == "1" ]]; then
      uv venv --python 3.12 "$1" >/dev/null
    else
      "$PYTHON_BIN" -m venv "$1"
    fi
  }
  pip_install() {
    local venv="$1"; shift
    if [[ "$USE_UV" == "1" ]] || { command -v uv >/dev/null 2>&1 && ! "$venv/bin/python" -m pip --version >/dev/null 2>&1; }; then
      uv pip install --python "$venv/bin/python" "$@" --quiet
    else
      "$venv/bin/python" -m pip install --upgrade pip --quiet
      "$venv/bin/python" -m pip install --default-timeout=100 "$@" --quiet
    fi
  }

  # 3. Environment configuration
  echo -e "${BLUE}[3/5] Setting up environment configuration...${NC}"
  if [[ ! -f .env ]]; then
    if [[ -f .env.example ]]; then
      cp .env.example .env
      echo -e "  [${GREEN}OK${NC}] Created .env from .env.example"
    fi
  else
    echo -e "  [${GREEN}OK${NC}] .env file already exists."
  fi
  mkdir -p logs

  # 4. Backend services
  echo -e "${BLUE}[4/5] Setting up backend virtual environments...${NC}"

  EMS_DIR="$SCRIPT_DIR/services/backend/ems-simulation"
  EMS_VENV="$EMS_DIR/.venv"
  echo -e "  -> Setting up services/backend/ems-simulation"
  make_venv "$EMS_VENV"
  pip_install "$EMS_VENV" -e "$EMS_DIR[dev]"
  echo -e "  [${GREEN}OK${NC}] ems-simulation ready"

  ENGINE_DIR="$SCRIPT_DIR/services/backend/ops-workflow"
  ENGINE_VENV="$ENGINE_DIR/.venv"
  echo -e "  -> Setting up services/backend/ops-workflow"
  make_venv "$ENGINE_VENV"
  pip_install "$ENGINE_VENV" -e "$SCRIPT_DIR/packages/ems-auth"
  pip_install "$ENGINE_VENV" -e "$ENGINE_DIR[dev,edms]"
  echo -e "  [${GREEN}OK${NC}] ops-workflow ready"

  PROCAPI_DIR="$SCRIPT_DIR/services/backend/procurement-api"
  PROCAPI_VENV="$PROCAPI_DIR/.venv"
  echo -e "  -> Setting up services/backend/procurement-api"
  make_venv "$PROCAPI_VENV"
  pip_install "$PROCAPI_VENV" -e "$SCRIPT_DIR/packages/ems-auth"
  pip_install "$PROCAPI_VENV" -e "$PROCAPI_DIR[dev]"
  echo -e "  [${GREEN}OK${NC}] procurement-api ready"

  # 5. Frontend services
  echo -e "${BLUE}[5/5] Installing frontend dependencies...${NC}"
  PORTAL_DIR="$SCRIPT_DIR/services/frontend/ops-portal"
  echo -e "  -> Setting up services/frontend/ops-portal"
  (cd "$PORTAL_DIR" && npm ci --no-audit --no-fund)
  echo -e "  [${GREEN}OK${NC}] ops-portal ready"

  PROC_DIR="$SCRIPT_DIR/services/frontend/procurement-web"
  echo -e "  -> Setting up services/frontend/procurement-web"
  (cd "$PROC_DIR" && npm ci --no-audit --no-fund)
  echo -e "  [${GREEN}OK${NC}] procurement-web ready"

  chmod +x "$SCRIPT_DIR/run.sh" 2>/dev/null || true

  echo -e "\n${GREEN}${BOLD}================================================================${NC}"
  echo -e "${GREEN}${BOLD}             SETUP COMPLETED SUCCESSFULLY!                      ${NC}"
  echo -e "${GREEN}${BOLD}================================================================${NC}"
}

do_start() {
  echo -e "${CYAN}${BOLD}"
  echo "  ___             _____ _                 "
  echo " / _ \ _ __  ___ |  ___| | _____      __ "
  echo "| | | | '_ \/ __|| |_  | |/ _ \ \ /\ / / "
  echo "| |_| | |_) \__ \|  _| | | (_) \ V  V /  "
  echo " \___/| .__/|___/|_|   |_|\___/ \_/\_/   "
  echo "      |_|                                "
  echo -e "${NC}"
  echo -e "${BOLD}Launching Ops Platform Services (All 5 Components)...${NC}"
  echo "--------------------------------------------------------"

  # 1. Load .env, then the --env-file file (if any) on top of it.
  load_env_file() {
    echo -e "${BLUE}[INFO]${NC} Loading environment configuration from $1..."
    while IFS='=' read -r key val || [[ -n "$key" ]]; do
      [[ "$key" =~ ^[[:space:]]*#.*$ || -z "$key" ]] && continue
      key="$(echo "$key" | xargs)"
      if [[ -n "$key" && "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
        export "$key"="${val%$'\r'}"
      fi
    done < "$1" 2>/dev/null || true
  }
  [[ -f .env ]] && load_env_file .env
  if [[ -n "$ENV_FILE" ]]; then
    if [[ ! -f "$ENV_FILE" ]]; then
      echo -e "${RED}[ERROR] Env file '$ENV_FILE' not found (e.g. copy .env.real.example to .env.real).${NC}"
      exit 1
    fi
    load_env_file "$ENV_FILE"
  fi

  # EMS_SIM_ENABLED (default true): start and health-check ems-simulation.
  EMS_SIM_ON=1
  case "$(echo "${EMS_SIM_ENABLED:-}" | tr '[:upper:]' '[:lower:]')" in false|0|no) EMS_SIM_ON=0 ;; esac
  # DB files opsflow<suffix>.db / procurement<suffix>.db in the repo root. The simulator never
  # shares the plain files: without OPS_DB_NAME_SUFFIX it gets "-sim".
  DB_SUFFIX="${OPS_DB_NAME_SUFFIX:-}"
  [[ -z "$DB_SUFFIX" && "$EMS_SIM_ON" == "1" ]] && DB_SUFFIX="-sim"
  echo -e "${BLUE}[INFO]${NC} EMS simulator: $([[ "$EMS_SIM_ON" == "1" ]] && echo on || echo off); DB files: opsflow${DB_SUFFIX}.db, procurement${DB_SUFFIX}.db"

  mkdir -p logs

  EMS_PORT="${EMS_SIM_PORT:-9000}"
  ENGINE_PORT="${OPSFLOW_PORT:-8000}"
  PROCAPI_PORT="${PROCUREMENT_API_PORT:-8100}"
  PORTAL_PORT="${OPS_PORTAL_PORT:-5174}"
  PROCUREMENT_PORT="${PROCUREMENT_WEB_PORT:-5173}"

  EMS_VENV="$SCRIPT_DIR/services/backend/ems-simulation/.venv"
  ENGINE_VENV="$SCRIPT_DIR/services/backend/ops-workflow/.venv"
  PROCAPI_VENV="$SCRIPT_DIR/services/backend/procurement-api/.venv"
  PORTAL_DIR="$SCRIPT_DIR/services/frontend/ops-portal"
  PROCUREMENT_DIR="$SCRIPT_DIR/services/frontend/procurement-web"

  # 2. Check Prerequisites - Auto run setup if missing
  if [[ ! -d "$EMS_VENV" || ! -d "$ENGINE_VENV" || ! -d "$PROCAPI_VENV" || ! -d "$PORTAL_DIR/node_modules" || ! -d "$PROCUREMENT_DIR/node_modules" ]]; then
    echo -e "${YELLOW}[WARN] Missing dependencies or virtual environments. Running setup...${NC}"
    do_setup
  fi

  EMS_PID=""
  ENGINE_PID=""
  PROCAPI_PID=""
  PORTAL_PID=""
  PROCUREMENT_PID=""

  cleanup() {
    echo ""
    echo -e "${YELLOW}${BOLD}Shutting down all services gracefully...${NC}"

    for pid in "$PROCUREMENT_PID" "$PORTAL_PID" "$PROCAPI_PID" "$ENGINE_PID" "$EMS_PID"; do
      if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
        kill "$pid" 2>/dev/null || true
      fi
    done

    if command -v fuser >/dev/null 2>&1; then
      for p in "$EMS_PORT" "$ENGINE_PORT" "$PROCAPI_PORT" "$PORTAL_PORT" "$PROCUREMENT_PORT"; do
        fuser -k "${p}/tcp" 2>/dev/null || true
      done
    fi

    echo -e "${GREEN}All services stopped cleanly.${NC}"
    exit 0
  }

  trap cleanup INT TERM EXIT

  if command -v fuser >/dev/null 2>&1; then
    for p in "$EMS_PORT" "$ENGINE_PORT" "$PROCAPI_PORT" "$PORTAL_PORT" "$PROCUREMENT_PORT"; do
      fuser -k "${p}/tcp" 2>/dev/null || true
    done
  fi

  export EXTERNAL_CALL_LOG_DIR="${EXTERNAL_CALL_LOG_DIR:-$SCRIPT_DIR/logs}"

  # 3. Start EMS Simulation (EMS_SIM_ENABLED=false: EMS and SSO are real hosts)
  if [[ "$EMS_SIM_ON" == "1" ]]; then
    echo -e "${CYAN}[1/5] Starting EMS Simulation Server (Port $EMS_PORT)...${NC}"
    (
      cd "$SCRIPT_DIR/services/backend/ems-simulation"
      export EMS_SIM_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/ems_simulation.db"
      exec "$EMS_VENV/bin/python" -m ems_sim.cli start --host 0.0.0.0 --port "$EMS_PORT"
    ) > logs/ems-simulation.log 2>&1 &
    EMS_PID=$!
  else
    echo -e "${CYAN}[1/5] EMS Simulation skipped (EMS_SIM_ENABLED=false).${NC}"
  fi

  for VENV in "$ENGINE_VENV" "$PROCAPI_VENV"; do
    "$VENV/bin/python" -c "import ems_auth" 2>/dev/null && continue
    SERVICE="$(basename "$(dirname "$VENV")")"
    echo -e "${BLUE}[INFO]${NC} Installing packages/ems-auth into $SERVICE (one time)..."
    if "$VENV/bin/python" -m pip --version >/dev/null 2>&1; then
      INSTALL=("$VENV/bin/python" -m pip install --quiet)
    else
      INSTALL=(uv pip install --quiet --python "$VENV/bin/python")
    fi
    if ! "${INSTALL[@]}" -e "$SCRIPT_DIR/packages/ems-auth"; then
      echo -e "${RED}[ERROR]${NC} Cannot install packages/ems-auth into $SERVICE. Run ./run.sh setup (needs the network once)."
      exit 1
    fi
  done

  # 4. Start Opsflow Core Engine
  echo -e "${CYAN}[2/5] Starting Opsflow Core Engine API (Port $ENGINE_PORT)...${NC}"
  (
    cd "$SCRIPT_DIR/services/backend/ops-workflow"
    export OPSFLOW_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/opsflow${DB_SUFFIX}.db"
    export OPSFLOW_WORKFLOWS_DIR="$SCRIPT_DIR/services/backend/ops-workflow/workflows"
    export OPSFLOW_LOG_DIR="$SCRIPT_DIR/logs"
    export OPSFLOW_EMS_SIM_DATABASE_PATH="$SCRIPT_DIR/ems_simulation.db"
    export EMS_BASE_URL="${EMS_BASE_URL:-http://127.0.0.1:$EMS_PORT}"
    ENGINE_ARGS=(api --host 0.0.0.0 --port "$ENGINE_PORT")
    [[ "${OPSFLOW_RELOAD:-0}" == "1" ]] && ENGINE_ARGS+=(--reload)
    exec "$ENGINE_VENV/bin/opsflow" "${ENGINE_ARGS[@]}"
  ) > logs/opsflow.log 2>&1 &
  ENGINE_PID=$!

  # 4b. Start Procurement API
  echo -e "${CYAN}[3/5] Starting Procurement API (Port $PROCAPI_PORT)...${NC}"
  (
    cd "$SCRIPT_DIR/services/backend/procurement-api"
    export PROCUREMENT_API_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/procurement${DB_SUFFIX}.db"
    export EMS_BASE_URL="${EMS_BASE_URL:-http://127.0.0.1:$EMS_PORT}"
    exec "$PROCAPI_VENV/bin/procurement-api" serve --host 0.0.0.0 --port "$PROCAPI_PORT"
  ) > logs/procurement-api.log 2>&1 &
  PROCAPI_PID=$!

  run_vite() {
    local dir="$1" port="$2"
    cd "$dir"
    if command -v node >/dev/null 2>&1 && [[ -f node_modules/vite/bin/vite.js ]]; then
      exec node node_modules/vite/bin/vite.js --host 0.0.0.0 --port "$port" --strictPort
    fi
    exec npm run dev -- --host 0.0.0.0 --port "$port"
  }

  # 5. Start Opsflow Web Console
  if [[ "${START_OPS_PORTAL:-1}" != "0" ]]; then
    echo -e "${CYAN}[4/5] Starting Opsflow Console UI (Port $PORTAL_PORT)...${NC}"
    ( run_vite "$PORTAL_DIR" "$PORTAL_PORT" ) > logs/ops-portal.log 2>&1 &
    PORTAL_PID=$!
  else
    echo -e "${CYAN}[4/5] Opsflow Console UI skipped (START_OPS_PORTAL=0).${NC}"
  fi

  # 6. Start Procurement Web UI
  echo -e "${CYAN}[5/5] Starting Procurement Web UI (Port $PROCUREMENT_PORT)...${NC}"
  ( run_vite "$PROCUREMENT_DIR" "$PROCUREMENT_PORT" ) > logs/procurement-web.log 2>&1 &
  PROCUREMENT_PID=$!

  echo -e "\n${BLUE}[INFO]${NC} Waiting for services to become healthy..."

  wait_for_url() {
    local url="$1"
    local name="$2"
    local max_attempts=120
    local attempt=1
    while [[ $attempt -le $max_attempts ]]; do
      if curl -s -f -o /dev/null --max-time 1 "$url" 2>/dev/null; then
        echo -e "  [${GREEN}OK${NC}] $name is healthy!"
        return 0
      fi
      sleep 0.25
      attempt=$((attempt + 1))
    done
    echo -e "  [${RED}FAIL${NC}] $name failed to respond at $url after 30s. Check logs."
    return 1
  }

  CHECK_PIDS=()
  if [[ -n "$EMS_PID" ]]; then
    wait_for_url "http://127.0.0.1:${EMS_PORT}/health" "EMS Simulation" & CHECK_PIDS+=($!)
  fi
  wait_for_url "http://127.0.0.1:${ENGINE_PORT}/health" "Opsflow Core API" & CHECK_PIDS+=($!)
  wait_for_url "http://127.0.0.1:${PROCAPI_PORT}/ready" "Procurement API" & CHECK_PIDS+=($!)
  if [[ -n "$PORTAL_PID" ]]; then
    wait_for_url "http://127.0.0.1:${PORTAL_PORT}" "Opsflow Console Portal" & CHECK_PIDS+=($!)
  fi
  wait_for_url "http://127.0.0.1:${PROCUREMENT_PORT}" "Procurement Web UI" & CHECK_PIDS+=($!)
  wait "${CHECK_PIDS[@]}"

  echo "--------------------------------------------------------"
  echo -e "${GREEN}${BOLD} All 5 Services Are Up and Running!${NC}"
  echo "--------------------------------------------------------"
  echo -e "  ${BOLD}Ops Portal (UI):${NC}       ${CYAN}http://localhost:${PORTAL_PORT}${NC}"
  echo -e "  ${BOLD}Procurement Web (UI):${NC}  ${CYAN}http://localhost:${PROCUREMENT_PORT}${NC}"
  echo -e "  ${BOLD}Opsflow Core API:${NC}      ${CYAN}http://localhost:${ENGINE_PORT}${NC}  (Docs: ${CYAN}http://localhost:${ENGINE_PORT}/api/v1/docs${NC})"
  echo -e "  ${BOLD}Procurement API:${NC}       ${CYAN}http://localhost:${PROCAPI_PORT}${NC}  (Docs: ${CYAN}http://localhost:${PROCAPI_PORT}/api/v1/docs${NC})"
  if [[ -n "$EMS_PID" ]]; then
    echo -e "  ${BOLD}EMS Simulation:${NC}        ${CYAN}http://localhost:${EMS_PORT}${NC}  (Health: ${CYAN}http://localhost:${EMS_PORT}/health${NC})"
  fi
  echo "--------------------------------------------------------"
  echo -e "${YELLOW}Logs are streamed to:${NC}"
  echo "  - logs/ems-simulation.log"
  echo "  - logs/opsflow.log"
  echo "  - logs/procurement-api.log"
  echo "  - logs/ops-portal.log"
  echo "  - logs/procurement-web.log"
  echo ""
  echo -e "${BOLD}Press [Ctrl+C] to stop all services simultaneously.${NC}"
  echo "--------------------------------------------------------"

  wait
}

CMD="start"
if [[ $# -gt 0 && "$1" != --env-file* ]]; then
  CMD="$1"
  shift
fi
case "$CMD" in
  setup)
    do_setup
    ;;
  start)
    ENV_FILE=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --env-file) ENV_FILE="${2:?--env-file needs a path}"; shift 2 ;;
        --env-file=*) ENV_FILE="${1#*=}"; shift ;;
        *) echo -e "${RED}[ERROR] Unknown option: $1${NC}"; show_help; exit 1 ;;
      esac
    done
    do_start
    ;;
  docker|--docker)
    echo -e "${CYAN}${BOLD}==> Running Docker Compose...${NC}"
    if [[ $# -eq 0 ]]; then
      exec docker compose up --build
    else
      exec docker compose "$@"
    fi
    ;;
  -h|--help|help)
    show_help
    ;;
  *)
    echo -e "${RED}[ERROR] Unknown command: $CMD${NC}"
    show_help
    exit 1
    ;;
esac
