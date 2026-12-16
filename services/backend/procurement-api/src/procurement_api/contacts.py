"""Master Code and Purchaser contacts (``models.contact``): read by every user, saved with
``config.sourcing.edit``. Every address must be inside the company (``mail_domains``)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.directory import EmsEmployee
from procurement_api.errors import AppError, ForbiddenError, NotFoundError
from procurement_api.mail_domains import outside_company
from procurement_api.models import Contact
from procurement_api.requisitions import Actor

ROLES = ("MASTER_CODE", "PURCHASER")
EDIT = "config.sourcing.edit"


@dataclass(frozen=True)
class ContactData:
    role: str
    employee_no: str
    name: str
    email: str
    cc: str = ""
    scope: list[str] = field(default_factory=list)
    active: bool = True
    ems_person_id: str = ""
    handles_quote: bool = False


def _addresses(text: str) -> list[str]:
    return [a.strip() for a in text.replace(",", ";").split(";") if a.strip()]


def _may_edit(actor: Actor) -> None:
    if not actor.can(EDIT):
        raise ForbiddenError(f"Your role ({actor.role}) does not change the contacts.", code="CONTACT_FORBIDDEN")


def _check(actor: Actor, data: ContactData, domains: tuple[str, ...]) -> None:
    _may_edit(actor)
    if data.role not in ROLES:
        raise AppError(f"Unknown role '{data.role}'.", code="CONTACT_ROLE", status_code=422)
    if not data.employee_no or not data.name or not _addresses(data.email):
        raise AppError("Employee number, name and e-mail are required.", code="CONTACT_REQUIRED", status_code=422)
    if not domains:
        raise AppError("MAIL_ALLOWED_DOMAINS is not set on procurement-api: no address can be checked",
                       code="MAIL_DOMAINS_NOT_SET", status_code=503)
    if outside := outside_company(_addresses(data.email) + _addresses(data.cc), domains):
        raise AppError(f"Only addresses of {', '.join(domains)}: {', '.join(outside)} is outside the company",
                       code="MAIL_OUTSIDE_COMPANY", status_code=422, extra={"emails": outside})


async def list_contacts(db: AsyncSession) -> list[Contact]:
    return list(await db.scalars(select(Contact).order_by(Contact.role, Contact.name)))


async def save_contact(db: AsyncSession, actor: Actor, data: ContactData, domains: tuple[str, ...],
                       replacing: tuple[str, str] | None = None) -> Contact:
    """Adds or changes a contact; ``replacing`` (role, employee_no) is the row as it was opened."""
    data = ContactData(**{**data.__dict__, "employee_no": data.employee_no.strip().upper(), "name": data.name.strip(),
                          "email": ";".join(_addresses(data.email)), "cc": ";".join(_addresses(data.cc))})
    _check(actor, data, domains)
    key = (data.role, data.employee_no)
    existing: Contact | None = await db.get(Contact, key)
    if existing is not None and replacing != key:
        raise AppError(f"{data.employee_no} is already a {data.role}.", code="CONTACT_EXISTS", status_code=409)
    if replacing and replacing != key:
        await db.execute(delete(Contact).where(Contact.role == replacing[0], Contact.employee_no == replacing[1]))
    row = existing or Contact(role=data.role, employee_no=data.employee_no)
    for name, value in data.__dict__.items():
        setattr(row, name, value)
    row.updated_by = actor.sso_id
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


async def delete_contact(db: AsyncSession, actor: Actor, role: str, employee_no: str) -> None:
    _may_edit(actor)
    row = await db.get(Contact, (role, employee_no.upper()))
    if row is None:
        raise NotFoundError(f"No {role} {employee_no}.", code="CONTACT_NOT_FOUND")
    await db.delete(row)
    await db.commit()


def _apply_ems(row: Contact, emp: EmsEmployee, domains: tuple[str, ...]) -> bool:
    """Name, EMS person id and e-mail as EMS has them; an e-mail list kept by hand, or an address
    outside the company, stays. True when something changed."""
    before = (row.name, row.email, row.ems_person_id)
    row.name = emp.name.strip() or row.name
    row.ems_person_id = emp.ems_person_id.strip() or row.ems_person_id
    email = emp.email.strip()
    if email and len(_addresses(row.email)) <= 1 and not outside_company([email], domains):
        row.email = email
    return (row.name, row.email, row.ems_person_id) != before


async def refresh_from_ems(db: AsyncSession, actor: Actor, employees: Iterable[EmsEmployee],
                           domains: tuple[str, ...]) -> tuple[list[str], list[str]]:
    """Refresh every contact from ``employees`` (the EMS directory dataset); (employee numbers
    updated, employee numbers not in the dataset), each listed once."""
    _may_edit(actor)
    by_no = {e.employee_no.strip().upper(): e for e in employees}
    updated: list[str] = []
    missing: list[str] = []
    for row in await list_contacts(db):
        emp = by_no.get(row.employee_no)
        if emp is None:
            missing.append(row.employee_no)
        elif _apply_ems(row, emp, domains):
            row.updated_by = actor.sso_id
            updated.append(row.employee_no)
    await db.commit()
    return list(dict.fromkeys(updated)), list(dict.fromkeys(missing))
