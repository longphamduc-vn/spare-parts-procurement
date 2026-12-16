"""Master Code and Purchaser contacts (``procurement_api.contacts``): the people LEC mails. A contact is
picked from the EMS directory; every address stays inside the company (MAIL_ALLOWED_DOMAINS)."""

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
from procurement_api.models import Contact
from procurement_api.settings import Settings

router = APIRouter(prefix="/api/v1/contacts", tags=["Contacts"])
Db = Annotated[AsyncSession, Depends(get_session)]


class ContactIn(BaseModel):
    role: str = Field(..., pattern="^(MASTER_CODE|PURCHASER)$")
    employee_no: str = Field(..., min_length=1, max_length=50)
    name: str = Field(..., min_length=1, max_length=200)
    #: One or more addresses separated by ";".
    email: str = Field(..., min_length=3, max_length=500)
    cc: str = Field("", max_length=1000)
    scope: list[str] = Field(default_factory=list, description="Catalog groups; empty: every group")
    active: bool = True
    ems_person_id: str = Field("", max_length=50)
    handles_quote: bool = False
    #: The row as it was opened ("ROLE/EMPLOYEE_NO"), when it is changed; empty for a new contact.
    replacing: str = Field("", max_length=80)


class ContactOut(ContactIn):
    updated_at: datetime
    updated_by: str


class ContactList(BaseModel):
    items: list[ContactOut]


def _out(c: Contact) -> ContactOut:
    return ContactOut(role=c.role, employee_no=c.employee_no, name=c.name, email=c.email, cc=c.cc, scope=list(c.scope or []),
                      active=c.active, ems_person_id=c.ems_person_id, handles_quote=c.handles_quote, updated_at=c.updated_at, updated_by=c.updated_by)


@router.get("", response_model=ContactList, summary="Read the contacts")
async def list_contacts(_user: CurrentUser, db: Db) -> ContactList:
    return ContactList(items=[_out(c) for c in await svc.list_contacts(db)])


@router.put("", response_model=ContactOut, summary="Add or change a contact",
            responses={403: {"description": "CONTACT_FORBIDDEN"}, 409: {"description": "CONTACT_EXISTS"},
                       422: {"description": "CONTACT_REQUIRED, MAIL_OUTSIDE_COMPANY"},
                       503: {"description": "MAIL_DOMAINS_NOT_SET"}})
async def save_contact(body: ContactIn, request: Request, user: CurrentUser, db: Db) -> ContactOut:
    settings: Settings = request.app.state.settings
    replacing = tuple(body.replacing.split("/", 1)) if "/" in body.replacing else None
    data = svc.ContactData(**body.model_dump(exclude={"replacing"}))
    actor = await current_actor(request, db, user)
    return _out(await svc.save_contact(db, actor, data, settings.mail_domains, replacing))  # type: ignore[arg-type]


@router.delete("/{role}/{employee_no}", status_code=204, summary="Remove a contact",
               responses={403: {"description": "CONTACT_FORBIDDEN"}, 404: {"description": "CONTACT_NOT_FOUND"}})
async def delete_contact(role: str, employee_no: str, request: Request, user: CurrentUser, db: Db) -> None:
    await svc.delete_contact(db, await current_actor(request, db, user), role, employee_no)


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
