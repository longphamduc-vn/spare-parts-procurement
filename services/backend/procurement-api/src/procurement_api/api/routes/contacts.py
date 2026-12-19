"""Purchase-side contacts (``procurement_api.contacts``): people with tasks of the catalog
``contact_function`` > ``contact_duty``, mailed by LEC. A contact is picked from People or the EMS
directory; every address stays inside the company (MAIL_ALLOWED_DOMAINS)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import contacts as svc
from procurement_api.api.auth import CurrentUser
from procurement_api.api.routes.personnel import EmsSearchIn, EmsSearchOut, ems_search_in
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.directory import OpsflowDirectory
from procurement_api.errors import ForbiddenError
from procurement_api.settings import Settings

router = APIRouter(prefix="/api/v1/contacts", tags=["Contacts"])
Db = Annotated[AsyncSession, Depends(get_session)]


class ContactIn(BaseModel):
    duties: list[str] = Field(..., min_length=1, max_length=50, description="Task codes (contact_duty)")
    #: Another address to mail instead of the person's e-mail (a shared mailbox); "": their e-mail.
    contact_email: str = Field("", max_length=500)
    contact_cc: str = Field("", max_length=1000, description="Extra recipients, \";\"-separated")
    #: Left out: kept. False: the person left (inactive in People too).
    is_active: bool | None = None
    #: Only for a person not in People yet (picked from EMS).
    name: str = Field("", max_length=200)
    email: str = Field("", max_length=500)
    ems_person_id: str = Field("", max_length=50)


class ContactOut(BaseModel):
    employee_no: str
    name: str
    email: str
    job_title: str
    ems_person_id: str
    duties: list[str]
    contact_email: str
    contact_cc: str
    is_active: bool
    updated_at: datetime


class DutyOut(BaseModel):
    code: str
    name: str
    #: Has its own mail template (app_config mail-templates, keyed by the code).
    has_mail: bool


class FunctionOut(BaseModel):
    code: str
    name: str
    duties: list[DutyOut]


class ContactList(BaseModel):
    items: list[ContactOut]
    functions: list[FunctionOut]


def _out(c: svc.Contact) -> ContactOut:
    p = c.person
    return ContactOut(employee_no=p.employee_no, name=p.name, email=p.email, job_title=p.job_title,
                      ems_person_id=p.ems_person_id, duties=c.duties,
                      contact_email=p.contact_email or "", contact_cc=p.contact_cc, is_active=p.is_active,
                      updated_at=p.updated_at)


@router.get("", response_model=ContactList, summary="Read the contacts and the task catalog")
async def list_contacts(_user: CurrentUser, db: Db) -> ContactList:
    functions = [FunctionOut(code=f.code, name=f.name,
                             duties=[DutyOut(code=d.code, name=d.name, has_mail=d.has_mail) for d in f.duties])
                 for f in await svc.catalog(db)]
    return ContactList(items=[_out(c) for c in await svc.list_contacts(db)], functions=functions)


@router.put("/{employee_no}", response_model=ContactOut, summary="Make a person a contact or change their tasks",
            responses={403: {"description": "CONTACT_FORBIDDEN"},
                       422: {"description": "CONTACT_REQUIRED, CONTACT_DUTY_REQUIRED, DUTY_UNKNOWN, MAIL_OUTSIDE_COMPANY"},
                       503: {"description": "MAIL_DOMAINS_NOT_SET"}})
async def save_contact(employee_no: str, body: ContactIn, request: Request, user: CurrentUser, db: Db) -> ContactOut:
    settings: Settings = request.app.state.settings
    data = svc.ContactData(employee_no=employee_no, **body.model_dump())
    actor = await current_actor(request, db, user)
    return _out(await svc.save_contact(db, actor, data, settings.mail_domains))


@router.delete("/{employee_no}", status_code=204, summary="Stop a person being a contact (they stay in People)",
               responses={403: {"description": "CONTACT_FORBIDDEN"}, 404: {"description": "CONTACT_NOT_FOUND"}})
async def delete_contact(employee_no: str, request: Request, user: CurrentUser, db: Db) -> None:
    await svc.delete_contact(db, await current_actor(request, db, user), employee_no)


@router.post("/ems-search", response_model=EmsSearchOut, summary="Find a person in the EMS directory to add as a contact",
             responses={403: {"description": "CONTACT_FORBIDDEN"}, 422: {"description": "SEARCH_CRITERIA_REQUIRED"}})
async def ems_search(body: EmsSearchIn, request: Request, user: CurrentUser, db: Db) -> EmsSearchOut:
    if not (await current_actor(request, db, user)).can(svc.EDIT):
        raise ForbiddenError("Your role does not change the contacts.", code="CONTACT_FORBIDDEN")
    return await ems_search_in(request, body, db)


class ContactsRefreshOut(BaseModel):
    updated: list[str]
    #: Contacts that are not in the EMS directory dataset (search them once with Add from EMS).
    not_found: list[str]
    #: When the directory dataset was last written (search or sync), None when it is empty.
    directory_synced_at: str | None = None


@router.post("/ems-refresh", response_model=ContactsRefreshOut,
             summary="Refresh name, e-mail and EMS person id of the contacts from the EMS directory dataset",
             responses={403: {"description": "CONTACT_FORBIDDEN"}})
async def ems_refresh(request: Request, user: CurrentUser, db: Db) -> ContactsRefreshOut:
    settings: Settings = request.app.state.settings
    actor = await current_actor(request, db, user)
    if not actor.can(svc.EDIT):
        raise ForbiddenError("Your role does not change the contacts.", code="CONTACT_FORBIDDEN")
    directory: OpsflowDirectory = request.app.state.directory
    snapshot = await directory.dataset()
    updated, missing = await svc.refresh_from_ems(db, actor, snapshot.employees, settings.mail_domains)
    return ContactsRefreshOut(updated=updated, not_found=missing, directory_synced_at=snapshot.synced_at)
