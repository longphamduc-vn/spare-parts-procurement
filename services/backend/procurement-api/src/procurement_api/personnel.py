"""People (Settings > People, design v7 ``person``): rules shared by the API routes.

* The key is the EMS employee number, upper case.
* EMS fields are overwritten by a load or a refresh from EMS (the ems_employees dataset of
  ops-workflow, see ``directory``); the other fields (role, lead, node, processes, note, active)
  are never touched by EMS.
* ``processes`` are the person's processes (may be empty); ``process`` is the default one, "" or
  one of the list (``settle_processes``). A Requestor's processes are a subset of their part's
  (``check_processes``).
* ``sso_id`` is the login name. It is guessed from the EMS e-mail and set from the EMS profile when
  the person signs in (``auth.roles.record_login`` is authoritative).
* A role set here counts as granted (``role_granted_at``); a change is logged in ``person_role_log``.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth.roles import RoleChange, log_role, normalize
from procurement_api.db import utcnow
from procurement_api.directory import EmsEmployee
from procurement_api.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from procurement_api.models import Person
from procurement_api.models.person import SOURCES
from procurement_api.org_tree import load as load_org
from procurement_api.person_data import processes_of, set_processes
from procurement_api.settings import ROLES

_EMPLOYEE_NO = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,49}$")
_LOGIN_NAME = re.compile(r"^[a-z0-9][a-z0-9._@-]{0,99}$")

# EMS_FIELDS are also written by a load from EMS (``EmsEmployee`` attribute in brackets).
EMS_FIELDS = ("name", "email", "phone", "job_title", "ems_dept_code", "ems_user_id", "ems_person_id")
_FROM_EMS = {"job_title": "title", "ems_dept_code": "department_code"}
WORKFLOW_FIELDS = ("role", "is_lead", "org_code", "note", "is_active", "contact_email", "contact_cc")
EDITABLE_FIELDS = ("sso_id", *EMS_FIELDS, *WORKFLOW_FIELDS)
REQUESTOR = "REQUESTOR"


def employee_key(value: str) -> str:
    key = value.strip().upper()
    if not _EMPLOYEE_NO.match(key):
        raise AppError(
            "Employee number: letters, digits and . _ - (e.g. VH900001).",
            code="EMPLOYEE_NO_INVALID", status_code=422,
        )
    return key


def ems_value(emp: EmsEmployee, name: str) -> str:
    return str(getattr(emp, _FROM_EMS.get(name, name)) or "")


def _text_field(name: str, value: Any) -> Any:
    text = (value or "").strip() if isinstance(value, str) or value is None else str(value)
    if name == "sso_id":
        text = normalize(text)
        if text and not _LOGIN_NAME.match(text):
            raise AppError("Login name: letters, digits and . _ @ - (as in EMS, e.g. nguyenvana01).",
                           code="SSOID_INVALID", status_code=422)
        return text or None
    if name == "role":
        text = text.upper()
        if text not in ROLES:
            raise AppError(f"Role must be one of {', '.join(ROLES)}.", code="ROLE_INVALID", status_code=422)
        return text
    if name == "name" and not text:
        raise AppError("Name is required.", code="NAME_REQUIRED", status_code=422)
    if name in ("org_code", "contact_email"):
        return (text.upper() if name == "org_code" else text) or None
    return text


def clean(values: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalise the editable fields present in ``values`` (``processes`` and
    ``process`` too; None leaves a field out)."""
    out: dict[str, Any] = {}
    if values.get("processes") is not None:
        out["processes"] = process_codes(values["processes"])
    if values.get("process") is not None:
        out["process"] = str(values["process"]).strip().upper()
    for name in EDITABLE_FIELDS:
        if name not in values or values[name] is None and name not in ("sso_id", "org_code", "contact_email"):
            continue
        out[name] = bool(values[name]) if name in ("is_active", "is_lead") else _text_field(name, values[name])
    return out


def process_codes(value: Any) -> list[str]:
    """Process codes from a list or from "PA, PB": upper case, no repeats."""
    items = value if isinstance(value, list) else str(value).replace(";", ",").split(",")
    return list(dict.fromkeys(c for c in (str(i).strip().upper() for i in items) if c))


async def check_processes(db: AsyncSession, role: str, part: str, processes: list[str]) -> None:
    """A Requestor placed in a part works only on processes of that part (``OrgTree.processes_of``)."""
    if role != REQUESTOR or not part or not processes:
        return
    allowed = set((await load_org(db)).processes_of(part))
    outside = [p for p in processes if p not in allowed]
    if outside:
        raise AppError(f"Not a process of part {part}: {', '.join(outside)}.",
                       code="PROCESSES_NOT_IN_PART", status_code=422)


