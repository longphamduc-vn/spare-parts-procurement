"""Master data of Settings (design v7): processes, equipment (EM Nos), lines and their models.

Reading: any signed-in user. Saving: by the permission of each kind, in batches (``POST .../bulk``):
rows to add or change and keys to delete, all or nothing. A rejected batch answers 422
``MASTER_DATA_INVALID`` with ``errors: [{key, field, code, message}]``.

The lines are read from the equipment (``GET /lines``); their models are rows of
``/production-models``. The organisation is ``/api/v1/org``. ``GET /departments|teams|parts|units`` still answer in the
old shape, built from the tree (``org_compat``), for the screens not moved to the tree yet.
"""

from __future__ import annotations

from dataclasses import asdict, replace
from datetime import datetime
from typing import Annotated, Any, Generic, TypeVar

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import equipment_lines, org_compat, production_models, scopes
from procurement_api import master_data as svc
from procurement_api.api.auth import CurrentUser, allowed, require
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.directory import OpsflowDirectory
from procurement_api.errors import AppError
from procurement_api.models import UserSession
from procurement_api.requisitions import Actor

router = APIRouter(prefix="/api/v1/master", tags=["Master data"])
Db = Annotated[AsyncSession, Depends(get_session)]

MAX_BATCH = 10_000


class _Row(BaseModel):
    #: ``updated_at`` of the row as it was read; another value means someone changed it since.
    updated_at: str | None = None


class ProcessIn(_Row):
    code: str = Field(..., max_length=20)
    name: str = Field("", max_length=200)
    is_active: bool = True
    note: str = Field("", max_length=1000)


class EquipmentIn(_Row):
    em_no: str = Field(..., max_length=50, description="14 characters, e.g. HWBMTL21EC0101; the line is read from it")
    process_code: str = Field("", max_length=20, description="Process code")
    team_code: str = Field("", max_length=50, description="Code of the TEAM node the machine belongs to (required)")
    machine: str = Field("", max_length=200)
    unit: str = Field("", max_length=200)
    assembly: str = Field("", max_length=200)
    element: str = Field("", max_length=300)
    maker: str = Field("", max_length=200)


RowT = TypeVar("RowT", bound=_Row)


class BatchIn(BaseModel, Generic[RowT]):
    upserts: list[RowT] = Field(default_factory=list, max_length=MAX_BATCH)
    deletes: list[str] = Field(default_factory=list, max_length=MAX_BATCH)


class BatchOut(BaseModel):
    created: list[str]
    updated: list[str]
    deleted: list[str]


class RowsOut(BaseModel):
    items: list[dict[str, Any]]


# Who saves each kind (docs/plans/permissions-plan.md): processes and line models ADMIN; equipment
# LEC and Engineers.
EDIT_PERMISSION = {
    "processes": "master.process_line.edit",
    "equipment": "master.emno.edit",
}
LINE_MODELS_PERMISSION = "master.process_line.edit"


async def _limits(change: svc.BatchChange, actor: Actor, db: AsyncSession) -> svc.BatchChange:
    """The teams whose machines the actor may change."""
    return replace(change, teams=(await scopes.reach(db, actor, EDIT_PERMISSION["equipment"], wide=True)).teams)


def _routes(kind_name: str, row_model: type[_Row]) -> None:
    kind = svc.KINDS[kind_name]
    batch_model = BatchIn[row_model]  # type: ignore[valid-type]

    async def list_items(_user: CurrentUser, db: Db) -> RowsOut:
        return RowsOut(items=await svc.list_rows(db, kind))

    async def save(body: Any, request: Request, db: Db, user: UserSession) -> BatchOut:
        change = svc.BatchChange([r.model_dump() for r in body.upserts], body.deletes)
        if kind_name == "equipment":
            change = await _limits(change, await current_actor(request, db, user), db)
        result = await svc.apply_batch(db, kind, change, user.employee_number or user.sso_id)
        return BatchOut(created=result.created, updated=result.updated, deleted=result.deleted)

    # Annotations are strings here (``from __future__``): give FastAPI the real body model.
    save.__annotations__["body"] = batch_model
    save.__annotations__["user"] = allowed(EDIT_PERMISSION[kind_name])

    router.add_api_route(f"/{kind_name}", list_items, methods=["GET"], response_model=RowsOut,
                         summary=f"Every {kind.label}", name=f"list_{kind.model.__tablename__}")
    router.add_api_route(f"/{kind_name}/bulk", save, methods=["POST"], response_model=BatchOut,
                         summary=f"Save {kind.label} rows (add, change, delete; all or nothing)",
                         name=f"save_{kind.model.__tablename__}")


_routes("processes", ProcessIn)
_routes("equipment", EquipmentIn)


