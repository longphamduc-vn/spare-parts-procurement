"""Saving People in batches (Settings > People, edited in place): check every row, then write all or nothing.

A batch (``POST /api/v1/personnel/batch``) carries people to add or change and employee numbers to
delete. ``PERSONNEL_INVALID`` lists every problem as ``{key, field, code, message}``, ``key`` being
the employee number.

Rules:

* ``team`` is "" or a TEAM node of the organisation; ``part`` is "" or a PART node of that team;
* ``processes`` exist; an Engineer placed in a part keeps to the part's (``OrgTree.processes_of``);
  ``process`` (worked on now) is "" or one of ``processes``;
* ``duties`` are known tasks (``DUTY_CODES``); ``cc`` addresses are inside the company;
* a new person needs a name; a login name (``sso_id``) belongs to one person;
* a person changed since it was read (``updated_at``) is a conflict;
* an LEC (``personnel.edit`` scope ``DEPT``) adds, changes and deletes people of their department's
  teams, or of no team yet, and places them only there.

A stored person changes only workflow fields here (team, part, role, processes, process, duties,
cc, notes, active); the EMS fields of a stored person come from EMS (``personnel.refresh_from_ems``).
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth.sessions import as_utc
from procurement_api.db import utcnow
from procurement_api.errors import AppError
from procurement_api.mail_domains import outside_company
from procurement_api.models import Personnel, Process
from procurement_api.models.org import PART, TEAM
from procurement_api.models.personnel import DUTY_CODES, SOURCES
from procurement_api.org_tree import OrgTree
from procurement_api.org_tree import load as load_org
from procurement_api.personnel import EMS_FIELDS, _clean, employee_key

Row = dict[str, Any]
_PLACE_FIELDS = ("team", "part")


@dataclass
class Errors:
    items: list[Row] = field(default_factory=list)

    def add(self, key: str, fld: str | None, code: str, message: str) -> None:
        self.items.append({"key": key, "field": fld, "code": code, "message": message})


@dataclass
class Batch:
    #: Cleaned values by employee number; ``new`` rows also carry their EMS fields and source.
    rows: dict[str, Row]
    deletes: list[str]
    stored: dict[str, Personnel]
    tree: OrgTree
    errors: Errors = field(default_factory=Errors)


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _time(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return as_utc(value)
    text = _text(value)
    return as_utc(datetime.fromisoformat(text.replace("Z", "+00:00"))) if text else None


def _codes(value: Any) -> list[str]:
    items = value if isinstance(value, list) else []
    return list(dict.fromkeys(t for t in (_text(i).upper() for i in items) if t))


def addresses(text: str) -> list[str]:
    return [a.strip() for a in text.replace(",", ";").split(";") if a.strip()]


def _row(raw: Row, stored: Personnel | None, errors: Errors, key: str) -> Row | None:
    """The values to write: workflow fields; a new person's EMS fields and source too."""
    fields = ("role", "process", "processes", "notes", "is_active")
    if stored is None:
        fields = (*fields, "name", "sso_id", *EMS_FIELDS)
    try:
        row = _clean({k: raw[k] for k in fields if k in raw})
    except AppError as err:
        errors.add(key, None, err.code, err.detail)
        return None
    row.update({f: _text(raw.get(f)).upper() for f in _PLACE_FIELDS})
    row.update(duties=_codes(raw.get("duties")), cc="; ".join(addresses(_text(raw.get("cc")))))
    row["processes"] = row.get("processes", [])
    row["process"] = row.get("process", "")
    if stored is None:
        source = _text(raw.get("source")).upper() or "MANUAL"
        row["source"] = source if source in SOURCES else "MANUAL"
        if not row.get("name"):
            errors.add(key, "name", "NAME_REQUIRED", f"{key}: name is required.")
    row["_seen"] = raw.get("updated_at")
    return row


async def _read(db: AsyncSession, upserts: Iterable[Row], deletes: Iterable[str]) -> Batch:
    errors = Errors()
    rows: dict[str, Row] = {}
    stored = {p.employee_no: p for p in await db.scalars(select(Personnel))}
    for raw in upserts:
        try:
            key = employee_key(_text(raw.get("employee_no")))
        except AppError as err:
            errors.add(_text(raw.get("employee_no")), "employee_no", err.code, err.detail)
            continue
        if key in rows:
            errors.add(key, "employee_no", "DUPLICATE", f"{key} is twice in the batch.")
            continue
        row = _row(raw, stored.get(key), errors, key)
        if row is not None:
            rows[key] = row
    to_delete = list(dict.fromkeys(_text(d).upper() for d in deletes if _text(d)))
    for key in to_delete:
        if key in rows:
            errors.add(key, None, "DUPLICATE", f"{key} is both saved and deleted.")
        elif key not in stored:
            errors.add(key, None, "NOT_FOUND", f"{key} is not in the list.")
    return Batch(rows=rows, deletes=to_delete, stored=stored, tree=await load_org(db), errors=errors)


def _is(tree: OrgTree, code: str, level: str) -> bool:
    node = tree.nodes.get(code)
    return node is not None and node.level == level


