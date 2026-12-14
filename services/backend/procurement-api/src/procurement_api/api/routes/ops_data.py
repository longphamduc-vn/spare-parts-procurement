"""Operations area: connector health (``ops.read``) and the database view (``ops.database``).

Connector health is checked here (``procurement_api.ops_connectors``), not in the browser. The
database view reads ops-workflow's read-only database routes with procurement-api's ops key.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import TypeAdapter

from procurement_api.api.auth import require
from procurement_api.api.routes.ops import ERRORS, OpsReader, console
from procurement_api.models import UserSession
from procurement_api.ops_connectors import ConnectorChecker
from procurement_api.ops_models import ConnectorHealth, DatabaseRows, DatabaseTable

router = APIRouter(prefix="/api/v1/ops", tags=["Operations"])

OpsDatabaseReader = Annotated[UserSession, require("ops.database")]
# Table and column names go into the engine's SQL (quoted there): letters, digits, underscores.
SqlName = Annotated[str, Query(pattern=r"^[A-Za-z0-9_]{1,64}$")]
MAX_ROWS = 200
MAX_SEARCH = 100

_tables = TypeAdapter(list[DatabaseTable])


@router.get("/connectors/health", summary="Can procurement-api reach its systems",
            response_model=list[ConnectorHealth], responses=ERRORS)
async def connectors_health(request: Request, _user: OpsReader) -> list[ConnectorHealth]:
    checker: ConnectorChecker = request.app.state.ops_connectors
    return await checker.check()


@router.get("/database/tables", summary="Tables of the engine and simulator databases",
            response_model=list[DatabaseTable], responses=ERRORS)
async def database_tables(request: Request, _user: OpsDatabaseReader) -> list[DatabaseTable]:
    return _tables.validate_python(await console(request).get_json("/database/tables", "ops_db_tables"))


@dataclass(kw_only=True)
class TableQuery:
    """One page of a table: search, sort and paging run in the engine."""

    table: SqlName
    db: Literal["opsflow", "ems_sim"] = "opsflow"
    limit: Annotated[int, Query(ge=1, le=MAX_ROWS)] = 25
    offset: Annotated[int, Query(ge=0)] = 0
    search: Annotated[str | None, Query(max_length=MAX_SEARCH)] = None
    order_by: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9_]{1,64}$")] = None
    order_dir: Literal["asc", "desc"] = "desc"


@router.get("/database/query", summary="One page of a table", response_model=DatabaseRows,
            responses=ERRORS)
async def database_query(
    request: Request, _user: OpsDatabaseReader, q: Annotated[TableQuery, Depends()]
) -> DatabaseRows:
    body = await console(request).get_json("/database/query", "ops_db_query", asdict(q))
    return DatabaseRows.model_validate(body)
