#!/usr/bin/env bash
# procurement-system: setup and start of the services (Linux / macOS / WSL).
# Commands and options: ./run.sh help (show_help below is the only copy of that text).
# Same behaviour as run.ps1: change both together.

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

PID_FILE="logs/run.pids"
BACKEND_DIR="$SCRIPT_DIR/services/backend"
WEB_DIR="$SCRIPT_DIR/services/frontend/procurement-web"
AUTH_DIR="$SCRIPT_DIR/packages/ems-auth"
HEALTH_SECONDS=60
ENV_FILE=""

show_help() {
  cat <<'HELP'
procurement-system runner

Usage: ./run.sh [command] [options]

Commands:
  start           Start the services (default); runs setup first when dependencies are missing or changed
  stop            Stop the services started from this folder, from any terminal
  status          Show the health of each service (exit code 0 = all healthy)
  setup           Install the environment and dependencies only
  sample          Add the sample data to the simulator database (stop the services first)
  docker [args]   Run with Docker Compose (default: up --build)
  help            Show this message

Options:
  --env-file <path>   Read this env file on top of .env (e.g. .env.real: real EMS and SSO)

Env variables: EMS_SIM_ENABLED=false skips ems-simulation; OPS_DB_NAME_SUFFIX names the DB files.
The web address is this machine's own IP, found at each start.
Logs: logs/<service>.log; the run before is kept as *.prev.log.
HELP
}

info() { echo -e "${BLUE}[INFO]${NC} $*"; }
ok() { echo -e "  [${GREEN}OK${NC}] $*"; }
warn() { echo -e "${YELLOW}$*${NC}"; }
die() { echo -e "${RED}[ERROR]${NC} $*" >&2; exit 1; }
title() { echo -e "\n${2:-$CYAN}${BOLD}================================================================\n  $1\n================================================================${NC}"; }

# --- Environment ---------------------------------------------------------------------------------