class LineOut(BaseModel):
    #: "#" + floor + line number, e.g. "#201" (read from the EM No codes).
    id: str
    factory_id: str
    floor: str
    #: Processes and teams of the machines on the line.
    processes: list[str]
    teams: list[str]
    #: Machines on the line.
    equipment: int
    #: Models made on the line (production_model).
    models: list[str]


class LineList(BaseModel):
    items: list[LineOut]


@router.get("/lines", response_model=LineList, summary="Every line of the equipment, with its processes, teams and models")
async def list_lines(_user: CurrentUser, db: Db) -> LineList:
    return LineList(items=[LineOut(**asdict(x)) for x in await equipment_lines.list_lines(db)])


class ProductionModelOut(BaseModel):
    line_id: str
    process_code: str
    model_code: str
    #: Has a production plan.
    is_planned: bool
    updated_by: str
    updated_at: datetime


class ProductionModelList(BaseModel):
    items: list[ProductionModelOut]


class ProductionModelIn(BaseModel):
    line_id: str = Field(..., max_length=50)
    process_code: str = Field(..., max_length=20)
    model_code: str = Field(..., max_length=production_models.MODEL_MAX)
    is_planned: bool = True


class ProductionModelBatchIn(BaseModel):
    upserts: list[ProductionModelIn] = Field(default_factory=list, max_length=MAX_BATCH)
    #: Keys as ``line|process|model``.
    deletes: list[str] = Field(default_factory=list, max_length=MAX_BATCH)


@router.get("/production-models", response_model=ProductionModelList, summary="Every production model (line, process, model, planned)")
async def list_production_models(_user: CurrentUser, db: Db) -> ProductionModelList:
    rows = await production_models.list_models(db)
    return ProductionModelList(items=[
        ProductionModelOut(line_id=m.line_id, process_code=m.process_code, model_code=m.model_code,
                           is_planned=m.is_planned, updated_by=m.updated_by, updated_at=m.updated_at)
        for m in rows
    ])


@router.post("/production-models/bulk", status_code=204,
             summary="Add, change (planned) and delete production models, all or nothing",
             responses={422: {"description": "MODELS_INVALID with errors [{key, field, code, message}]"}})
async def save_production_models(body: ProductionModelBatchIn, db: Db,
                                 user: Annotated[UserSession, require(LINE_MODELS_PERMISSION)]) -> None:
    upserts = [
        production_models.ModelData(
            production_models.ModelKey(r.line_id.strip(), r.process_code.strip().upper(), r.model_code.strip()), r.is_planned)
        for r in body.upserts
    ]
    deletes = [production_models.ModelKey.parse(k) for k in body.deletes]
    await production_models.save_batch(db, upserts, deletes, user.employee_number or user.sso_id)


def _compat_route(kind_name: str) -> None:
    async def list_items(_user: CurrentUser, db: Db) -> RowsOut:
        return RowsOut(items=await org_compat.rows(db, kind_name))

    router.add_api_route(f"/{kind_name}", list_items, methods=["GET"], response_model=RowsOut,
                         summary=f"Every {kind_name[:-1]} in the old shape, built from /api/v1/org",
                         name=f"list_{kind_name}_compat")


for _kind in org_compat.KINDS:
    _compat_route(_kind)


OrgEditor = Annotated[UserSession, require("master.org.edit", "master.department.edit")]


class DepartmentSearchIn(BaseModel):
    department: str = Field("", max_length=200, description="Part of a department name, 3+ characters")
    department_code: str = Field("", max_length=50, description="Department code, 3+ characters")


class EmsDepartmentOut(BaseModel):
    department_code: str
    name: str
    department_id: str
    budget_code: str
    budget_name: str
    enabled_flag: str
    hr_enabled_flag: str


class DepartmentSearchOut(BaseModel):
    departments: list[EmsDepartmentOut]


@router.post(
    "/departments/ems/search", response_model=DepartmentSearchOut,
    summary="Search the EMS department list (parts and units), through ops-workflow",
    responses={422: {"description": "SEARCH_CRITERIA_REQUIRED"},
               502: {"description": "OPSFLOW_* or an EMS error"},
               504: {"description": "DIRECTORY_SEARCH_TIMEOUT"}},
)
async def search_departments(
    request: Request, body: DepartmentSearchIn,
    _user: OrgEditor,
) -> DepartmentSearchOut:
    dept = body.department.strip()
    dept_code = body.department_code.strip()
    if len(dept.strip("% ")) < 3 and len(dept_code.strip("% ")) < 3:
        raise AppError("Give at least 3 characters of department or department_code.",
                       code="SEARCH_CRITERIA_REQUIRED", status_code=422)
    directory: OpsflowDirectory = request.app.state.directory
    found = await directory.search_departments(department=dept, department_code=dept_code)
    return DepartmentSearchOut(departments=[EmsDepartmentOut(**d.__dict__) for d in found])
