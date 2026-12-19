"""People of the procurement workflow (Settings > People), loaded from EMS or entered by hand.

Reading: any signed-in user. Changes, EMS search and load: ``personnel.edit``. A person's ``role``
is their app role (design v7 ``person``), granted here or with ``/api/v1/users``.

The EMS directory is read through ops-workflow (``directory``): a search runs the workflow
employee-directory-search, a refresh reads the ems_employees dataset. procurement-api never
calls EMS for it.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import personnel as svc
from procurement_api import personnel_save
from procurement_api.api.auth import CurrentUser, PersonnelEditor
from procurement_api.auth import permissions as perms
from procurement_api.auth.roles import is_super_admin, normalize, role_info
from procurement_api.auth.sessions import as_utc
from procurement_api.db import get_session
from procurement_api.directory import EmployeeSearch, EmsEmployee, OpsflowDirectory
from procurement_api.errors import AppError, ForbiddenError
from procurement_api.models import Person, UserSession
from procurement_api.models.person import CONTACT_DUTIES
from procurement_api.org_tree import load as load_org
from procurement_api.person_data import all_duties, all_processes, org_for, place_of
from procurement_api.personnel import REQUESTOR
from procurement_api.settings import ROLES, Settings

router = APIRouter(prefix="/api/v1/personnel", tags=["Personnel"])

EmployeeNoPath = Annotated[str, Path(max_length=50, description="EMS employee number")]
Db = Annotated[AsyncSession, Depends(get_session)]


ROLE_DOC = "App role: " + ", ".join(ROLES)


class PersonFields(BaseModel):
    sso_id: str | None = Field(None, max_length=100, description="Login name (EMS ssoId)")
    name: str = Field(..., max_length=200)
    email: str = Field("", max_length=200)
    phone: str = Field("", max_length=100)
    job_title: str = Field("", max_length=100)
    ems_dept_code: str = Field("", max_length=50)
    role: str = Field(REQUESTOR, description=ROLE_DOC)
    is_lead: bool = False
    process: str = Field("", max_length=50, description="Default process: one of processes")
    processes: list[str] | None = Field(None, max_length=100,
                                        description="Processes of the person; left out keeps them")
    team: str = Field("", max_length=50, description="TEAM node code; \"\" = not placed")
    part: str = Field("", max_length=50, description="PART node code of the team; \"\" = the whole team")
    note: str = Field("", max_length=1000)
    is_active: bool = True


class PersonIn(PersonFields):
    employee_no: str = Field(..., max_length=50)


class PersonPatch(BaseModel):
    sso_id: str | None = Field(None, max_length=100)
    name: str | None = Field(None, max_length=200)
    email: str | None = Field(None, max_length=200)
    phone: str | None = Field(None, max_length=100)
    job_title: str | None = Field(None, max_length=100)
    ems_dept_code: str | None = Field(None, max_length=50)
    role: str | None = None
    is_lead: bool | None = None
    process: str | None = Field(None, max_length=50)
    processes: list[str] | None = Field(None, max_length=100)
    #: Team and part change together: give both ("" part = the whole team).
    team: str | None = Field(None, max_length=50)
    part: str | None = Field(None, max_length=50)
    note: str | None = Field(None, max_length=1000)
    is_active: bool | None = None


class PersonOut(BaseModel):
    employee_no: str
    sso_id: str | None
    name: str
    email: str
    phone: str
    job_title: str
    ems_dept_code: str
    ems_user_id: str
    ems_person_id: str
    #: The node the person sits on; team and part follow from it.
    org_code: str | None
    team: str
    part: str
    #: The role as stored; ``app_role`` is the one that applies (default role when not granted).
    role: str
    is_lead: bool
    #: Default process ("" = none), one of processes.
    process: str
    processes: list[str]
    #: Purchase-side tasks (PersonnelList.duties lists them).
    duties: list[str]
    contact_cc: str
    note: str
    is_active: bool
    source: str
    ems_synced_at: datetime | None
    created_at: datetime
    updated_at: datetime
    app_role: str | None
    is_super_admin: bool
    #: False: the default role (nobody granted one).
    app_role_granted: bool
    last_login_at: datetime | None


class PersonnelList(BaseModel):
    roles: list[str]
    #: The purchase-side functions and their tasks.
    duties: dict[str, list[str]]
    personnel: list[PersonOut]


class BulkIn(BaseModel):
    items: list[PersonIn] = Field(..., max_length=5000)
    #: Also update the people already in the list (default: add only the new ones).
    overwrite: bool = False


class UpsertOut(BaseModel):
    created: list[str]
    updated: list[str]
    skipped: list[str]


class BatchPersonIn(BaseModel):
    """A person of a batch: workflow fields; a new person also its name, login and EMS fields."""

    employee_no: str = Field(..., max_length=50)
    team: str = Field("", max_length=50, description="TEAM node code; \"\" = not placed")
    part: str = Field("", max_length=50, description="PART node code of the team; \"\" = the whole team")
    role: str = Field(REQUESTOR, description=ROLE_DOC)
    is_lead: bool = False
    processes: list[str] = Field(default_factory=list, max_length=100)
    process: str = Field("", max_length=50, description="Default process: one of processes")
    duties: list[str] = Field(default_factory=list, max_length=50, description="Duty codes (contact_duty)")
    contact_cc: str = Field("", max_length=1000, description="Extra recipients, \";\"-separated, inside the company")
    note: str = Field("", max_length=1000)
    is_active: bool = True
    #: ``updated_at`` as read (stored people); another value on the server is a conflict.
    updated_at: str | None = None
    # New people only; ignored for a stored person.
    name: str | None = Field(None, max_length=200)
    sso_id: str | None = Field(None, max_length=100)
    email: str = Field("", max_length=200)
    phone: str = Field("", max_length=100)
    job_title: str = Field("", max_length=100)
    ems_dept_code: str = Field("", max_length=50)
    ems_user_id: str = Field("", max_length=50)
    ems_person_id: str = Field("", max_length=50)
    source: str = Field("MANUAL", description="MANUAL, EMS or IMPORT")


class PersonnelBatchIn(BaseModel):
    upserts: list[BatchPersonIn] = Field(default_factory=list, max_length=5000)
    deletes: list[str] = Field(default_factory=list, max_length=5000)


class PersonnelBatchOut(BaseModel):
    created: list[str]
    updated: list[str]
    deleted: list[str]


class EmsSearchIn(BaseModel):
    employee_no: str = Field("", max_length=50)
    employee_name: str = Field("", max_length=200)
    email: str = Field("", max_length=200)
    department: str = Field("", max_length=200)
    department_code: str = Field("", max_length=50)


class EmsEmployeeModel(BaseModel):
    employee_no: str = Field(..., max_length=50)
    name: str = Field(..., max_length=200)
    email: str = Field("", max_length=200)
    phone: str = Field("", max_length=100)
    title: str = Field("", max_length=100)
    department: str = Field("", max_length=200)
    department_code: str = Field("", max_length=50)
    ems_user_id: str = Field("", max_length=50)
    ems_person_id: str = Field("", max_length=50)
    enabled_flag: str = Field("", max_length=10)
    #: Login name guessed from the e-mail.
    sso_id: str = Field("", max_length=100)


class EmsEmployeeOut(EmsEmployeeModel):
    in_list: bool


class EmsSearchOut(BaseModel):
    employees: list[EmsEmployeeOut]


class EmsImportIn(BaseModel):
    employees: list[EmsEmployeeModel] = Field(..., min_length=1, max_length=2000)
    role: str = REQUESTOR
    process: str = Field("", max_length=50)
    team: str = Field("", max_length=50)
    part: str = Field("", max_length=50)


class EmsRefreshOut(BaseModel):
    #: Department codes of the people loaded from EMS: the ones employee-directory-sync
    #: (ops-workflow) should follow.
    departments: list[str]
    updated: list[str]
    #: People loaded from EMS that are not in the directory dataset.
    not_found: list[str]
    #: When the directory dataset was last written (search or sync), None when it is empty.
    directory_synced_at: str | None = None


async def _out(db: AsyncSession, settings: Settings, rows: list[Person]) -> list[PersonOut]:
    tree = await load_org(db)
    processes = await all_processes(db)
    duties = await all_duties(db)
    out = []
    for r in rows:
        info = role_info(settings, r.sso_id, r) if r.sso_id else None
        team, part = place_of(tree, r.org_code)
        listed, default = processes.get(r.employee_no, ([], ""))
        out.append(PersonOut(
            employee_no=r.employee_no, sso_id=r.sso_id, name=r.name, email=r.email, phone=r.phone,
            job_title=r.job_title, ems_dept_code=r.ems_dept_code, ems_user_id=r.ems_user_id,
            ems_person_id=r.ems_person_id, org_code=r.org_code, team=team, part=part,
            role=r.role, is_lead=r.is_lead, process=default, processes=listed,
            duties=duties.get(r.employee_no, []), contact_cc=r.contact_cc, note=r.note,
            is_active=r.is_active, source=r.source,
            ems_synced_at=as_utc(r.ems_synced_at) if r.ems_synced_at else None,
            created_at=as_utc(r.created_at), updated_at=as_utc(r.updated_at),
            app_role=info.role if info else None,
            is_super_admin=bool(info and info.is_super_admin),
            app_role_granted=bool(info and info.granted),
            last_login_at=as_utc(r.last_login_at) if r.last_login_at else None,
        ))
    return out


def _placed(values: dict[str, Any]) -> dict[str, Any]:
    """``team`` and ``part`` of a request become the node the person sits on (``org_code``)."""
    if "team" not in values and "part" not in values:
        return values
    rest = {k: v for k, v in values.items() if k not in ("team", "part")}
    team, part = (str(values.get(k) or "").strip().upper() for k in ("team", "part"))
    return {**rest, "org_code": org_for(team, part) or ""}


def _editor(request: Request, user: UserSession) -> svc.Editor:
    return svc.Editor(by=user.employee_number or user.sso_id,
                      super_admin=is_super_admin(_settings(request), user.sso_id))


def _directory(request: Request) -> OpsflowDirectory:
    directory: OpsflowDirectory = request.app.state.directory
    return directory


def _settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


@router.get("", response_model=PersonnelList, summary="People and the app role of their login")
async def list_people(request: Request, _user: CurrentUser, db: Db) -> PersonnelList:
    rows = await svc.list_personnel(db)
    duties: dict[str, list[str]] = {}
    for code, function, _name, _mail in CONTACT_DUTIES:
        duties.setdefault(function, []).append(code)
    return PersonnelList(roles=list(ROLES), duties=duties,
                         personnel=await _out(db, _settings(request), rows))


async def _check_dept(request: Request, db: AsyncSession, user: UserSession, *teams: str | None) -> None:
    """personnel.edit with scope DEPT (the LEC): only people of teams of their department, or
    of no department yet (as for user roles). ``teams``: the person's team now and the new one."""
    from procurement_api.api.routes.requisitions import current_actor

    actor = await current_actor(request, db, user)
    if not actor.scoped or actor.scope("personnel.edit") != "DEPT":
        return
    codes = {t for t in teams if t}
    if not codes:
        return
    tree = await load_org(db)
    outside = sorted(c for c in codes if tree.dept_of(c) not in ("", actor.dept_code))
    if outside:
        raise ForbiddenError(f"Team {', '.join(outside)} is not in your department.", code="PERSONNEL_OUT_OF_SCOPE")