# KEY=value lines; spaces around the value and one pair of quotes are dropped, as in run.ps1.
load_env_file() {
  local line key val
  info "Loading configuration from $1..."
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    key="${BASH_REMATCH[1]}"
    val="${BASH_REMATCH[2]}"
    val="${val#"${val%%[![:space:]]*}"}"
    val="${val%"${val##*[![:space:]]}"}"
    if [[ "$val" =~ ^\"(.*)\"$ || "$val" =~ ^\'(.*)\'$ ]]; then val="${BASH_REMATCH[1]}"; fi
    export "$key=$val"
  done < "$1"
}

# Sets SIM_ON, DB_SUFFIX and SERVICES ("<name>|<port>|<health path>", in start order).
load_run_env() {
  if [[ -f .env ]]; then load_env_file .env; fi
  if [[ -n "$ENV_FILE" ]]; then
    [[ -f "$ENV_FILE" ]] || die "Env file '$ENV_FILE' not found (e.g. copy .env.real.example to .env.real)."
    load_env_file "$ENV_FILE"
  fi
  SIM_ON=1
  case "$(echo "${EMS_SIM_ENABLED:-}" | tr '[:upper:]' '[:lower:]')" in false|0|no) SIM_ON=0 ;; esac
  # Real hosts must be named: falling back to the simulator on localhost would bind the real
  # databases to it for good (procurement-api ems_binding).
  if [[ "$SIM_ON" == 0 && -z "${EMS_BASE_URL:-}" ]]; then
    die "EMS_SIM_ENABLED=false but EMS_BASE_URL is empty: set the real EMS host (e.g. in .env.real)."
  fi
  # DB files opsflow<suffix>.db / procurement<suffix>.db in the repo root. The simulator never
  # shares the plain files: without OPS_DB_NAME_SUFFIX it gets "-sim".
  DB_SUFFIX="${OPS_DB_NAME_SUFFIX:-}"
  if [[ -z "$DB_SUFFIX" && "$SIM_ON" == 1 ]]; then DB_SUFFIX="-sim"; fi
  info "EMS simulator: $([[ "$SIM_ON" == 1 ]] && echo on || echo off); DB files: opsflow${DB_SUFFIX}.db, procurement${DB_SUFFIX}.db"

  SERVICES=()
  if [[ "$SIM_ON" == 1 ]]; then SERVICES+=("ems-simulation|${EMS_SIM_PORT:-9000}|/health"); fi
  SERVICES+=("opsflow|${OPSFLOW_PORT:-8000}|/health")
  SERVICES+=("procurement-api|${PROCUREMENT_API_PORT:-8100}|/ready")
  SERVICES+=("procurement-web|${PROCUREMENT_WEB_PORT:-8443}|/")
}

# This machine's IPv4 addresses, the one of the default route first; "localhost" without a network.
web_hosts() {
  {
    if command -v ip >/dev/null 2>&1; then
      # Looks the route up only, nothing is sent.
      ip -4 route get 192.0.2.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' || true
      ip -4 -o addr show up scope global 2>/dev/null \
        | awk '$2 !~ /^(docker|br-|veth|virbr)/ { sub("/.*", "", $4); print $4 }' || true
    elif command -v ifconfig >/dev/null 2>&1; then
      ipconfig getifaddr "$(route -n get default 2>/dev/null | awk '/interface:/ { print $2 }')" 2>/dev/null || true
      ifconfig 2>/dev/null | awk '$1 == "inet" { print $2 }' || true
    fi
  } | awk '/^[0-9.]+$/ && !/^(127\.|169\.254\.|0\.)/ && !seen[$0]++ { print; n++ } END { if (!n) print "localhost" }'
}

# --- Setup ---------------------------------------------------------------------------------------

check_node() {
  command -v node >/dev/null 2>&1 || die "Node.js is not installed. Install Node.js 18 or later."
  command -v npm >/dev/null 2>&1 || die "npm is not installed."
}

# Sets PYTHON_BIN to a Python 3.11-3.13 with the venv module, or USE_UV=1 (3.12 is the tested version).
find_python() {
  export PATH="$HOME/.local/bin:$PATH"
  PYTHON_BIN=""
  USE_UV=0
  local py version
  for py in python3.12 python3.11 python3.13 python3 python; do
    command -v "$py" >/dev/null 2>&1 || continue
    version=$("$py" -c "import sys, ensurepip, venv; print('%d.%d' % sys.version_info[:2])" 2>/dev/null || true)
    if [[ "$version" =~ ^3\.1[1-3]$ ]]; then
      PYTHON_BIN="$py"
      ok "Python $version ($py)"
      return 0
    fi
  done
  if command -v uv >/dev/null 2>&1; then
    USE_UV=1
    uv python install 3.12 >/dev/null
    ok "Python 3.12 (uv)"
    return 0
  fi
  die "Python 3.11, 3.12 or 3.13 with the venv module was not found. Install one of:
  - Debian/Ubuntu: sudo apt install python3.12 python3.12-venv
  - Without sudo:  curl -LsSf https://astral.sh/uv/install.sh | sh   (then run ./run.sh setup again)"
}

# True when a venv must be (re)installed: none yet, or its pyproject.toml (or the one of ems-auth)
# changed after the last successful install (stamp .venv/.installed).
python_stale() {
  local dir="$BACKEND_DIR/$1"
  local stamp="$dir/.venv/.installed"
  [[ -x "$dir/.venv/bin/python" && -f "$stamp" ]] || return 0
  [[ "$dir/pyproject.toml" -nt "$stamp" ]] && return 0
  [[ "$1" != ems-simulation && "$AUTH_DIR/pyproject.toml" -nt "$stamp" ]]
}

npm_stale() {
  local stamp="$WEB_DIR/node_modules/.package-lock.json"
  [[ -f "$stamp" && -f "$WEB_DIR/node_modules/vite/bin/vite.js" ]] || return 0
  [[ "$WEB_DIR/package.json" -nt "$stamp" || "$WEB_DIR/package-lock.json" -nt "$stamp" ]]
}

setup_needed() {
  python_stale ems-simulation || python_stale ops-workflow || python_stale procurement-api || npm_stale
}

pip_install() {
  local python="$1"; shift
  if "$python" -m pip --version >/dev/null 2>&1; then
    "$python" -m pip install --upgrade pip --quiet
    "$python" -m pip install --default-timeout=100 --quiet "$@"
  else
    uv pip install --quiet --python "$python" "$@"
  fi
}

# install_python <service> <modules to import as proof> <extras> [shared: needs packages/ems-auth]
install_python() {
  local name="$1" modules="$2" extras="$3" shared="${4:-}"
  local dir="$BACKEND_DIR/$name"
  local python="$dir/.venv/bin/python"
  if [[ ! -x "$python" ]]; then
    if [[ "$USE_UV" == 1 ]]; then uv venv --python 3.12 "$dir/.venv" >/dev/null; else "$PYTHON_BIN" -m venv "$dir/.venv"; fi
  fi
  if python_stale "$name" || ! "$python" -c "import $modules" >/dev/null 2>&1; then
    info "$name: installing packages..."
    if [[ -n "$shared" ]]; then
      pip_install "$python" -e "$AUTH_DIR" -e "$dir[$extras]" || die "pip install failed for $name. Check the network."
    else
      pip_install "$python" -e "$dir[$extras]" || die "pip install failed for $name. Check the network."
    fi
    "$python" -c "import $modules" || die "$name is installed but cannot be imported."
    date > "$dir/.venv/.installed"
  fi
  ok "$name"
}

do_setup() {
  title "procurement-system: setup"
  echo -e "${BLUE}[1/4] Node.js${NC}"
  check_node
  ok "Node.js $(node -v), npm $(npm -v)"

  echo -e "${BLUE}[2/4] Configuration${NC}"
  # Commits are checked by .githooks/pre-commit. A copy without git (zip) has nothing to configure.
  if [[ -e .git ]]; then git config core.hooksPath .githooks; fi
  if [[ -f .env ]]; then ok ".env exists"; else cp .env.example .env; ok ".env created from .env.example"; fi
  mkdir -p logs

  echo -e "${BLUE}[3/4] Backends${NC}"
  find_python
  # pytest stands for the [dev] tools: scripts/check_py_changed.py needs them.
  install_python ems-simulation "ems_sim, pytest" dev
  install_python ops-workflow "opsflow.cli, ems_auth, pytest" dev,edms shared
  install_python procurement-api "procurement_api.cli, ems_auth, pytest" dev shared

  echo -e "${BLUE}[4/4] procurement-web${NC}"
  if npm_stale; then
    (cd "$WEB_DIR" && npm install --no-audit --no-fund) || die "npm install failed in procurement-web."
    # npm leaves the stamp alone when nothing had to change: setup would run at every start.
    touch "$WEB_DIR/node_modules/.package-lock.json"
  fi
  ok "procurement-web"
  echo -e "${GREEN}Setup complete. Start the services with ./run.sh${NC}"
}

# --- Processes and ports -------------------------------------------------------------------------

port_pids() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -t -iTCP:"$1" -sTCP:LISTEN 2>/dev/null || true
  elif command -v ss >/dev/null 2>&1; then
    ss -ltnpH "sport = :$1" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u || true
  elif command -v fuser >/dev/null 2>&1; then
    fuser "$1/tcp" 2>/dev/null | tr -s ' ' '\n' | grep -E '^[0-9]+$' || true
  fi
}

# Process ids are reused: only a process whose command line names this folder is one of ours.
is_ours() { ps -p "$1" -o args= 2>/dev/null | grep -qF "$SCRIPT_DIR/"; }

# Ends processes, by force after 5 s.
stop_pids() {
  local pid tries
  for pid in "$@"; do kill "$pid" 2>/dev/null || true; done
  for pid in "$@"; do
    tries=0
    while kill -0 "$pid" 2>/dev/null && [[ $tries -lt 20 ]]; do sleep 0.25; tries=$((tries + 1)); done
    kill -9 "$pid" 2>/dev/null || true
  done
}

# Frees the ports of this run. Only python / node are ended; any other program is named, not killed.
clear_ports() {
  local entry name port path pid comm
  for entry in "${SERVICES[@]}"; do
    IFS='|' read -r name port path <<< "$entry"
    for pid in $(port_pids "$port"); do
      comm="$(basename "$(ps -p "$pid" -o comm= 2>/dev/null || echo unknown)")"
      case "$(echo "$comm" | tr '[:upper:]' '[:lower:]')" in
        python*|node*|opsflow*|procurement-api*|uvicorn*) ;;
        *) die "Port $port is used by $comm (PID $pid). Stop it, or change the port in .env." ;;
      esac
      warn "  Port $port: stopping $comm (PID $pid, started from $(is_ours "$pid" && echo "this folder" || echo "another folder"))"
      stop_pids "$pid"
    done
  done
}

