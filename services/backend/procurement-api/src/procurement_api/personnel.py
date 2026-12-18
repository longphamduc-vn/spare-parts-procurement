"""People of the procurement workflow (Settings > People): rules shared by the API routes.

* The key is the EMS employee number, upper case.
* EMS fields are overwritten by a load or a refresh from EMS (the ems_employees dataset of
  ops-workflow, see ``directory``); workflow fields (role, processes, process,
  team, notes, active) are never touched by EMS.
* ``processes`` are the person's processes (may be empty: no process); ``process`` is the one they
  work on now, "" or one of the list (``settle_processes``). An Engineer's processes are a subset
  of their part's (``check_processes``).
* ``sso_id`` links a person to their login and app role. It is guessed from the EMS e-mail,
  and set from the EMS profile when the person signs in (common.login.login is authoritative).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

from ems_auth import EmsUser
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth.roles import normalize
from procurement_api.db import utcnow
from procurement_api.directory import EmsEmployee
from procurement_api.errors import AppError, ConflictError, NotFoundError
from procurement_api.models import Personnel
from procurement_api.models.personnel import PERSONNEL_ROLES
from procurement_api.org_tree import load as load_org

_EMPLOYEE_NO = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,49}$")
_LOGIN_NAME = re.compile(r"^[a-z0-9][a-z0-9._@-]{0,99}$")

# Fields an admin may set; EMS_FIELDS are also written by a load from EMS.
EMS_FIELDS = ("name", "email", "phone", "title", "department", "department_code",
              "ems_user_id", "ems_person_id")
WORKFLOW_FIELDS = ("role", "process", "team", "notes", "is_active")
EDITABLE_FIELDS = ("sso_id", *EMS_FIELDS, *WORKFLOW_FIELDS)


def employee_key(value: str) -> str:
    key = value.strip().upper()
    if not _EMPLOYEE_NO.match(key):
        raise AppError(
            "Employee number: letters, digits and . _ - (e.g. VH900001).",
            code="EMPLOYEE_NO_INVALID", status_code=422,
        )
    return key


def _clean(values: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalise the editable fields present in ``values``."""
    # ``processes`` (a list) is a workflow field too; None leaves it out.
    out: dict[str, Any] = {} if values.get("processes") is None else {
        "processes": _process_codes(values["processes"])}
    for name in EDITABLE_FIELDS:
        if name not in values:
            continue
        value = values[name]
        if name == "is_active":
            out[name] = bool(value)
            continue
        text = (value or "").strip() if isinstance(value, str) or value is None else str(value)
        if name == "sso_id":
            text = normalize(text)
            if text and not _LOGIN_NAME.match(text):
                raise AppError(
                    "Login name: letters, digits and . _ @ - (as in EMS, e.g. nguyenvana01).",
                    code="SSOID_INVALID", status_code=422,
                )
            out[name] = text or None
        elif name == "role":
            text = text.upper()
            if text not in PERSONNEL_ROLES:
                raise AppError(
                    f"Role must be one of {', '.join(PERSONNEL_ROLES)}.",
                    code="PERSONNEL_ROLE_INVALID", status_code=422,
                )
            out[name] = text
        elif name == "name":
            if not text:
                raise AppError("Name is required.", code="NAME_REQUIRED", status_code=422)
            out[name] = text
        else:
            out[name] = text
    return out


def _process_codes(value: Any) -> list[str]:
    """Process codes from a list or from "PA, PB": upper case, no repeats."""
    items = value if isinstance(value, list) else str(value).replace(";", ",").split(",")
    return list(dict.fromkeys(c for c in (str(i).strip().upper() for i in items) if c))


async def check_processes(db: AsyncSession, role: str, part: str, processes: list[str]) -> None:
    """An Engineer placed in a part works only on processes of that part (``OrgTree.processes_of``)."""
    if role != "ENGINEER" or not part or not processes:
        return
    allowed = set((await load_org(db)).processes_of(part))
    outside = [p for p in processes if p not in allowed]
    if outside:
        raise AppError(f"Not a process of part {part}: {', '.join(outside)}.",
                       code="PROCESSES_NOT_IN_PART", status_code=422)


async def settle_processes(db: AsyncSession, row: Personnel | None, data: dict[str, Any]) -> None:
    """Keep ``process`` one of ``processes`` (``data``: cleaned values, changed in place).

    A new list drops a current process that is not in it (the first of the list takes its place);
    a current process alone (the older one-process form) is added to the list. Then checks the
    list against the part (``check_processes``)."""
    old_list = list(row.processes or []) if row else []
    old_current = row.process if row else ""
    if "processes" in data:
        new_list = data["processes"]
        if "process" in data:
            if data["process"] and data["process"] not in new_list:
                raise AppError(f"Process {data['process']} is not one of the person's processes.",
                               code="PROCESS_NOT_IN_LIST", status_code=422)
        elif old_current not in new_list:
            data["process"] = new_list[0] if new_list else ""
    elif data.get("process") and data["process"] not in old_list:
        data["processes"] = [*old_list, data["process"]]
    role = data.get("role", row.role if row else "ENGINEER")
    await check_processes(db, role, row.part if row else "", data.get("processes", old_list))


async def list_personnel(db: AsyncSession) -> list[Personnel]:
    rows = (await db.execute(select(Personnel))).scalars()
    return sorted(rows, key=lambda p: (not p.is_active, p.team, p.name.lower(), p.employee_no))