async def _team_of(db: AsyncSession, employee_no: str) -> str | None:
    row = await db.get(Person, svc.employee_key(employee_no))
    return (await load_org(db)).team_of(row.org_code) if row and row.org_code else None


@router.post("", response_model=PersonOut, status_code=201, summary="Add a person",
             responses={409: {"description": "EMPLOYEE_EXISTS"}})
async def create(request: Request, body: PersonIn, editor: PersonnelEditor, db: Db) -> PersonOut:
    await _check_dept(request, db, editor, body.team)
    row = await svc.create_person(db, _placed(body.model_dump()), _editor(request, editor))
    return (await _out(db, _settings(request), [row]))[0]


@router.post("/bulk", response_model=UpsertOut, summary="Add many people (Excel, browser list)")
async def bulk(request: Request, body: BulkIn, editor: PersonnelEditor, db: Db) -> UpsertOut:
    await _check_dept(request, db, editor, *(i.team for i in body.items))
    result = await svc.upsert_many(
        db, [_placed(i.model_dump()) for i in body.items], overwrite=body.overwrite, editor=_editor(request, editor)
    )
    return UpsertOut(created=result.created, updated=result.updated, skipped=result.skipped)


@router.post("/batch", response_model=PersonnelBatchOut,
             summary="Save people edited in place (add, change, delete; all or nothing)",
             responses={422: {"description": "PERSONNEL_INVALID with errors: [{key, field, code, message}]"}})