# Pid file: "<name> <pid> <port> <health path>" per line; "runner" is the ./run.sh that started them.
own_pid_file() { [[ -f "$PID_FILE" ]] && grep -q "^runner $$ " "$PID_FILE"; }

# Ends the services of the pid file; fails when none was running. The file goes first: that tells
# their ./run.sh it was asked for.
stop_recorded() {
  [[ -f "$PID_FILE" ]] || return 1
  local name pid port path
  local live=()
  while read -r name pid port path; do
    if [[ "$name" != runner ]] && is_ours "$pid"; then
      echo "  Stopping $name (PID $pid, port $port)"
      live+=("$pid")
    fi
  done < "$PID_FILE"
  rm -f "$PID_FILE"
  [[ ${#live[@]} -gt 0 ]] || return 1
  stop_pids "${live[@]}"
}

do_stop() {
  if stop_recorded; then ok "Services stopped."; return 0; fi
  # No usable pid file: look at the ports, only for this folder's processes.
  load_run_env
  local entry name port path pid
  local found=0
  for entry in "${SERVICES[@]}"; do
    IFS='|' read -r name port path <<< "$entry"
    for pid in $(port_pids "$port"); do
      if is_ours "$pid"; then
        echo "  Stopping $name (PID $pid, port $port)"
        stop_pids "$pid"
        found=1
      else
        warn "  Port $port is used by PID $pid, not started from this folder: left alone."
      fi
    done
  done
  if [[ $found == 1 ]]; then ok "Services stopped."; else warn "No service of this folder is running."; fi
}

# --- Health --------------------------------------------------------------------------------------

healthy() { curl -s -f -o /dev/null --max-time 4 "http://127.0.0.1:$1$2" 2>/dev/null; }

show_failure() {
  echo -e "  [${RED}FAIL${NC}] $1 (port $2) $3. Last lines of logs/$1.log:"
  tail -n 8 "logs/$1.log" 2>/dev/null | sed 's/^/      /' || true
}

show_web_addresses() {
  local host label="Web (open this)"
  while read -r host; do
    echo -e "  $label: ${CYAN}http://$host:$1${NC}"
    label="Web (other network)"
  done < <(web_hosts)
}

do_status() {
  local entry name pid port path
  local failed=0 web_port=""
  if [[ -f "$PID_FILE" ]]; then
    SERVICES=()
    while read -r name pid port path; do
      if [[ "$name" != runner ]]; then SERVICES+=("$name|$port|$path"); fi
    done < "$PID_FILE"
  else
    load_run_env
  fi
  for entry in "${SERVICES[@]}"; do
    IFS='|' read -r name port path <<< "$entry"
    # A busy machine answers late: ask again while the port is still held, and never call that one down.
    if healthy "$port" "$path" || { [[ -n "$(port_pids "$port")" ]] && { healthy "$port" "$path" || healthy "$port" "$path"; }; }; then
      ok "$name (port $port)"
      if [[ "$name" == procurement-web ]]; then web_port="$port"; fi
    elif [[ -n "$(port_pids "$port")" ]]; then
      echo -e "  [${YELLOW}SLOW${NC}] $name (port $port): running, but gives no healthy answer"
      failed=1
    else
      echo -e "  [${RED}DOWN${NC}] $name (port $port): see logs/$name.log"
      failed=1
    fi
  done
  if [[ -n "$web_port" ]]; then show_web_addresses "$web_port"; fi
  return $failed
}

# --- Start ---------------------------------------------------------------------------------------

set_service_env() {
  if [[ "$SIM_ON" == 1 ]]; then
    export EMS_SIM_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/ems_simulation.db"
    export EMS_BASE_URL="${EMS_BASE_URL:-http://127.0.0.1:${EMS_SIM_PORT:-9000}}"
  fi
  export OPSFLOW_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/opsflow${DB_SUFFIX}.db"
  export OPSFLOW_WORKFLOWS_DIR="$BACKEND_DIR/ops-workflow/workflows"
  export OPSFLOW_LOG_DIR="$SCRIPT_DIR/logs"
  export OPSFLOW_EMS_SIM_DATABASE_PATH="$SCRIPT_DIR/ems_simulation.db"
  export PROCUREMENT_API_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/procurement${DB_SUFFIX}.db"
  # Calls to SSO / EMS, one JSON line each (python scripts/external_calls_report.py counts them).
  export EXTERNAL_CALL_LOG_DIR="${EXTERNAL_CALL_LOG_DIR:-$SCRIPT_DIR/logs}"
}

# Replaces the calling subshell with the service. Absolute paths: is_ours reads them.
exec_service() {
  local name="$1" port="$2"
  local reload=()
  case "$name" in
    ems-simulation)
      cd "$BACKEND_DIR/ems-simulation"
      exec "$PWD/.venv/bin/python" -m ems_sim.cli start --host 0.0.0.0 --port "$port" ;;
    opsflow)
      cd "$BACKEND_DIR/ops-workflow"
      if [[ "${OPSFLOW_RELOAD:-0}" == 1 ]]; then reload=(--reload); fi
      exec "$PWD/.venv/bin/python" -m opsflow.cli api --host 0.0.0.0 --port "$port" "${reload[@]}" ;;
    procurement-api)
      cd "$BACKEND_DIR/procurement-api"
      exec "$PWD/.venv/bin/python" -m procurement_api.cli serve --host 0.0.0.0 --port "$port" ;;
    procurement-web)
      cd "$WEB_DIR"
      exec node "$WEB_DIR/node_modules/vite/bin/vite.js" --host 0.0.0.0 --port "$port" --strictPort ;;
  esac
}

