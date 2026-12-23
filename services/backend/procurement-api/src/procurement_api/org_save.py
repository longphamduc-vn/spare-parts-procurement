"""Saving the organisation tree in batches: check the whole tree as it will be, then write it.

A batch (``POST /api/v1/org/bulk``) carries nodes to add or change and codes to delete. Nothing is
saved when one rule fails; ``ORG_INVALID`` lists every problem as ``{key, field, code, message}``.

Rules (what a foreign key cannot hold):

* a plant has no parent; any other node's parent is one level up (Plant > Department > Team >
  Part > Unit);
* ``budget_code`` is the node itself, one of its ancestors or a team of its plant;
* plants and departments have no processes of their own; a part's or unit's are inside its team's;
* a node still used (children, EM Nos, people, requisitions, rules, common items) is not deleted;
* an LEC (``master.org.edit`` scope ``DEPT``) changes only teams, parts and units of their
  department; the budget needs ``master.budget.edit``.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import org_tree
from procurement_api.auth.sessions import as_utc
from procurement_api.errors import AppError, ForbiddenError
from procurement_api.models import (
    CommonItem,
    Equipment,
    Org,
    OrgProcess,
    Person,
    Process,
    ReplenishmentDoc,
    Requisition,
)
from procurement_api.models.org import ORG_LEVELS, PART, PLANT, TEAM, UNIT
from procurement_api.org_tree import Node, OrgTree

Row = dict[str, Any]
_NO_OWN_PROCESSES = ORG_LEVELS[:2]


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _codes(value: Any) -> list[str] | None:
    if value is None:
        return None
    items = value if isinstance(value, list) else str(value).replace(";", ",").split(",")
    return list(dict.fromkeys(c for c in (_text(i).upper() for i in items) if c))


def clean(raw: Row) -> Row:
    """A node as sent; ``processes`` None keeps the stored ones."""
    return {"code": _text(raw.get("code")).upper(), "level": _text(raw.get("level")).upper(),
            "parent_code": _text(raw.get("parent_code")).upper() or None,
            "ems_code": _text(raw.get("ems_code")) or None, "ems_name": _text(raw.get("ems_name")),
            "budget_code": _text(raw.get("budget_code")).upper() or None,
            "is_active": bool(raw.get("is_active", True)), "note": _text(raw.get("note")),
            "processes": _codes(raw.get("processes")), "updated_at": raw.get("updated_at")}


@dataclass
class Errors:
    items: list[Row] = field(default_factory=list)

    def add(self, key: str, fld: str | None, code: str, message: str) -> None:
        self.items.append({"key": key, "field": fld, "code": code, "message": message})


@dataclass(frozen=True)
class Limits:
    """What the user may change: ``dept`` their department only (None: anything), the budget."""

    dept: str | None = None
    budget_edit: bool = True


@dataclass
class Batch:
    rows: dict[str, Row]
    deletes: list[str]
    stored: dict[str, Org]
    before: OrgTree
    after: OrgTree = field(default_factory=OrgTree)
    errors: Errors = field(default_factory=Errors)


async def save(db: AsyncSession, upserts: Iterable[Row], deletes: Iterable[str], user: str,
               limits: Limits = Limits()) -> dict[str, list[str]]:
    """Check every rule on the tree as it will be; write all of it or nothing."""
    batch = await _read(db, upserts, deletes)
    batch.after = _after(batch)
    _check_tree(batch.after, batch.errors)
    _check_processes(batch, set(await db.scalars(select(Process.code))))
    _check_stale(batch)
    for code in batch.deletes:
        await _check_unused(db, batch, code)
    _check_limits(batch, limits)
    _drop_orphan_errors(batch)
    if batch.errors.items:
        raise AppError(f"{len(batch.errors.items)} problem(s) in the organisation; nothing was saved.",
                       code="ORG_INVALID", status_code=422, extra={"errors": batch.errors.items})
    return await _write(db, batch, user)


async def _read(db: AsyncSession, upserts: Iterable[Row], deletes: Iterable[str]) -> Batch:
    errors = Errors()
    rows: dict[str, Row] = {}
    for raw in upserts:
        row = clean(raw)
        key = row["code"]
        if not key:
            errors.add("", "code", "REQUIRED", "code is required.")
            continue
        if key in rows:
            errors.add(key, "code", "DUPLICATE", f"{key} is twice in the batch.")
        rows[key] = row
    to_delete = [c for c in dict.fromkeys(_text(d).upper() for d in deletes) if c]
    for key in to_delete:
        if key in rows:
            errors.add(key, "code", "DUPLICATE", f"{key} is both saved and deleted.")
    stored = {o.code: o for o in (await db.scalars(select(Org))).all()}
    before = org_tree.build(stored.values(), (await db.scalars(select(OrgProcess))).all())
    return Batch(rows=rows, deletes=to_delete, stored=stored, before=before, errors=errors)


def _drop_orphan_errors(batch: Batch) -> None:
    """Nodes left below a deleted one break the tree too: the IN_USE of the deleted node says it once."""
    orphans = {c for c in batch.after.nodes
               if c not in batch.rows and set(batch.before.ancestors(c)) & set(batch.deletes)}
    batch.errors.items = [e for e in batch.errors.items if e["key"] not in orphans]


def _after(batch: Batch) -> OrgTree:
    nodes = {c: n for c, n in batch.before.nodes.items() if c not in batch.deletes}
    processes = {c: p for c, p in batch.before.processes.items() if c not in batch.deletes}
    for code, row in batch.rows.items():
        nodes[code] = Node(code=code, level=row["level"], parent_code=row["parent_code"], ems_code=row["ems_code"],
                           budget_code=row["budget_code"], is_active=row["is_active"], note=row["note"])
        if row["processes"] is not None:
            processes[code] = row["processes"]
    return OrgTree(nodes=nodes, processes={c: p for c, p in processes.items() if p})


def _check_tree(tree: OrgTree, errors: Errors) -> None:
    for code, node in tree.nodes.items():
        if node.level not in ORG_LEVELS:
            errors.add(code, "level", "INVALID", f"level: one of {', '.join(ORG_LEVELS)}.")
            continue
        _check_parent(tree, node, errors)
        if node.budget_code and node.budget_code not in tree.budget_choices(code):
            errors.add(code, "budget_code", "INVALID",
                       f"Budget {node.budget_code}: the node itself, a node above it or a team of its plant.")


def _check_parent(tree: OrgTree, node: Node, errors: Errors) -> None:
    if node.level == PLANT:
        if node.parent_code:
            errors.add(node.code, "parent_code", "INVALID", "A plant has no parent.")
        return
    above = ORG_LEVELS[ORG_LEVELS.index(node.level) - 1]
    parent = tree.nodes.get(node.parent_code or "")
    if parent is None:
        errors.add(node.code, "parent_code", "UNKNOWN_REFERENCE" if node.parent_code else "REQUIRED",
                   f"A {node.level.lower()} needs a {above.lower()} as parent.")
    elif parent.level != above:
        errors.add(node.code, "parent_code", "INVALID",
                   f"The parent of a {node.level.lower()} is a {above.lower()}, not a {parent.level.lower()}.")


def _check_processes(batch: Batch, known: set[str]) -> None:
    tree = batch.after
    for code, codes in tree.processes.items():
        node = tree.nodes.get(code)
        if node is None:
            continue
        unknown = [p for p in codes if p not in known]
        if unknown:
            batch.errors.add(code, "processes", "UNKNOWN_REFERENCE", f"Unknown process: {', '.join(unknown)}.")
        if node.level in _NO_OWN_PROCESSES:
            batch.errors.add(code, "processes", "INVALID",
                             f"A {node.level.lower()} has no processes of its own: set them on its teams.")
        elif node.level in (PART, UNIT):
            team = tree.processes.get(tree.team_of(code), [])
            outside = [p for p in codes if p not in team]
            if outside:
                batch.errors.add(code, "processes", "OUTSIDE_TEAM",
                                 f"Not a process of the team: {', '.join(outside)}.")


def _parse_time(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        return as_utc(datetime.fromisoformat(str(value).replace("Z", "+00:00")))
    except ValueError:
        return None


def _check_stale(batch: Batch) -> None:
    for code, row in batch.rows.items():
        obj, seen = batch.stored.get(code), _parse_time(row["updated_at"])
        if obj is not None and seen is not None and as_utc(obj.updated_at) != seen:
            batch.errors.add(code, None, "CONFLICT",
                             f"{code} was changed by {obj.updated_by or 'someone'} since it was read. Reload it.")
    for code in batch.deletes:
        if code not in batch.stored:
            batch.errors.add(code, None, "NOT_FOUND", f"{code} does not exist.")


async def _count(db: AsyncSession, column: Any, value: str) -> int:
    return int(await db.scalar(select(func.count()).where(column == value)) or 0)


async def _check_unused(db: AsyncSession, batch: Batch, code: str) -> None:
    used = [f"{c}" for c in batch.before.children(code) if c not in batch.deletes]
    for column, what in ((Equipment.team_code, "EM No"), (Person.org_code, "people"),
                         (Requisition.team, "requisitions"), (ReplenishmentDoc.team, "rules"),
                         (CommonItem.dept_code, "common items")):
        if n := await _count(db, column, code):
            used.append(f"{n} {what}")
    if used:
        batch.errors.add(code, None, "IN_USE", f"{code} is used by {', '.join(used[:5])}"
                         f"{' and more' if len(used) > 5 else ''}. Make it inactive instead.")


def _check_limits(batch: Batch, limits: Limits) -> None:
    touched = list(batch.rows) + batch.deletes
    if limits.dept is not None:
        for code in touched:
            levels = {t.nodes[code].level for t in (batch.before, batch.after) if code in t.nodes}
            depts = {t.dept_of(code) for t in (batch.before, batch.after) if code in t.nodes}
            if levels & set(_NO_OWN_PROCESSES) or depts != {limits.dept} or not limits.dept:
                batch.errors.add(code, None, "OUT_OF_SCOPE",
                                 f"You change only teams, parts and units of your department ({limits.dept or '-'}).")
    if not limits.budget_edit:
        changed = [c for c, row in batch.rows.items()
                   if row["budget_code"] != (batch.stored[c].budget_code if c in batch.stored else None)]
        if changed:
            raise ForbiddenError(f"Only ADMIN changes the budget ({', '.join(changed)}).",
                                 code="BUDGET_EDIT_FORBIDDEN")


# The columns a batch row writes as sent.
_STORED = ("level", "parent_code", "ems_code", "ems_name", "budget_code", "is_active", "note")


async def _write(db: AsyncSession, batch: Batch, user: str) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {"created": [], "updated": [], "deleted": []}
    depth = ORG_LEVELS.index
    for code in sorted(batch.deletes, key=lambda c: -depth(batch.before.nodes[c].level)):
        await db.execute(delete(Org).where(Org.code == code))
        await db.flush()
        result["deleted"].append(code)
    for code in sorted(batch.rows, key=lambda c: depth(batch.rows[c]["level"])):
        row = batch.rows[code]
        values = {k: row[k] for k in _STORED}
        obj = batch.stored.get(code)
        if obj is None:
            db.add(Org(code=code, updated_by=user, **values))
            result["created"].append(code)
        else:
            for name, value in {**values, "updated_by": user}.items():
                setattr(obj, name, value)
            result["updated"].append(code)
        await db.flush()
        if row["processes"] is not None:
            await _write_processes(db, code, row["level"], row["processes"])
    await db.commit()
    return result


async def _write_processes(db: AsyncSession, code: str, level: str, codes: list[str]) -> None:
    await db.execute(delete(OrgProcess).where(OrgProcess.org_code == code))
    for i, process in enumerate(codes):
        db.add(OrgProcess(org_code=code, process_code=process, sort_order=i if level == TEAM else None))
    await db.flush()


def node_out(tree: OrgTree, obj: Org) -> Row:
    """A node as the API returns it, with what the tree derives."""
    code = obj.code
    return {"code": code, "level": obj.level, "parent_code": obj.parent_code, "ems_code": obj.ems_code,
            "ems_name": obj.ems_name,
            "budget_code": obj.budget_code, "is_active": obj.is_active, "note": obj.note,
            "processes": tree.processes_of(code), "own_processes": list(tree.processes.get(code, [])),
            "team_code": tree.team_of(code), "dept_code": tree.dept_of(code),
            "effective_budget_code": tree.budget_of(code), "updated_by": obj.updated_by,
            "created_at": as_utc(obj.created_at).isoformat() if obj.created_at else None,
            "updated_at": as_utc(obj.updated_at).isoformat() if obj.updated_at else None}


async def list_nodes(db: AsyncSession) -> list[Row]:
    rows = (await db.scalars(select(Org))).all()
    tree = org_tree.build(rows, (await db.scalars(select(OrgProcess))).all())
    depth = ORG_LEVELS.index
    ordered = sorted(rows, key=lambda o: (depth(o.level) if o.level in ORG_LEVELS else 9, o.code))
    return [node_out(tree, o) for o in ordered]