async def save_batch(request: Request, body: PersonnelBatchIn, editor: PersonnelEditor, db: Db) -> PersonnelBatchOut:
    from procurement_api.api.routes.requisitions import current_actor

    actor = await current_actor(request, db, editor)
    dept = actor.dept_code if actor.scoped and actor.scope("personnel.edit") == perms.DEPT else None
    upserts = [u.model_dump() for u in body.upserts]
    ctx = personnel_save.SaveContext(editor=_editor(request, editor), dept=dept, domains=_settings(request).mail_domains)
    return PersonnelBatchOut(**await personnel_save.save(db, upserts, body.deletes, ctx))


@router.put("/{employee_no}", response_model=PersonOut, summary="Change a person")
async def update(
    request: Request, employee_no: EmployeeNoPath, body: PersonPatch, editor: PersonnelEditor, db: Db
) -> PersonOut:
    values: dict[str, Any] = body.model_dump(exclude_unset=True)
    await _check_dept(request, db, editor, await _team_of(db, employee_no), values.get("team"))
    row = await svc.update_person(db, employee_no, _placed(values), _editor(request, editor))
    return (await _out(db, _settings(request), [row]))[0]


@router.delete("/{employee_no}", status_code=204, summary="Remove a person")
async def delete(request: Request, employee_no: EmployeeNoPath, editor: PersonnelEditor, db: Db) -> None:
    await _check_dept(request, db, editor, await _team_of(db, employee_no))
    await svc.delete_person(db, employee_no)