# Fills PIDS, in the order of SERVICES. The log of the run before is kept as *.prev.log.
start_services() {
  local entry name port path
  PIDS=()
  echo "runner $$ - -" > "$PID_FILE"
  for entry in "${SERVICES[@]}"; do
    IFS='|' read -r name port path <<< "$entry"
    echo -e "  ${CYAN}Starting $name (port $port)${NC}"
    if [[ -f "logs/$name.log" ]]; then mv -f "logs/$name.log" "logs/$name.prev.log"; fi
    ( exec_service "$name" "$port" ) > "logs/$name.log" 2>&1 &
    PIDS+=("$!")
    echo "$name $! $port $path" >> "$PID_FILE"
  done
}

# Waits until every service answers, one of them ends, or the time is up. Sets PENDING and ENDED.
wait_healthy() {
  local limit=$((SECONDS + HEALTH_SECONDS))
  local began=$SECONDS
  local i name port path
  local left=()
  PENDING=("${!SERVICES[@]}")
  ENDED=0
  while [[ ${#PENDING[@]} -gt 0 && $SECONDS -lt $limit && $ENDED == 0 ]]; do
    left=()
    for i in "${PENDING[@]}"; do
      IFS='|' read -r name port path <<< "${SERVICES[$i]}"
      if healthy "$port" "$path"; then
        ok "$name (port $port, $((SECONDS - began))s)"
      else
        left+=("$i")
        if ! kill -0 "${PIDS[$i]}" 2>/dev/null; then ENDED=1; fi
      fi
    done
    PENDING=(${left[@]+"${left[@]}"})
    if [[ ${#PENDING[@]} -gt 0 ]]; then sleep 0.25; fi
  done
}

show_dashboard() {
  local entry name port path
  title "ALL ${#SERVICES[@]} SERVICES HAVE STARTED SUCCESSFULLY" "$GREEN"
  for entry in "${SERVICES[@]}"; do
    IFS='|' read -r name port path <<< "$entry"
    case "$name" in
      procurement-web) show_web_addresses "$port" ;;
      ems-simulation) echo "  $name: http://localhost:$port" ;;
      *) echo "  $name: http://localhost:$port/api/v1/docs" ;;
    esac
  done
  echo "  Logs: logs/<service>.log"
}

# Returns when a service ends: 1 by itself, 0 because of ./run.sh stop / start elsewhere.
watch_services() {
  local i name port path
  while true; do
    for i in "${!PIDS[@]}"; do
      if kill -0 "${PIDS[$i]}" 2>/dev/null; then continue; fi
      if ! own_pid_file; then warn "Stopped from another terminal."; return 0; fi
      IFS='|' read -r name port path <<< "${SERVICES[$i]}"
      show_failure "$name" "$port" "has stopped"
      return 1
    done
    sleep 2
  done
}

# After a stop / start elsewhere the pid file is not ours: leave the new run alone.
cleanup() {
  local code=$?
  trap - INT TERM EXIT
  if own_pid_file; then stop_recorded || true; fi
  echo -e "${GREEN}All services have been stopped.${NC}"
  exit "$code"
}

do_start() {
  local i name port path
  title "procurement-system: start"
  check_node
  mkdir -p logs
  if setup_needed; then
    warn "Dependencies are missing or changed: running setup."
    do_setup
  fi
  load_run_env
  set_service_env
  stop_recorded || true
  clear_ports

  trap cleanup EXIT
  trap 'exit 0' INT TERM
  start_services
  echo "Waiting for the services to answer (up to ${HEALTH_SECONDS} s)..."
  wait_healthy
  if [[ ${#PENDING[@]} -eq 0 ]]; then
    show_dashboard
  elif [[ $ENDED == 0 ]]; then
    # When one has ended, watch_services names it at once: the others were only still starting.
    title "${#PENDING[@]} OF ${#SERVICES[@]} SERVICES DID NOT START" "$RED"
    for i in "${PENDING[@]}"; do
      IFS='|' read -r name port path <<< "${SERVICES[$i]}"
      show_failure "$name" "$port" "does not answer"
    done
  fi
  echo -e "\n  ${BOLD}Press Ctrl+C here, or run ./run.sh stop anywhere, to stop all services.${NC}\n"
  watch_services
}

# Adds the sample data (procurement-api/seed/sample) to the procurement DB that start would use.
# Only missing rows are added; refused when EMS is the real one.
do_sample() {
  load_run_env
  local python="$BACKEND_DIR/procurement-api/.venv/bin/python"
  [[ -x "$python" ]] || die "procurement-api is not set up yet: run ./run.sh setup first."
  export PROCUREMENT_API_DATABASE_URL="sqlite+aiosqlite:///$SCRIPT_DIR/procurement${DB_SUFFIX}.db"
  info "Adding sample data to procurement${DB_SUFFIX}.db..."
  (cd "$BACKEND_DIR/procurement-api" && "$python" -m procurement_api.cli seed-sample)
}

CMD="start"
if [[ $# -gt 0 && "$1" != --env-file* ]]; then
  CMD="$1"
  shift
fi
case "$CMD" in
  docker|--docker)
    if [[ $# -eq 0 ]]; then exec docker compose up --build; fi
    exec docker compose "$@"
    ;;
  -h|--help|help) show_help; exit 0 ;;
esac
while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file) ENV_FILE="${2:?--env-file needs a path}"; shift 2 ;;
    --env-file=*) ENV_FILE="${1#*=}"; shift ;;
    *) show_help; die "Unknown option: $1" ;;
  esac
done
case "$CMD" in
  start) do_start ;;
  stop) do_stop ;;
  status) do_status ;;
  setup) do_setup ;;
  sample) do_sample ;;
  *) show_help; die "Unknown command: $CMD" ;;
esac
