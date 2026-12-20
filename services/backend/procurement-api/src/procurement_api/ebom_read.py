"""Reading the EBOM of a process for the Register tab (docs/plans/ebom-plan.md, sections 4.5 and 8.2).

One read gives what the screen computes from: the targets (machines, units and assemblies, with
their similar key), the models planned per line, the codes of the process with how often they are
placed, every row with its effective flag, the required types with their status per target, and
the details of every code shown (``item_infos``, its substitute codes included).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_eval import (
    EvalData,
    RowRef,
    category_names,
    is_effective,
    load_req_types,
    planned_models,
    req_status,
)
from procurement_api.ebom_targets import Target, load_targets
from procurement_api.errors import NotFoundError
from procurement_api.models import EbomProcessItem, EbomReqType, EbomRow, Item, ItemStatus, Process
from procurement_api.parts_index import GroupInfo, PartsIndex, load_parts

CHUNK = 500


@dataclass
class ItemInfo:
    item: str
    #: In the item catalogue (``item``); a code of an old substitute group may not be.
    known: bool = False
    desc: str = ""
    catalog_group: str = ""
    maker: str = ""
    model: str = ""
    stop_po: bool = False
    disuse: bool = False
    onhand: float | None = None
    available: float | None = None
    part_group_id: int | None = None
    models: list[str] = field(default_factory=list)
    substitute_group_id: str | None = None


@dataclass
class ProcessCode:
    item: str
    note: str
    #: Rows of the process holding the code or one of its substitute codes.
    placed: int
    updated_at: datetime
    updated_by: str


@dataclass
class RowView:
    target_code: str
    item: str
    qty: int
    note: str
    #: The code has no item model, or one of its models is planned on the target's line.
    effective: bool
    updated_at: datetime
    updated_by: str


@dataclass
class ReqTarget:
    target_code: str
    met: bool


@dataclass
class ReqTypeView:
    id: int
    name: str
    note: str
    categories: list[str]
    part_groups: list[int]
    targets: list[ReqTarget]
    updated_at: datetime
    updated_by: str


@dataclass
class ProcessView:
    process: str
    targets: list[Target]
    #: Line -> models planned on it for the process.
    planned: dict[str, list[str]]
    codes: list[ProcessCode]
    rows: list[RowView]
    req_types: list[ReqTypeView]
    items: list[ItemInfo]
    substitute_groups: list[GroupInfo]


async def by_code(db: AsyncSession, model: Any, codes: Iterable[str]) -> dict[str, Any]:
    """Rows of a table keyed by its ``item`` column, read in chunks."""
    wanted = sorted(set(codes))
    out: dict[str, Any] = {}
    for start in range(0, len(wanted), CHUNK):
        out.update({r.item: r for r in await db.scalars(select(model).where(model.item.in_(wanted[start:start + CHUNK])))})
    return out


def _info(code: str, item: Item | None, status: ItemStatus | None, parts: PartsIndex) -> ItemInfo:
    info = ItemInfo(code, part_group_id=parts.part_group_of.get(code), models=sorted(parts.models_of.get(code, ())),
                    substitute_group_id=parts.group_of.get(code))
    if item is not None:
        info.known, info.desc, info.catalog_group = True, item.item_desc, item.catalog_group
        info.maker, info.model = item.maker, item.model
    if status is not None:
        info.stop_po, info.disuse = status.stop_po, status.disuse
        info.onhand, info.available = status.onhand_qty, status.available_qty
    return info


async def item_infos(db: AsyncSession, codes: Iterable[str], parts: PartsIndex) -> list[ItemInfo]:
    """Details of the codes and of their substitute codes."""
    wanted = {c for code in codes for c in parts.family(code)}
    items = await by_code(db, Item, wanted)
    statuses = await by_code(db, ItemStatus, wanted)
    return [_info(c, items.get(c), statuses.get(c), parts) for c in sorted(wanted)]


def _req_views(types: dict[int, Any], stored: dict[int, EbomReqType], refs: list[RowRef],
               data: EvalData) -> list[ReqTypeView]:
    out: list[ReqTypeView] = []
    for rid, t in sorted(types.items(), key=lambda x: x[1].name.lower()):
        status = req_status(t, refs, data)
        out.append(ReqTypeView(rid, t.name, t.note, sorted(t.categories), sorted(t.part_groups),
                               [ReqTarget(code, status[code]) for code in t.targets],
                               stored[rid].updated_at, stored[rid].updated_by))
    return out


async def check_process(db: AsyncSession, process_code: str) -> str:
    process = process_code.strip().upper()
    if await db.get(Process, process) is None:
        raise NotFoundError(f"Process {process} not found.", code="EBOM_PROCESS_NOT_FOUND")
    return process


async def read_process(db: AsyncSession, process_code: str) -> ProcessView:
    process = await check_process(db, process_code)
    targets = await load_targets(db, process)
    parts = await load_parts(db)
    rows = list(await db.scalars(select(EbomRow).where(EbomRow.process_code == process)
                                 .order_by(EbomRow.target_code, EbomRow.item)))
    codes = list(await db.scalars(select(EbomProcessItem).where(EbomProcessItem.process_code == process)
                                  .order_by(EbomProcessItem.item)))
    infos = await item_infos(db, {r.item for r in rows} | {c.item for c in codes}, parts)
    planned = await planned_models(db, process)
    data = EvalData(targets, planned, parts, {i.item: i.catalog_group for i in infos}, await category_names(db))
    refs = [RowRef(r.target_code, r.item) for r in rows]
    placed = Counter(parts.family_key(r.item) for r in rows)
    stored = {t.id: t for t in await db.scalars(select(EbomReqType).where(EbomReqType.process_code == process))}
    group_ids = {i.substitute_group_id for i in infos if i.substitute_group_id}
    return ProcessView(
        process=process, targets=sorted(targets.values(), key=lambda t: t.code),
        planned={line: sorted(models) for line, models in sorted(planned.items())},
        codes=[ProcessCode(c.item, c.note, placed[parts.family_key(c.item)], c.updated_at, c.updated_by) for c in codes],
        rows=[RowView(r.target_code, r.item, r.qty, r.note, is_effective(ref, data), r.updated_at, r.updated_by)
              for r, ref in zip(rows, refs, strict=True)],
        req_types=_req_views(await load_req_types(db, process), stored, refs, data),
        items=infos, substitute_groups=[parts.groups[g] for g in sorted(group_ids)],
    )