async def settle_processes(db: AsyncSession, row: Person | None, data: dict[str, Any]) -> tuple[list[str], str]:
    """The person's processes and default one after ``data`` (cleaned values).

    A new list drops a default that is not in it (the first of the list takes its place); a default
    alone is added to the list. Then checks the list against the part (``check_processes``)."""
    old_list, old_default = await processes_of(db, row.employee_no) if row else ([], "")
    new_list = data.get("processes", old_list)
    if "processes" in data:
        default = data.get("process", old_default if old_default in new_list else "")
        if default and default not in new_list:
            raise AppError(f"Process {default} is not one of the person's processes.",
                           code="PROCESS_NOT_IN_LIST", status_code=422)
        default = default or (new_list[0] if new_list else "")
    else:
        default = data.get("process", old_default)
        if default and default not in new_list:
            new_list = [*new_list, default]
    role = data.get("role", row.role if row else REQUESTOR)
    org = data.get("org_code", row.org_code if row else None)
    part = (await load_org(db)).part_of(org) if org else ""
    await check_processes(db, role, part, new_list)
    return new_list, default


async def list_personnel(db: AsyncSession) -> list[Person]:
    rows = (await db.execute(select(Person))).scalars()
    return sorted(rows, key=lambda p: (not p.is_active, p.org_code or "", p.name.lower(), p.employee_no))


async def get_person(db: AsyncSession, employee_no: str) -> Person:
    row = await db.get(Person, employee_key(employee_no))
    if row is None:
        raise NotFoundError(f"No person with employee number {employee_no}.")
    return row


async def _check_sso_id(db: AsyncSession, sso_id: str | None, own_key: str) -> None:
    """One login name links one person: another person holding it is a conflict."""
    if not sso_id:
        return
    other = (await db.execute(
        select(Person.employee_no).where(Person.sso_id == sso_id, Person.employee_no != own_key)
    )).scalars().first()
    if other is not None:
        raise ConflictError(f"Login name {sso_id} already belongs to {other}.", code="SSOID_TAKEN")


async def _check_org(db: AsyncSession, org_code: str | None) -> None:
    if org_code and org_code not in (await load_org(db)).nodes:
        raise AppError(f"{org_code} is not a node of the organisation.", code="ORG_UNKNOWN", status_code=422)


@dataclass(frozen=True)
class Editor:
    #: Employee number (else login name) of who edits: ``role_granted_by`` and the role log.
    by: str
    #: Only a super admin grants ADMIN or changes an ADMIN's role.
    super_admin: bool = False


def _granted(row: Person) -> str:
    return row.role if row.role_granted_at else ""


def check_grant(row: Person | None, data: dict[str, Any], editor: Editor) -> None:
    """Granting ADMIN, or changing an ADMIN's role, needs a super admin (as in ``auth.roles``)."""
    if "role" not in data or editor.super_admin:
        return
    was = _granted(row) if row else ""
    if (data["role"] == "ADMIN") != (was == "ADMIN"):
        raise ForbiddenError("Only a super admin grants or removes the ADMIN role.", code="SUPER_ADMIN_REQUIRED")


def apply(row: Person, data: dict[str, Any], by: str) -> None:
    """Write cleaned fields on ``row``; a role set here counts as granted (not committed)."""
    for name, value in data.items():
        if name in ("processes", "process"):
            continue
        if name == "role" and value != _granted(row):
            row.role_granted_by, row.role_granted_at = by, utcnow()
        setattr(row, name, value)


def log_changes(db: AsyncSession, row: Person, data: dict[str, Any], by: str) -> None:
    """Log a change of role or lead flag in ``person_role_log`` (call before ``apply``)."""
    if "role" in data:
        log_role(db, row, RoleChange("role", _granted(row), data["role"], by))
    if "is_lead" in data:
        log_role(db, row, RoleChange("is_lead", str(bool(row.is_lead)).lower(), str(data["is_lead"]).lower(), by))


def _write(db: AsyncSession, row: Person, data: dict[str, Any], editor: Editor) -> None:
    check_grant(row, data, editor)
    log_changes(db, row, data, editor.by)
    apply(row, data, editor.by)


async def create_person(db: AsyncSession, values: dict[str, Any], editor: Editor, source: str = "MANUAL") -> Person:
    key = employee_key(str(values.get("employee_no", "")))
    if await db.get(Person, key) is not None:
        raise ConflictError(f"{key} is already in the list.", code="EMPLOYEE_EXISTS")
    data = clean(values)
    if "name" not in data:
        raise AppError("Name is required.", code="NAME_REQUIRED", status_code=422)
    await _check_sso_id(db, data.get("sso_id"), key)
    await _check_org(db, data.get("org_code"))
    processes, default = await settle_processes(db, None, data)
    row = Person(employee_no=key, source=source if source in SOURCES else "MANUAL", role=REQUESTOR)
    _write(db, row, data, editor)
    db.add(row)
    await db.flush()
    await set_processes(db, key, processes, default)
    await db.commit()
    return row


