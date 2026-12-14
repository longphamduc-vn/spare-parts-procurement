"""Master data of Settings: processes, parts, lines, teams, EM Nos (docs/data-grid-plan.md, section 5).

Reading: any signed-in user. Saving: role ADMIN, in batches (``POST .../bulk``): rows to add or
change and keys to delete, all or nothing. A rejected batch answers 422
``MASTER_DATA_INVALID`` with ``errors: [{key, field, code, message}]``.
"""

from __future__ import annotations

from typing import Annotated, Any, Generic, TypeVar

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import master_data as svc
from procurement_api.api.auth import CurrentUser, allowed, require
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.directory import OpsflowDirectory
from procurement_api.errors import AppError
from procurement_api.models import UserSession

router = APIRouter(prefix="/api/v1/master", tags=["Master data"])
Db = Annotated[AsyncSession, Depends(get_session)]

MAX_BATCH = 10_000
Codes = list[str] | str


class _Row(BaseModel):
    #: ``updated_at`` of the row as it was read; another value means someone changed it since.
    updated_at: str | None = None


class ProcessIn(_Row):
    code: str = Field(..., max_length=20)
    name: str = Field("", max_length=200)
    sort_order: int = 0
    active: bool = True
    note: str = Field("", max_length=1000)


class PartIn(_Row):
    code: str = Field(..., max_length=50, description="EMS department code, or a code typed in")
    name: str = Field("", max_length=200, description="Short name used in the app")
    department: str = Field("", max_length=300, description="Full EMS department name")
    department_id: str = Field("", max_length=50)
    team: str = Field("", max_length=50, description="Id of the team the part belongs to")
    processes: Codes = Field(default_factory=list)
    lead_employee_id: str = Field("", max_length=50, description="Leader of the department (employee number)")
    active: bool = True
    note: str = Field("", max_length=1000)


class UnitIn(_Row):
    code: str = Field(..., max_length=50, description="EMS department code, or a code typed in")
    name: str = Field("", max_length=200, description="Short name used in the app")
    department: str = Field("", max_length=300, description="Full EMS department name")
    department_id: str = Field("", max_length=50)
    part: str = Field("", max_length=50, description="Code of the part the unit belongs to")
    lead_employee_id: str = Field("", max_length=50, description="Leader of the department (employee number)")
    active: bool = True
    note: str = Field("", max_length=1000)


class LineIn(_Row):
    id: str = Field(..., max_length=50, description='e.g. "Line #201"')
    factory_id: str = Field("", max_length=20)
    floor: str = Field("", max_length=50)
    processes: Codes = Field(default_factory=list, description='list, or "PA, PB"')
    active: bool = True
    note: str = Field("", max_length=1000)


class DepartmentIn(_Row):
    code: str = Field(..., max_length=50)
    name: str = Field("", max_length=200)
    kind: str = Field("TECH", max_length=20, description="TECH or SUPPORT")
    active: bool = True
    note: str = Field("", max_length=1000)


class TeamIn(_Row):
    id: str = Field("", max_length=50, description="Empty for a new team: the code is used")
    code: str = Field(..., max_length=50)
    name: str = Field("", max_length=200)
    lead_name: str = Field("", max_length=200)
    lead_employee_id: str = Field("", max_length=50)
    processes: Codes = Field(default_factory=list)
    lines: Codes = Field(default_factory=list)
    location: str = Field("", max_length=200)
    active: bool = True
    department: str = Field("", max_length=300, description="Full EMS department name")
    department_code: str = Field("", max_length=50)
    dept_code: str = Field("", max_length=50, description="Department (code) the team belongs to")


class EmNoIn(_Row):
    em_no: str = Field(..., max_length=50)
    factory: str = Field("", max_length=200)
    factory_id: str = Field("", max_length=20)
    line: str = Field("", max_length=50)
    line_hex: str = Field("", max_length=10)
    model_product: str = Field("", max_length=200)
    process: str = Field("", max_length=20)
    machine: str = Field("", max_length=200)
    unit: str = Field("", max_length=200)
    assembly: str = Field("", max_length=200)
    element: str = Field("", max_length=300)
    maker: str = Field("", max_length=200)
    floor: str = Field("", max_length=50)
    shop: str = Field("", max_length=50)
    status: str = Field("ACTIVE", max_length=30)
    criticality: str = Field("STANDARD", max_length=20)
    notes: str = Field("", max_length=1000)
    extra: dict[str, Any] = Field(default_factory=dict)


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


# Who saves each kind (docs/plans/permissions-plan.md): processes and lines ADMIN; the
# department's organisation (teams, parts, units) LEC; EM Nos LEC and Engineers.
EDIT_PERMISSION = {
    "departments": "master.department.edit",
    "processes": "master.process_line.edit",
    "lines": "master.process_line.edit",
    "teams": "master.org.edit",
    "parts": "master.org.edit",
    "units": "master.org.edit",
    "em-nos": "master.emno.edit",
}


def _routes(kind_name: str, row_model: type[_Row]) -> None:
    kind = svc.KINDS[kind_name]
    batch_model = BatchIn[row_model]  # type: ignore[valid-type]

    async def list_items(_user: CurrentUser, db: Db) -> RowsOut:
        return RowsOut(items=await svc.list_rows(db, kind))

    async def save(body: Any, request: Request, db: Db, user: UserSession) -> BatchOut:
        dept: str | None = None
        if kind_name in ("teams", "parts"):
            actor = await current_actor(request, db, user)
            if actor.scoped and actor.scope(EDIT_PERMISSION[kind_name]) == "DEPT":
                dept = actor.dept_code
        change = svc.BatchChange([r.model_dump() for r in body.upserts], body.deletes, dept)
        result = await svc.apply_batch(db, kind, change, user.sso_id)
        return BatchOut(created=result.created, updated=result.updated, deleted=result.deleted)

    # Annotations are strings here (``from __future__``): give FastAPI the real body model.
    save.__annotations__["body"] = batch_model
    save.__annotations__["user"] = allowed(EDIT_PERMISSION[kind_name])

    router.add_api_route(f"/{kind_name}", list_items, methods=["GET"], response_model=RowsOut,
                         summary=f"Every {kind.label}", name=f"list_{kind.model.__tablename__}")
    router.add_api_route(f"/{kind_name}/bulk", save, methods=["POST"], response_model=BatchOut,
                         summary=f"Save {kind.label} rows (add, change, delete; all or nothing)",
                         name=f"save_{kind.model.__tablename__}")


_routes("departments", DepartmentIn)
_routes("processes", ProcessIn)
_routes("parts", PartIn)
_routes("units", UnitIn)
_routes("lines", LineIn)
_routes("teams", TeamIn)
_routes("em-nos", EmNoIn)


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
