"""Master data of Settings: processes, parts, lines, teams, EM Nos (docs/data-grid-plan.md, section 5).

Reading: any signed-in user. Saving: by the permission of each kind, in batches (``POST .../bulk``):
rows to add or change and keys to delete, all or nothing. A rejected batch answers 422
``MASTER_DATA_INVALID`` with ``errors: [{key, field, code, message}]``. Budget Team of teams, parts
and units: ``master.budget.edit`` (``PUT .../{key}/budget``). The organisation pasted from EMS
replaces the stored one through ``POST /org/import`` (``org_import``, ``master.org.import``).
"""

from __future__ import annotations

from dataclasses import asdict, replace
from typing import Annotated, Any, Generic, TypeVar

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import master_data as svc
from procurement_api import org_import as org
from procurement_api import org_import_apply as org_apply
from procurement_api import scopes
from procurement_api.api.auth import CurrentUser, allowed, require
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.directory import EmsDepartment, OpsflowDirectory
from procurement_api.errors import AppError
from procurement_api.models import UserSession
from procurement_api.requisitions import Actor

router = APIRouter(prefix="/api/v1/master", tags=["Master data"])
Db = Annotated[AsyncSession, Depends(get_session)]

MAX_BATCH = 10_000
Codes = list[str] | str


class _Row(BaseModel):
    #: ``updated_at`` of the row as it was read; another value means someone changed it since.
    updated_at: str | None = None


DERIVED = "Derived from the units' processes on every save: what is sent here is ignored"


class _Budget(_Row):
    budget_code: str | None = Field(None, max_length=50,
                                    description="Budget Team code; left out keeps it (master.budget.edit)")
    budget_name: str | None = Field(None, max_length=300, description="Budget Team name; as budget_code")


class ProcessIn(_Row):
    code: str = Field(..., max_length=20)
    name: str = Field("", max_length=200)
    sort_order: int = 0
    active: bool = True
    note: str = Field("", max_length=1000)


class PartIn(_Budget):
    code: str = Field(..., max_length=50, description="EMS department code, or a code typed in")
    name: str = Field("", max_length=200, description="Short name used in the app")
    department: str = Field("", max_length=300, description="Full EMS department name")
    department_id: str = Field("", max_length=50)
    team: str = Field("", max_length=50, description="Id of the team the part belongs to")
    processes: Codes = Field(default_factory=list, description=DERIVED)
    lead_employee_id: str = Field("", max_length=50, description="Leader of the department (employee number)")
    active: bool = True
    note: str = Field("", max_length=1000)


class UnitIn(_Budget):
    code: str = Field(..., max_length=50, description="EMS department code, or a code typed in")
    name: str = Field("", max_length=200, description="Short name used in the app")
    department: str = Field("", max_length=300, description="Full EMS department name")
    department_id: str = Field("", max_length=50)
    part: str = Field("", max_length=50, description="Code of the part the unit belongs to")
    processes: Codes = Field(default_factory=list, description='Process codes: list, or "PA, PB"')
    lead_employee_id: str = Field("", max_length=50, description="Leader of the department (employee number)")
    active: bool = True
    note: str = Field("", max_length=1000)


class LineIn(_Row):
    id: str = Field(..., max_length=50, description='"#" + floor + line number on two digits, e.g. "#201"')
    factory_id: str = Field("", max_length=20)
    floor: str = Field("", max_length=50)
    processes: Codes = Field(default_factory=list, description='list, or "PA, PB"')
    models: list[str] | str = Field(default_factory=list, description='Models made on the line: list, or "A1, A2"')
    active: bool = True
    note: str = Field("", max_length=1000)


class DepartmentIn(_Row):
    code: str = Field(..., max_length=50)
    name: str = Field("", max_length=200)
    kind: str = Field("TECH", max_length=20, description="TECH or SUPPORT")
    active: bool = True
    note: str = Field("", max_length=1000)


class TeamIn(_Budget):
    id: str = Field("", max_length=50, description="Empty for a new team: the code is used")
    code: str = Field(..., max_length=50)
    name: str = Field("", max_length=200)
    lead_name: str = Field("", max_length=200)
    lead_employee_id: str = Field("", max_length=50)
    processes: Codes = Field(default_factory=list, description=DERIVED)
    lines: Codes = Field(default_factory=list)
    location: str = Field("", max_length=200)
    active: bool = True
    department: str = Field("", max_length=300, description="Full EMS department name")
    department_code: str = Field("", max_length=50)
    dept_code: str = Field("", max_length=50, description="Department (code) the team belongs to")


FROM_CODE = "Derived from the EM No code on every save: what is sent here is ignored"