async def update_person(db: AsyncSession, employee_no: str, values: dict[str, Any], editor: Editor) -> Person:
    row = await get_person(db, employee_no)
    data = clean(values)
    # A person loaded from EMS keeps the EMS data (name, e-mail, department...): a refresh
    # from EMS changes it, a hand edit does not. Sending the same value back is fine.
    if row.source == "EMS":
        locked = sorted(n for n in EMS_FIELDS if n in data and data[n] != (getattr(row, n) or ""))
        if locked:
            raise AppError(f"From EMS, refreshed from it: {', '.join(locked)}.",
                           code="EMS_FIELD_LOCKED", status_code=422)
    if "sso_id" in data:
        await _check_sso_id(db, data["sso_id"], row.employee_no)
    await _check_org(db, data.get("org_code"))
    processes, default = await settle_processes(db, row, data)
    _write(db, row, data, editor)
    await set_processes(db, row.employee_no, processes, default)
    await db.commit()
    return row


async def delete_person(db: AsyncSession, employee_no: str) -> None:
    row = await get_person(db, employee_no)
    await db.delete(row)
    await db.commit()


@dataclass
class UpsertResult:
    created: list[str] = field(default_factory=list)
    updated: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)


async def upsert_many(
    db: AsyncSession, items: Iterable[dict[str, Any]], *, overwrite: bool, editor: Editor, source: str = "IMPORT",
) -> UpsertResult:
    """Add the people not in the list; with ``overwrite``, also update those who are.

    All rows are validated before anything is written.
    """
    prepared: dict[str, tuple[dict[str, Any], list[str], str]] = {}
    logins: dict[str, str] = {}
    for item in items:
        key = employee_key(str(item.get("employee_no", "")))
        data = clean(item)
        if "name" not in data:
            raise AppError(f"{key}: name is required.", code="NAME_REQUIRED", status_code=422)
        await _check_org(db, data.get("org_code"))
        if login := data.get("sso_id"):
            # One login name links one person, within the list too.
            if logins.setdefault(login, key) != key:
                raise ConflictError(f"Login name {login} already belongs to {logins[login]}.", code="SSOID_TAKEN")
            await _check_sso_id(db, login, key)
        stored = await db.get(Person, key)
        processes, default = await settle_processes(db, stored if overwrite else None, data)
        prepared[key] = (data, processes, default)
    result = UpsertResult()
    for key, (data, processes, default) in prepared.items():
        row = await db.get(Person, key)
        if row is None:
            row = Person(employee_no=key, source=source, role=REQUESTOR)
            _write(db, row, data, editor)
            db.add(row)
            result.created.append(key)
        elif overwrite:
            _write(db, row, data, editor)
            result.updated.append(key)
        else:
            result.skipped.append(key)
            continue
        await db.flush()
        await set_processes(db, key, processes, default)
    await db.commit()
    return result


def _apply_ems(row: Person, emp: EmsEmployee) -> bool:
    """Write the EMS fields of ``emp`` on ``row``; True when something changed."""
    changed = False
    for name in EMS_FIELDS:
        value = ems_value(emp, name)
        if value and getattr(row, name) != value:
            setattr(row, name, value)
            changed = True
    if emp.sso_id and not row.sso_id:
        row.sso_id = emp.sso_id
        changed = True
    row.ems_synced_at = utcnow()
    return changed


async def import_from_ems(
    db: AsyncSession, employees: Iterable[EmsEmployee], defaults: dict[str, Any], editor: Editor,
) -> UpsertResult:
    """Add EMS employees (role, node and processes from ``defaults``); refresh the EMS fields of
    people already in the list, keeping the rest."""
    base = clean(defaults)
    await _check_org(db, base.get("org_code"))
    processes, default = await settle_processes(db, None, base)
    result = UpsertResult()
    for emp in employees:
        row = await db.get(Person, emp.employee_no)
        if row is None:
            row = Person(employee_no=emp.employee_no, source="EMS", sso_id=emp.sso_id or None, role=REQUESTOR,
                         **{n: ems_value(emp, n) for n in EMS_FIELDS})
            _write(db, row, base, editor)
            row.ems_synced_at = utcnow()
            db.add(row)
            await db.flush()
            await set_processes(db, row.employee_no, processes, default)
            result.created.append(emp.employee_no)
        elif _apply_ems(row, emp):
            result.updated.append(emp.employee_no)
        else:
            result.skipped.append(emp.employee_no)
    await db.commit()
    return result


def followed_departments(rows: Iterable[Person]) -> list[str]:
    """Department codes of the people loaded from EMS: what employee-directory-sync should follow."""
    return sorted({
        r.ems_dept_code for r in rows
        if r.ems_dept_code and (r.source == "EMS" or r.ems_person_id)
    })


async def refresh_from_ems(
    db: AsyncSession, employees: Iterable[EmsEmployee]
) -> tuple[list[str], list[str]]:
    """Refresh the EMS fields of the people in ``employees`` (the ems_employees dataset);
    (updated, people loaded from EMS who are not in it)."""
    by_no = {e.employee_no: e for e in employees}
    updated: list[str] = []
    missing: list[str] = []
    for row in await list_personnel(db):
        emp = by_no.get(row.employee_no)
        if emp is None:
            if row.source == "EMS" or row.ems_person_id:
                missing.append(row.employee_no)
            continue
        if _apply_ems(row, emp):
            updated.append(row.employee_no)
    await db.commit()
    return updated, missing
