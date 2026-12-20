"""Required types in a save of the EBOM of a process (docs/plans/ebom-plan.md, sections 4.3 and 5).

A type has a name (unique in the process, whatever its case), one or more categories
(``item_category.catalog_group_id``) and/or part groups, and the targets it is attached to. A new
type gets a negative id until it is written; its links point to that id.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from procurement_api.ebom_changes import Change, Problems, Values, stale
from procurement_api.models import EbomReqType

NAME_MAX = 100


@dataclass(frozen=True)
class ReqTypeData:
    #: None: a new type.
    id: int | None
    name: str
    note: str = ""
    categories: tuple[str, ...] = ()
    part_groups: tuple[int, ...] = ()
    targets: tuple[str, ...] = ()
    updated_at: str | None = None


Links = tuple[set[str], set[int], set[str]]


@dataclass
class ReqContext:
    process: str
    types: dict[int, EbomReqType]
    #: Stored categories, part groups and targets of each type.
    links: dict[int, Links]
    targets: set[str]
    #: ``catalog_group_id`` -> name of the categories that exist.
    categories: dict[str, str]
    part_groups: set[int]


_LINKS = (("ebom_req_category", "catalog_group_id"), ("ebom_req_part_group", "part_group_id"),
          ("ebom_req_target", "target_code"))


def _link_changes(ctx: ReqContext, rid: int, before: Links, after: Links) -> list[Change]:
    out: list[Change] = []
    for i, (entity, column) in enumerate(_LINKS):
        old: set[Any] = before[i]
        new: set[Any] = after[i]
        target = column == "target_code"
        for v in sorted(new - old, key=str):
            out.append(Change(entity, {"req_type_id": rid, column: v}, None, {}, process_code=ctx.process,
                              target_code=str(v) if target else ""))
        for v in sorted(old - new, key=str):
            out.append(Change(entity, {"req_type_id": rid, column: v}, {}, None, process_code=ctx.process,
                              target_code=str(v) if target else ""))
    return out


def _check_values(ctx: ReqContext, data: ReqTypeData, problems: Problems) -> bool:
    label = data.name or str(data.id)
    before = len(problems.items)
    if not data.name or len(data.name) > NAME_MAX:
        problems.add(label, "name", "REQUIRED", f"A required type needs a name of 1 to {NAME_MAX} characters.")
    if not data.categories and not data.part_groups:
        problems.add(label, "categories", "SOURCE_REQUIRED", "A required type needs a category or a part group.")
    if unknown := [c for c in data.categories if c not in ctx.categories]:
        problems.add(label, "categories", "UNKNOWN_CATEGORY", f"Unknown categories: {', '.join(unknown)}.")
    if unknown_groups := [str(g) for g in data.part_groups if g not in ctx.part_groups]:
        problems.add(label, "part_groups", "UNKNOWN_PART_GROUP", f"Unknown part groups: {', '.join(unknown_groups)}.")
    if unknown_targets := [t for t in data.targets if t not in ctx.targets]:
        problems.add(label, "targets", "TARGET_UNKNOWN",
                     f"Not targets of process {ctx.process}: {', '.join(unknown_targets)}.")
    return len(problems.items) == before


def _stored(ctx: ReqContext, data: ReqTypeData, problems: Problems) -> EbomReqType | None | bool:
    """The stored type an upsert changes; None for a new one; False when it cannot be saved."""
    if data.id is None:
        return None
    stored = ctx.types.get(data.id)
    if stored is None:
        problems.add(str(data.id), None, "NOT_FOUND", f"Required type {data.id} is not in process {ctx.process}.")
        return False
    if stale(stored, data.updated_at):
        problems.add(str(data.id), None, "CONFLICT",
                     f"Required type {stored.name} was changed by {stored.updated_by or 'someone'}. Reload it.")
        return False
    return stored


def _upsert(ctx: ReqContext, data: ReqTypeData, rid: int, stored: EbomReqType | None) -> list[Change]:
    new: Values = {"process_code": ctx.process, "name": data.name, "note": data.note}
    old: Values | None = None
    if stored is not None:
        old = {"process_code": stored.process_code, "name": stored.name, "note": stored.note}
    out = [Change("ebom_req_type", {"id": rid}, old, new, process_code=ctx.process)] if old != new else []
    before = ctx.links.get(rid, (set(), set(), set()))
    after: Links = (set(data.categories), set(data.part_groups), set(data.targets))
    return out + _link_changes(ctx, rid, before, after)


def _delete(ctx: ReqContext, rid: int, problems: Problems) -> list[Change]:
    stored = ctx.types.get(rid)
    if stored is None:
        problems.add(str(rid), None, "NOT_FOUND", f"Required type {rid} is not in process {ctx.process}.")
        return []
    links = _link_changes(ctx, rid, ctx.links.get(rid, (set(), set(), set())), (set(), set(), set()))
    old = {"process_code": stored.process_code, "name": stored.name, "note": stored.note}
    return [*links, Change("ebom_req_type", {"id": rid}, old, None, process_code=ctx.process)]


def req_type_changes(ctx: ReqContext, upserts: list[ReqTypeData], deletes: list[int],
                     problems: Problems) -> list[Change]:
    out: list[Change] = []
    changing = {d.id for d in upserts if d.id is not None} | set(deletes)
    names = {t.name.lower(): t.id for t in ctx.types.values() if t.id not in changing}
    temp = 0
    for data in upserts:
        stored = _stored(ctx, data, problems)
        if stored is False or not _check_values(ctx, data, problems):
            continue
        if data.id is None:
            temp -= 1
        rid = data.id if data.id is not None else temp
        if names.get(data.name.lower(), rid) != rid:
            problems.add(data.name, "name", "DUPLICATE_NAME", f"Process {ctx.process} already has a type {data.name}.")
            continue
        names[data.name.lower()] = rid
        out += _upsert(ctx, data, rid, stored if isinstance(stored, EbomReqType) else None)
    for rid in dict.fromkeys(deletes):
        if rid in {d.id for d in upserts}:
            problems.add(str(rid), None, "DUPLICATE", f"Required type {rid} is both saved and deleted.")
            continue
        out += _delete(ctx, rid, problems)
    return out