class EmNoIn(_Row):
    em_no: str = Field(..., max_length=50, description="14 characters, e.g. HWBMTL21EC0101")
    factory: str = Field("", max_length=200, description=FROM_CODE)
    group_line: str = Field("", max_length=20, description=FROM_CODE)
    floor: str = Field("", max_length=50, description=FROM_CODE)
    line: str = Field("", max_length=50, description=FROM_CODE + ' (e.g. "#201")')
    shop: str = Field("", max_length=50, description=FROM_CODE + " (character 3)")
    process: str = Field("", max_length=20, description="Process code; the line must run it")
    machine: str = Field("", max_length=200)
    unit: str = Field("", max_length=200)
    assembly: str = Field("", max_length=200)
    element: str = Field("", max_length=300)
    maker: str = Field("", max_length=200)
    team: str = Field("", max_length=50, description="Id of the team the machine belongs to (required)")
    budget_code: str | None = Field(None, max_length=50, description=(
        "Budget Team code; empty: the team's; left out: the stored one (the team's for a new row or "
        "another team). Another value needs master.budget.edit"))
    budget_name: str | None = Field(None, max_length=300, description="Budget Team name; as budget_code")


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


async def _limits(change: svc.BatchChange, kind_name: str, actor: Actor, db: AsyncSession) -> svc.BatchChange:
    """What the actor may change in a batch: Budget Team, their department's or their teams' rows."""
    permission = EDIT_PERMISSION[kind_name]
    change = replace(change, budget_edit=actor.can("master.budget.edit"))
    if kind_name == "em-nos":
        return replace(change, teams=(await scopes.reach(db, actor, permission, wide=True)).teams)
    if kind_name != "units" and actor.scoped and actor.scope(permission) == "DEPT":
        return replace(change, dept=actor.dept_code)
    return change


def _routes(kind_name: str, row_model: type[_Row]) -> None:
    kind = svc.KINDS[kind_name]
    batch_model = BatchIn[row_model]  # type: ignore[valid-type]

    async def list_items(_user: CurrentUser, db: Db) -> RowsOut:
        return RowsOut(items=await svc.list_rows(db, kind))

    async def save(body: Any, request: Request, db: Db, user: UserSession) -> BatchOut:
        change = svc.BatchChange([r.model_dump() for r in body.upserts], body.deletes)
        if kind_name in svc.ORG_KINDS or kind_name == "em-nos":
            change = await _limits(change, kind_name, await current_actor(request, db, user), db)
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


class BudgetIn(BaseModel):
    budget_code: str = Field("", max_length=50, description="Budget Team code (EMS department code)")
    budget_name: str = Field("", max_length=300, description="Budget Team name")


def _budget_route(kind_name: str) -> None:
    kind = svc.KINDS[kind_name]

    async def set_budget(key: str, body: BudgetIn, db: Db, user: BudgetEditor) -> dict[str, Any]:
        return await svc.set_budget(db, kind, key, body.model_dump(), user.sso_id)

    router.add_api_route(f"/{kind_name}/{{key}}/budget", set_budget, methods=["PUT"],
                         response_model=dict[str, Any], summary=f"Change the Budget Team of a {kind.label}",
                         name=f"budget_{kind.model.__tablename__}",
                         responses={403: {"description": "PERMISSION_DENIED"}, 404: {"description": "NOT_FOUND"}})


BudgetEditor = Annotated[UserSession, require("master.budget.edit")]

_routes("departments", DepartmentIn)
_routes("processes", ProcessIn)
_routes("parts", PartIn)
_routes("units", UnitIn)
_routes("lines", LineIn)
_routes("teams", TeamIn)
_routes("em-nos", EmNoIn)
for _kind in svc.ORG_KINDS:
    _budget_route(_kind)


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


OrgImporter = Annotated[UserSession, require("master.org.import")]
MAX_ORG_ROWS = 5000


class OrgRowIn(BaseModel):
    department: str = Field("", max_length=300, description="EMS department name (exact)")
    team: str = Field("", max_length=300, description="EMS name of the team (exact)")
    part: str = Field("", max_length=300, description="EMS name of the part (exact)")
    unit: str = Field("", max_length=300, description="EMS name of the unit (exact)")
    process: str = Field("", max_length=50, description="Process code, typed")
    budget_team: str = Field("", max_length=300, description="Budget Team name")


class OrgImportIn(BaseModel):
    rows: list[OrgRowIn] = Field(..., max_length=MAX_ORG_ROWS)


class IssueOut(BaseModel):
    code: str
    field: str | None
    message: str


class RowReportOut(BaseModel):
    row: int
    errors: list[IssueOut]
    warnings: list[IssueOut]


