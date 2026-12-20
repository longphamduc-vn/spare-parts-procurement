"""What the EBOM of a process says, computed when read (docs/plans/ebom-plan.md, section 4.5).

* A row is effective when its code has no item model, or one of its models is planned on the
  target's line for the process (``production_model.is_planned``).
* Required type R is met at target T when an effective row sits at T, below or above it, and its
  code (or a code of its substitute group) has the current name of one of R's categories as
  ``item.catalog_group``, or is in one of R's part groups.
* Warnings of a save: the same family on a target and above or below it; two codes of one part group
  on a target, none with an item model (every variant would count).
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_targets import MACHINE_LENGTH, Target, related
from procurement_api.models import (
    EbomReqCategory,
    EbomReqPartGroup,
    EbomReqTarget,
    EbomReqType,
    Item,
    ItemCategory,
    ProductionModel,
)
from procurement_api.parts_index import PartsIndex


@dataclass(frozen=True)
class RowRef:
    target_code: str
    item: str


@dataclass
class ReqType:
    id: int
    name: str
    note: str = ""
    #: ``item_category.catalog_group_id`` of its categories.
    categories: set[str] = field(default_factory=set)
    part_groups: set[int] = field(default_factory=set)
    targets: list[str] = field(default_factory=list)


@dataclass
class EvalData:
    targets: dict[str, Target]
    #: Line -> models planned on it for the process.
    planned: dict[str, set[str]]
    parts: PartsIndex
    #: Code -> ``item.catalog_group``.
    catalog_group_of: dict[str, str]
    #: ``catalog_group_id`` -> current name of the category.
    category_names: dict[str, str]


def is_effective(row: RowRef, data: EvalData) -> bool:
    models = data.parts.models_of.get(row.item)
    if not models:
        return True
    target = data.targets.get(row.target_code)
    return bool(models & data.planned.get(target.line_id if target else "", set()))


def matches(item: str, req: ReqType, data: EvalData) -> bool:
    names = {data.category_names[c] for c in req.categories if data.category_names.get(c)}
    for code in data.parts.family(item):
        if data.catalog_group_of.get(code) in names or data.parts.part_group_of.get(code) in req.part_groups:
            return True
    return False


def req_status(req: ReqType, rows: Iterable[RowRef], data: EvalData) -> dict[str, bool]:
    """For each target of ``req``: met or not."""
    hits = [r.target_code for r in rows if matches(r.item, req, data) and is_effective(r, data)]
    return {t: any(related(t, h) for h in hits) for t in req.targets}


def by_machine(rows: Iterable[RowRef]) -> dict[str, list[RowRef]]:
    out: dict[str, list[RowRef]] = {}
    for r in rows:
        out.setdefault(r.target_code[:MACHINE_LENGTH], []).append(r)
    return out


def related_duplicates(touched: Iterable[RowRef], rows: Iterable[RowRef],
                       parts: PartsIndex) -> list[tuple[RowRef, RowRef]]:
    """Rows of ``touched`` whose family also sits above or below them."""
    machines = by_machine(rows)
    out: list[tuple[RowRef, RowRef]] = []
    for r in touched:
        for o in machines.get(r.target_code[:MACHINE_LENGTH], []):
            if (o.target_code != r.target_code and related(o.target_code, r.target_code)
                    and parts.family_key(o.item) == parts.family_key(r.item)):
                out.append((r, o))
    return out


def unmodelled_variants(targets: Iterable[str], rows: Iterable[RowRef],
                        parts: PartsIndex) -> list[tuple[str, str, list[str]]]:
    """(target, part group, codes): two or more codes of one part group on a target, none with models."""
    on: dict[str, list[str]] = {}
    for r in rows:
        on.setdefault(r.target_code, []).append(r.item)
    out: list[tuple[str, str, list[str]]] = []
    for t in sorted(set(targets)):
        groups: dict[int, list[str]] = {}
        for code in on.get(t, []):
            if code in parts.part_group_of:
                groups.setdefault(parts.part_group_of[code], []).append(code)
        for gid, codes in groups.items():
            if len(codes) > 1 and not any(parts.models_of.get(c) for c in codes):
                out.append((t, parts.part_group_names.get(gid, str(gid)), sorted(codes)))
    return out


async def planned_models(db: AsyncSession, process_code: str) -> dict[str, set[str]]:
    stmt = select(ProductionModel).where(ProductionModel.process_code == process_code,
                                         ProductionModel.is_planned.is_(True))
    out: dict[str, set[str]] = {}
    for m in await db.scalars(stmt):
        out.setdefault(m.line_id, set()).add(m.model_code)
    return out


async def catalog_groups(db: AsyncSession, codes: Iterable[str]) -> dict[str, str]:
    wanted = sorted(set(codes))
    out: dict[str, str] = {}
    for start in range(0, len(wanted), 500):
        stmt = select(Item.item, Item.catalog_group).where(Item.item.in_(wanted[start:start + 500]))
        out.update({code: group for code, group in (await db.execute(stmt)).all()})
    return out


async def category_names(db: AsyncSession) -> dict[str, str]:
    rows = await db.execute(select(ItemCategory.catalog_group_id, ItemCategory.description))
    return {gid: name for gid, name in rows.all() if gid}


async def load_req_types(db: AsyncSession, process_code: str) -> dict[int, ReqType]:
    out = {t.id: ReqType(t.id, t.name, t.note)
           for t in await db.scalars(select(EbomReqType).where(EbomReqType.process_code == process_code))}
    if not out:
        return out
    ids = list(out)
    for c in await db.scalars(select(EbomReqCategory).where(EbomReqCategory.req_type_id.in_(ids))):
        out[c.req_type_id].categories.add(c.catalog_group_id)
    for p in await db.scalars(select(EbomReqPartGroup).where(EbomReqPartGroup.req_type_id.in_(ids))):
        out[p.req_type_id].part_groups.add(p.part_group_id)
    stmt = select(EbomReqTarget).where(EbomReqTarget.req_type_id.in_(ids)).order_by(EbomReqTarget.target_code)
    for t in await db.scalars(stmt):
        out[t.req_type_id].targets.append(t.target_code)
    return out
