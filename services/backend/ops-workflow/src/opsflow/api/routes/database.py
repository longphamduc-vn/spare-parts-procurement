"""Read-only database routes for the Operations > Database view (procurement-web, via procurement-api)."""

import json
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.settings import get_settings


def _require_enabled() -> None:
    if not get_settings().enable_db_explorer:
        raise HTTPException(
            status_code=404,
            detail="Database explorer is disabled (set OPSFLOW_ENABLE_DB_EXPLORER=1 to enable)",
        )


router = APIRouter(
    prefix="/api/v1/database",
    tags=["Database"],
    dependencies=[Depends(_require_enabled)],
)


def _get_db_path(db_name: str) -> Path:
    """Resolve the SQLite file backing a logical database name."""
    settings = get_settings()
    if db_name == "opsflow":
        path = settings.sqlite_path
        if path is None:
            raise HTTPException(
                status_code=400, detail="Database explorer only supports SQLite backends"
            )
        return path
    if db_name == "ems_sim":
        if settings.ems_sim_database_path is not None:
            return settings.ems_sim_database_path
        # Default layout: simulator DB next to the engine DB (see start.sh / start.ps1)
        engine_db = settings.sqlite_path
        base = engine_db.parent if engine_db else Path.cwd()
        return base / "ems_simulation.db"
    raise HTTPException(status_code=400, detail=f"Unsupported database '{db_name}'")


TABLE_DESCRIPTIONS = {
    ("opsflow", "runs"): "Workflow execution runs, execution timestamps, trigger parameters, and final output payloads",
    ("opsflow", "step_runs"): "Per-step execution records, status, retries, latency, input bindings, and output datasets",
    ("opsflow", "read_model_records"): "Materialized read model datasets and tables published by successful workflow runs",
    ("ems_sim", "items"): "Legacy EMS Spare Parts master catalog (Item code, description, maker, model, UOM)",
    ("ems_sim", "inventories"): "Stock inventory records, onhand quantities, safety target stocks, and unit prices",
    ("ems_sim", "work_orders"): "Maintenance & repair work orders, WIP entity names, and status codes",
    ("ems_sim", "work_order_histories"): "Work order status change events and operational history",
    ("ems_sim", "api_execution_logs"): "Simulated Nexacro wire request/response payloads recorded by ems-simulation",
    ("ems_sim", "organizations"): "Operating manufacturing plants and site organization IDs",
    ("ems_sim", "users"): "EMS platform operator users and departments",
    ("ems_sim", "purchase_requests"): "Purchase requisition records dispatched to ERP/Procurement",
}


@router.get("/tables", summary="List database tables and metadata across opsflow and ems-sim")
async def list_tables(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("database:read"))],
) -> list[dict[str, Any]]:
    """Inspect and list all tables across opsflow and ems-simulation SQLite databases."""
    result = []

    for db_name in ["opsflow", "ems_sim"]:
        db_path = _get_db_path(db_name)
        if not db_path.exists():
            continue

        try:
            conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()

            cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';")
            tables = [row["name"] for row in cursor.fetchall()]

            for table in tables:
                # Column info
                cursor.execute(f"PRAGMA table_info('{table}');")
                columns = [col["name"] for col in cursor.fetchall()]

                # Row count
                try:
                    cursor.execute(f"SELECT COUNT(*) AS cnt FROM '{table}';")
                    count_row = cursor.fetchone()
                    row_count = count_row["cnt"] if count_row else 0
                except Exception:
                    row_count = 0

                desc = TABLE_DESCRIPTIONS.get(
                    (db_name, table),
                    f"{'Opsflow' if db_name == 'opsflow' else 'EMS'} {table} table",
                )

                result.append(
                    {
                        "db": db_name,
                        "table": table,
                        "description": desc,
                        "row_count": row_count,
                        "columns": columns,
                    }
                )

            conn.close()
        except Exception:
            continue

    return result


@dataclass(kw_only=True)
class TableQuery:
    """Query parameters of a table read."""

    db: Annotated[str, Query(description="Database name: opsflow or ems_sim")] = "opsflow"
    table: Annotated[str, Query(description="Table name to inspect")]
    limit: Annotated[int, Query(ge=1, le=500, description="Items limit")] = 50
    offset: Annotated[int, Query(ge=0, description="Items offset")] = 0
    search: Annotated[str | None, Query(description="Search term filter")] = None
    order_by: Annotated[str | None, Query(description="Column to sort by")] = None
    order_dir: Annotated[str, Query(description="Sort direction: asc or desc")] = "desc"


def _search_clause(search: str | None, columns: list[str]) -> tuple[str, list[Any]]:
    """WHERE clause matching the term in any column (as text), with its parameters."""
    if not search or not search.strip() or not columns:
        return "", []
    term = f"%{search.strip()}%"
    sub = " OR ".join(f"CAST(\"{col}\" AS TEXT) LIKE ?" for col in columns)
    return f"WHERE ({sub})", [term] * len(columns)


def _order_clause(order_by: str | None, order_dir: str, columns: list[str]) -> str:
    """The asked column if it exists, else newest first by created_at or id."""
    if order_by and order_by in columns:
        direction = "DESC" if order_dir.lower() == "desc" else "ASC"
        return f"ORDER BY \"{order_by}\" {direction}"
    if "created_at" in columns:
        return "ORDER BY \"created_at\" DESC"
    if "id" in columns:
        return "ORDER BY \"id\" DESC"
    return ""


def _cell(val: Any) -> Any:
    """A cell; text that holds a JSON object or list is parsed."""
    if isinstance(val, str) and (
        (val.startswith("{") and val.endswith("}")) or (val.startswith("[") and val.endswith("]"))
    ):
        try:
            return json.loads(val)
        except json.JSONDecodeError:
            pass  # looks like JSON but is not: shown as the text it is
    return val


@router.get("/query", summary="Query table data with pagination and search")
async def query_table(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("database:read"))],
    q: Annotated[TableQuery, Depends()],
) -> dict[str, Any]:
    """Query rows from a table with pagination, column search, and JSON parsing."""
    db, table, limit, offset, search = q.db, q.table, q.limit, q.offset, q.search
    order_by, order_dir = q.order_by, q.order_dir
    db_path = _get_db_path(db)
    if not db_path.exists():
        raise HTTPException(status_code=404, detail=f"Database '{db}' file not found")

    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    # Validate table exists
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?;", (table,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail=f"Table '{table}' does not exist in database '{db}'")

    # Get column metadata
    cursor.execute(f"PRAGMA table_info('{table}');")
    cols_meta = cursor.fetchall()
    valid_cols = [c["name"] for c in cols_meta]

    where_sql, params = _search_clause(search, valid_cols)
    cursor.execute(f"SELECT COUNT(*) AS total FROM \"{table}\" {where_sql};", params)
    total = cursor.fetchone()["total"]

    order_sql = _order_clause(order_by, order_dir, valid_cols)
    query_sql = f"SELECT * FROM \"{table}\" {where_sql} {order_sql} LIMIT ? OFFSET ?;"
    cursor.execute(query_sql, params + [limit, offset])
    items = [{col: _cell(r[col]) for col in valid_cols} for r in cursor.fetchall()]
    conn.close()

    return {
        "db": db,
        "table": table,
        "columns": valid_cols,
        "rows": items,
        "total": total,
        "limit": limit,
        "offset": offset,
    }