class OrgUnitOut(BaseModel):
    code: str
    name: str
    ems_parent: str
    processes: list[str]
    budget_code: str
    budget_name: str
    ems_budget_code: str
    ems_budget_name: str


class OrgPartOut(BaseModel):
    code: str
    name: str
    ems_parent: str
    budget_code: str
    budget_name: str
    ems_budget_code: str
    ems_budget_name: str
    units: list[OrgUnitOut]


class OrgTeamOut(BaseModel):
    code: str
    #: Id the team is stored under (an existing team keeps its id).
    id: str
    name: str
    budget_code: str
    budget_name: str
    ems_budget_code: str
    ems_budget_name: str
    parts: list[OrgPartOut]


class OrgDepartmentOut(BaseModel):
    code: str
    name: str
    teams: list[OrgTeamOut]


class KindChangesOut(BaseModel):
    added: list[str]
    changed: list[str]
    removed: list[str]


class InUseOut(BaseModel):
    kind: str
    key: str
    name: str
    used_by: list[str]


class OrgImportOut(BaseModel):
    dry_run: bool
    #: True when the organisation was replaced (dry_run=false and no problem).
    applied: bool
    departments: list[OrgDepartmentOut]
    #: Teams whose department is not in EMS (or was left empty).
    teams_without_department: list[OrgTeamOut]
    rows: list[RowReportOut]
    #: Keys per kind (departments, teams, parts, units, processes).
    changes: dict[str, KindChangesOut]
    #: Totals of ``changes``: added, changed, removed.
    counts: dict[str, int]
    #: Entries that would disappear while still used: they block the import.
    in_use: list[InUseOut]


def _budget_fields(e: org.Entry) -> dict[str, str]:
    return {"budget_code": e.budget_code, "budget_name": e.budget_name,
            "ems_budget_code": e.ems_budget_code, "ems_budget_name": e.ems_budget_name}


def _team_out(pv: org_apply.Preview, code: str) -> OrgTeamOut:
    plan, team = pv.plan, pv.plan.teams[code]
    parts = [OrgPartOut(code=p.code, name=p.name, ems_parent=p.ems_parent, **_budget_fields(p), units=[
        OrgUnitOut(code=u.code, name=u.name, ems_parent=u.ems_parent, processes=u.processes, **_budget_fields(u))
        for u in plan.units.values() if u.parent == p.code
    ]) for p in plan.parts.values() if p.parent == code]
    return OrgTeamOut(code=code, id=pv.team_ids[code], name=team.name, **_budget_fields(team), parts=parts)


def _import_out(pv: org_apply.Preview, dry_run: bool) -> OrgImportOut:
    plan = pv.plan
    return OrgImportOut(
        dry_run=dry_run, applied=not dry_run,
        departments=[OrgDepartmentOut(code=d.code, name=d.name, teams=[
            _team_out(pv, t.code) for t in plan.teams.values() if t.parent == d.code
        ]) for d in plan.departments.values()],
        teams_without_department=[_team_out(pv, t.code) for t in plan.teams.values() if not t.parent],
        rows=[RowReportOut.model_validate(asdict(r)) for r in plan.rows],
        changes={k: KindChangesOut.model_validate(asdict(c)) for k, c in pv.changes.items()},
        counts=pv.counts(),
        in_use=[InUseOut.model_validate(asdict(u)) for u in pv.in_use],
    )


@router.post(
    "/org/import", response_model=OrgImportOut,
    summary="Replace the organisation (Department, Team, Part, Unit, Process) from a pasted table",
    responses={409: {"description": "ORG_IMPORT_IN_USE: entries that would disappear are still used"},
               422: {"description": "ORG_IMPORT_INVALID: rows with errors"},
               502: {"description": "OPSFLOW_* or an EMS error"},
               504: {"description": "DIRECTORY_SEARCH_TIMEOUT"}},
)
async def import_org(
    request: Request, body: OrgImportIn, user: OrgImporter, db: Db,
    dry_run: Annotated[bool, Query(description="true: only the preview; false: replace")] = True,
) -> OrgImportOut:
    directory: OpsflowDirectory = request.app.state.directory
    rows = org.clean_rows(org.OrgRow(**r.model_dump()) for r in body.rows)

    async def search(name: str) -> list[EmsDepartment]:
        return await directory.search_departments(department=name)

    found = await org.look_up(org.names_to_look_up(rows), search)
    pv = await org_apply.preview(db, org.build_plan(rows, found))
    if not dry_run:
        await org_apply.apply(db, pv, user.sso_id)
    return _import_out(pv, dry_run)