@router.post(
    "/ems/search",
    response_model=EmsSearchOut,
    summary="Search the EMS employee directory",
    responses={
        422: {"description": "SEARCH_CRITERIA_REQUIRED"},
        502: {"description": "The workflow failed (SSO_*, EMS_*: the engine's EMS login)"},
        503: {"description": "OPSFLOW_UNAVAILABLE"},
        504: {"description": "DIRECTORY_SEARCH_TIMEOUT"},
    },
)
async def ems_search(request: Request, body: EmsSearchIn, _admin: PersonnelEditor, db: Db) -> EmsSearchOut:
    return await ems_search_in(request, body, db)


async def ems_search_in(request: Request, body: EmsSearchIn, db: AsyncSession) -> EmsSearchOut:
    """The EMS directory search; ``in_list``: the person is in People already."""
    criteria = EmployeeSearch(**body.model_dump())
    if criteria.is_empty:
        raise AppError(
            "Enter an employee number, a name, an e-mail or a department.",
            code="SEARCH_CRITERIA_REQUIRED", status_code=422,
        )
    found = await _directory(request).search(criteria)
    known = set((await db.execute(select(Person.employee_no))).scalars())
    return EmsSearchOut(employees=[
        EmsEmployeeOut(**e.__dict__, in_list=e.employee_no in known) for e in found
    ])


@router.post("/ems/import", response_model=UpsertOut,
             summary="Add EMS employees, or refresh the EMS data of those in the list")
async def ems_import(request: Request, body: EmsImportIn, editor: PersonnelEditor, db: Db) -> UpsertOut:
    await _check_dept(request, db, editor, body.team)
    employees = [
        EmsEmployee(**{**e.model_dump(), "employee_no": svc.employee_key(e.employee_no),
                       "sso_id": normalize(e.sso_id)})
        for e in body.employees
    ]
    defaults = _placed({"role": body.role, "process": body.process, "team": body.team, "part": body.part})
    result = await svc.import_from_ems(db, employees, defaults, _editor(request, editor))
    return UpsertOut(created=result.created, updated=result.updated, skipped=result.skipped)


@router.post("/ems/refresh", response_model=EmsRefreshOut,
             summary="Refresh the people loaded from EMS from the directory dataset (no EMS call)")
async def ems_refresh(request: Request, _admin: PersonnelEditor, db: Db) -> EmsRefreshOut:
    snapshot = await _directory(request).dataset()
    updated, missing = await svc.refresh_from_ems(db, snapshot.employees)
    return EmsRefreshOut(
        departments=svc.followed_departments(await svc.list_personnel(db)),
        updated=updated, not_found=missing, directory_synced_at=snapshot.synced_at,
    )