async def get_person(db: AsyncSession, employee_no: str) -> Personnel:
    row = await db.get(Personnel, employee_key(employee_no))
    if row is None:
        raise NotFoundError(f"No person with employee number {employee_no}.")
    return row


async def _check_sso_id(db: AsyncSession, sso_id: str | None, own_key: str) -> None:
    """One login name links one person: another person holding it is a conflict."""
    if not sso_id:
        return
    other = (await db.execute(
        select(Personnel.employee_no).where(Personnel.sso_id == sso_id, Personnel.employee_no != own_key)
    )).scalars().first()
    if other is not None:
        raise ConflictError(f"Login name {sso_id} already belongs to {other}.", code="SSOID_TAKEN")


async def create_person(db: AsyncSession, values: dict[str, Any], source: str = "MANUAL") -> Personnel:
    key = employee_key(str(values.get("employee_no", "")))
    if await db.get(Personnel, key) is not None:
        raise ConflictError(f"{key} is already in the list.", code="EMPLOYEE_EXISTS")
    data = _clean({"role": "ENGINEER", **values})
    if "name" not in data:
        raise AppError("Name is required.", code="NAME_REQUIRED", status_code=422)
    await _check_sso_id(db, data.get("sso_id"), key)
    await settle_processes(db, None, data)
    row = Personnel(employee_no=key, source=source, **data)
    db.add(row)
    await db.commit()
    return row


async def update_person(db: AsyncSession, employee_no: str, values: dict[str, Any]) -> Personnel:
    row = await get_person(db, employee_no)
    data = _clean(values)
    # A person loaded from EMS keeps the EMS data (name, e-mail, department...): a refresh
    # from EMS changes it, a hand edit does not. Sending the same value back is fine.
    if row.source == "EMS":
        locked = sorted(n for n in EMS_FIELDS if n in data and data[n] != (getattr(row, n) or ""))
        if locked:
            raise AppError(f"From EMS, refreshed from it: {', '.join(locked)}.",
                           code="EMS_FIELD_LOCKED", status_code=422)
    if "sso_id" in data:
        await _check_sso_id(db, data["sso_id"], row.employee_no)
    await settle_processes(db, row, data)
    for name, value in data.items():
        setattr(row, name, value)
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
    db: AsyncSession, items: Iterable[dict[str, Any]], *, overwrite: bool, source: str = "IMPORT"
) -> UpsertResult:
    """Add the people not in the list; with ``overwrite``, also update those who are.

    All rows are validated before anything is written.
    """
    prepared: dict[str, dict[str, Any]] = {}
    for item in items:
        key = employee_key(str(item.get("employee_no", "")))
        data = _clean({"role": "ENGINEER", **item})
        if "name" not in data:
            raise AppError(f"{key}: name is required.", code="NAME_REQUIRED", status_code=422)
        await settle_processes(db, await db.get(Personnel, key) if overwrite else None, data)
        prepared[key] = data
    result = UpsertResult()
    for key, data in prepared.items():
        row = await db.get(Personnel, key)
        if row is None:
            db.add(Personnel(employee_no=key, source=source, **data))
            result.created.append(key)
        elif overwrite:
            for name, value in data.items():
                setattr(row, name, value)
            result.updated.append(key)
        else:
            result.skipped.append(key)
    await db.commit()
    return result


def _apply_ems(row: Personnel, emp: EmsEmployee) -> bool:
    """Write the EMS fields of ``emp`` on ``row``; True when something changed."""
    changed = False
    for name in EMS_FIELDS:
        value = getattr(emp, name)
        if value and getattr(row, name) != value:
            setattr(row, name, value)
            changed = True
    if emp.sso_id and not row.sso_id:
        row.sso_id = emp.sso_id
        changed = True
    row.ems_synced_at = utcnow()
    return changed


async def import_from_ems(
    db: AsyncSession, employees: Iterable[EmsEmployee], defaults: dict[str, Any]
) -> UpsertResult:
    """Add EMS employees (workflow fields from ``defaults``); refresh the EMS fields of people
    already in the list, keeping their workflow fields."""
    base = _clean({"role": "ENGINEER", **defaults})
    await settle_processes(db, None, base)
    result = UpsertResult()
    for emp in employees:
        row = await db.get(Personnel, emp.employee_no)
        if row is None:
            row = Personnel(
                employee_no=emp.employee_no, source="EMS", sso_id=emp.sso_id or None,
                **{n: getattr(emp, n) for n in EMS_FIELDS}, **base,
            )
            row.ems_synced_at = utcnow()
            db.add(row)
            result.created.append(emp.employee_no)
        elif _apply_ems(row, emp):
            result.updated.append(emp.employee_no)
        else:
            result.skipped.append(emp.employee_no)
    await db.commit()
    return result


def followed_departments(rows: Iterable[Personnel]) -> list[str]:
    """Department codes of the people loaded from EMS: what employee-directory-sync should follow."""
    return sorted({
        r.department_code for r in rows
        if r.department_code and (r.source == "EMS" or r.ems_person_id)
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


async def link_login(db: AsyncSession, user: EmsUser) -> None:
    """At sign-in: the person with the user's employee number gets their login name. Commits."""
    if not user.employee_number:
        return
    key = normalize(user.sso_id)
    # An encrypted ssoId (hex) is not a login name: never link it.
    if not _LOGIN_NAME.match(key) or re.fullmatch(r"[0-9a-f]{16,}", key):
        return
    row = await db.get(Personnel, user.employee_number.strip().upper())
    if row is not None and row.sso_id != key:
        row.sso_id = key
        await db.commit()
