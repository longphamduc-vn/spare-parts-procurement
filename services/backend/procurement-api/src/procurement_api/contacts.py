"""Purchase-side contacts (design v7): a person with at least one task (``person_duty``). The tasks
come from the catalog ``contact_function`` > ``contact_duty``; a contact handles every item
category. Read by every user, saved with
``config.sourcing.edit``. Every address must be inside the company (``mail_domains``).

A contact picked from EMS who is not in People yet is added as a Viewer: a contact is mailed, it
does not need to work in the app.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.directory import EmsEmployee
from procurement_api.errors import AppError, ForbiddenError, NotFoundError
from procurement_api.mail_domains import outside_company
from procurement_api.models import ContactDuty, ContactFunction, Person, PersonDuty
from procurement_api.person_data import all_duties, set_duties
from procurement_api.requisitions import Actor

EDIT = "config.sourcing.edit"
# The app role of a contact added here: mailed, not working in the app.
CONTACT_ROLE = "VIEWER"


@dataclass(frozen=True)
class ContactData:
    employee_no: str
    duties: list[str]
    #: Only for a person not in People yet (picked from EMS).
    name: str = ""
    email: str = ""
    ems_person_id: str = ""
    #: Another address to mail instead of ``email`` (a shared mailbox); "": ``email``.
    contact_email: str = ""
    contact_cc: str = ""
    #: None: kept. False: the person left (also inactive in People).
    is_active: bool | None = None


@dataclass(frozen=True)
class Contact:
    person: Person
    duties: list[str]


@dataclass(frozen=True)
class Function:
    code: str
    name: str
    duties: list[ContactDuty]


def _addresses(text: str) -> list[str]:
    return [a.strip() for a in text.replace(",", ";").split(";") if a.strip()]


def _may_edit(actor: Actor) -> None:
    if not actor.can(EDIT):
        raise ForbiddenError(f"Your role ({actor.role}) does not change the contacts.", code="CONTACT_FORBIDDEN")


def _check_mail(data: ContactData, domains: tuple[str, ...]) -> None:
    mails = _addresses(data.email) + _addresses(data.contact_email) + _addresses(data.contact_cc)
    if not mails:
        return
    if not domains:
        raise AppError("MAIL_ALLOWED_DOMAINS is not set on procurement-api: no address can be checked",
                       code="MAIL_DOMAINS_NOT_SET", status_code=503)
    if outside := outside_company(mails, domains):
        raise AppError(f"Only addresses of {', '.join(domains)}: {', '.join(outside)} is outside the company",
                       code="MAIL_OUTSIDE_COMPANY", status_code=422, extra={"emails": outside})


async def _check_duties(db: AsyncSession, duties: list[str]) -> None:
    if not duties:
        raise AppError("A contact has at least one task.", code="CONTACT_DUTY_REQUIRED", status_code=422)
    known = set(await db.scalars(select(ContactDuty.code).where(ContactDuty.is_active)))
    if unknown := [d for d in duties if d not in known]:
        raise AppError(f"Unknown task: {', '.join(unknown)}.", code="DUTY_UNKNOWN", status_code=422,
                       extra={"duties": unknown})


async def catalog(db: AsyncSession) -> list[Function]:
    """The active functions with their active tasks, in catalog order."""
    duties = list(await db.scalars(select(ContactDuty).where(ContactDuty.is_active).order_by(ContactDuty.code)))
    functions = await db.scalars(select(ContactFunction).where(ContactFunction.is_active).order_by(ContactFunction.code))
    return [Function(f.code, f.name, [d for d in duties if d.function_code == f.code]) for f in functions]


async def list_contacts(db: AsyncSession) -> list[Contact]:
    duties = await all_duties(db)
    people = await db.scalars(select(Person).where(Person.employee_no.in_(list(duties))).order_by(Person.name))
    return [Contact(p, duties[p.employee_no]) for p in people]


async def _person(db: AsyncSession, data: ContactData) -> Person:
    """The stored person, or a new one from the EMS pick; an empty EMS person id is filled in."""
    row = await db.get(Person, data.employee_no)
    if row is None:
        if not data.name:
            raise AppError(f"{data.employee_no} is not in People: name and e-mail are required.",
                           code="CONTACT_REQUIRED", status_code=422)
        row = Person(employee_no=data.employee_no, name=data.name, email=data.email, role=CONTACT_ROLE,
                     source="EMS" if data.ems_person_id else "MANUAL")
        db.add(row)
    row.ems_person_id = row.ems_person_id or data.ems_person_id
    return row


async def save_contact(db: AsyncSession, actor: Actor, data: ContactData, domains: tuple[str, ...]) -> Contact:
    """Sets the tasks and addresses of a contact; the person is added when missing."""
    data = ContactData(
        employee_no=data.employee_no.strip().upper(), name=data.name.strip(), email=";".join(_addresses(data.email)),
        ems_person_id=data.ems_person_id.strip(), duties=list(dict.fromkeys(data.duties)),
        contact_email=";".join(_addresses(data.contact_email)), contact_cc=";".join(_addresses(data.contact_cc)),
        is_active=data.is_active)
    _may_edit(actor)
    if not data.employee_no:
        raise AppError("Employee number is required.", code="CONTACT_REQUIRED", status_code=422)
    await _check_duties(db, data.duties)
    _check_mail(data, domains)
    row = await _person(db, data)
    # The person's own address is not kept twice.
    row.contact_email = data.contact_email if data.contact_email and data.contact_email != row.email else None
    row.contact_cc = data.contact_cc
    if data.is_active is not None:
        row.is_active = data.is_active
    await db.flush()
    await set_duties(db, row.employee_no, data.duties)
    await db.commit()
    await db.refresh(row)
    return Contact(row, sorted(data.duties))


async def delete_contact(db: AsyncSession, actor: Actor, employee_no: str) -> None:
    """The person stops being a contact (tasks and contact addresses go); they stay in People."""
    _may_edit(actor)
    key = employee_no.strip().upper()
    row = await db.get(Person, key)
    if row is None or not await db.scalar(select(PersonDuty.duty_code).where(PersonDuty.employee_no == key).limit(1)):
        raise NotFoundError(f"{key} is not a contact.", code="CONTACT_NOT_FOUND")
    await db.execute(delete(PersonDuty).where(PersonDuty.employee_no == key))
    row.contact_email, row.contact_cc = None, ""
    await db.commit()


def _apply_ems(row: Person, emp: EmsEmployee, domains: tuple[str, ...]) -> bool:
    """Name, EMS person id and e-mail as EMS has them; an address outside the company stays out.
    True when something changed."""
    before = (row.name, row.email, row.ems_person_id)
    row.name = emp.name.strip() or row.name
    row.ems_person_id = emp.ems_person_id.strip() or row.ems_person_id
    email = emp.email.strip()
    if email and not outside_company([email], domains):
        row.email = email
    return (row.name, row.email, row.ems_person_id) != before


async def refresh_from_ems(db: AsyncSession, actor: Actor, employees: Iterable[EmsEmployee],
                           domains: tuple[str, ...]) -> tuple[list[str], list[str]]:
    """Refresh every contact from ``employees`` (the EMS directory dataset); (employee numbers
    updated, employee numbers not in the dataset)."""
    _may_edit(actor)
    by_no = {e.employee_no.strip().upper(): e for e in employees}
    updated: list[str] = []
    missing: list[str] = []
    for contact in await list_contacts(db):
        row = contact.person
        emp = by_no.get(row.employee_no)
        if emp is None:
            missing.append(row.employee_no)
        elif _apply_ems(row, emp, domains):
            updated.append(row.employee_no)
    await db.commit()
    return updated, missing