def _check_place(batch: Batch) -> None:
    tree = batch.tree
    for key, row in batch.rows.items():
        team, part = row["team"], row["part"]
        if team and not _is(tree, team, TEAM):
            batch.errors.add(key, "team", "TEAM_UNKNOWN", f"{team} is not a team of the organisation.")
        if part and not (_is(tree, part, PART) and tree.team_of(part) == team):
            batch.errors.add(key, "part", "PART_NOT_IN_TEAM", f"{part} is not a part of team {team or '—'}.")


def _check_processes(batch: Batch, catalog: set[str]) -> None:
    for key, row in batch.rows.items():
        processes, current = row["processes"], row["process"]
        unknown = [p for p in processes if p not in catalog]
        if unknown:
            batch.errors.add(key, "processes", "PROCESS_UNKNOWN", f"Unknown process: {', '.join(unknown)}.")
        if row.get("role") == "ENGINEER" and row["part"]:
            allowed = set(batch.tree.processes_of(row["part"]))
            outside = [p for p in processes if p not in allowed]
            if outside:
                batch.errors.add(key, "processes", "PROCESSES_NOT_IN_PART",
                                 f"Not a process of part {row['part']}: {', '.join(outside)}.")
        if current and current not in processes:
            batch.errors.add(key, "process", "PROCESS_NOT_IN_LIST",
                             f"Process {current} is not one of the person's processes.")


def _check_duties(batch: Batch, domains: tuple[str, ...]) -> None:
    for key, row in batch.rows.items():
        unknown = [d for d in row["duties"] if d not in DUTY_CODES]
        if unknown:
            batch.errors.add(key, "duties", "DUTY_UNKNOWN", f"Unknown task: {', '.join(unknown)}.")
        cc = addresses(row["cc"])
        if cc and not domains:
            batch.errors.add(key, "cc", "MAIL_DOMAINS_NOT_SET", "MAIL_ALLOWED_DOMAINS is not set: no address can be checked.")
        elif outside := outside_company(cc, domains):
            batch.errors.add(key, "cc", "MAIL_OUTSIDE_COMPANY", f"Outside the company: {', '.join(outside)}.")


def _check_logins(batch: Batch) -> None:
    """One login name, one person: among the stored people (those kept) and the new ones."""
    owner = {p.sso_id: k for k, p in batch.stored.items() if p.sso_id and k not in batch.deletes}
    for key, row in batch.rows.items():
        login = row.get("sso_id")
        if not login or key in batch.stored:
            continue
        other = owner.setdefault(login, key)
        if other != key:
            batch.errors.add(key, "sso_id", "SSOID_TAKEN", f"Login name {login} already belongs to {other}.")


def _check_stale(batch: Batch) -> None:
    for key, row in batch.rows.items():
        obj, seen = batch.stored.get(key), _time(row["_seen"])
        if obj is not None and seen is not None and as_utc(obj.updated_at) != seen:
            batch.errors.add(key, None, "CONFLICT", f"{key} was changed since it was read. Reload it.")


def _check_dept(batch: Batch, dept: str | None) -> None:
    """An LEC: people of their department's teams or of no team, before and after."""
    if dept is None:
        return
    tree = batch.tree

    def outside(team: str) -> bool:
        return bool(team) and tree.dept_of(team) != dept

    for key, row in batch.rows.items():
        was = batch.stored.get(key)
        if outside(row["team"]) or (was is not None and outside(was.team)):
            batch.errors.add(key, "team", "PERSONNEL_OUT_OF_SCOPE", f"{key}: not a team of your department.")
    for key in batch.deletes:
        was = batch.stored.get(key)
        if was is not None and outside(was.team):
            batch.errors.add(key, None, "PERSONNEL_OUT_OF_SCOPE", f"{key}: not a team of your department.")


async def _write(db: AsyncSession, batch: Batch) -> dict[str, list[str]]:
    created: list[str] = []
    updated: list[str] = []
    for key, row in batch.rows.items():
        values = {k: v for k, v in row.items() if k != "_seen"}
        obj = batch.stored.get(key)
        if obj is None:
            synced = utcnow() if values.get("source") == "EMS" else None
            db.add(Personnel(employee_no=key, ems_synced_at=synced, **values))
            created.append(key)
            continue
        for name, value in values.items():
            setattr(obj, name, value)
        updated.append(key)
    for key in batch.deletes:
        await db.delete(batch.stored[key])
    await db.commit()
    return {"created": created, "updated": updated, "deleted": batch.deletes}


async def save(db: AsyncSession, upserts: Iterable[Row], deletes: Iterable[str],
               dept: str | None = None, domains: tuple[str, ...] = ()) -> dict[str, list[str]]:
    """Check every row; write all of them or nothing. ``dept``: the LEC's department (None: any);
    ``domains``: the company's mail domains, for ``cc``."""
    batch = await _read(db, upserts, deletes)
    _check_place(batch)
    _check_processes(batch, set(await db.scalars(select(Process.code))))
    _check_duties(batch, domains)
    _check_logins(batch)
    _check_stale(batch)
    _check_dept(batch, dept)
    if batch.errors.items:
        raise AppError(f"{len(batch.errors.items)} problem(s) in People; nothing was saved.",
                       code="PERSONNEL_INVALID", status_code=422, extra={"errors": batch.errors.items})
    return await _write(db, batch)
