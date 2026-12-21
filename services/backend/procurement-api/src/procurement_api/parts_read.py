"""Reading the shared parts data for the Parts tab (docs/plans/ebom-plan.md, section 8.3).

The codes in use of a process (its codes and the codes on its targets; every process when none is
given, plus the codes with parts data) with their details, part group, models, substitute group and
where they are used; the part groups with what uses them; every substitute group; and the models of
Settings › Models with the lines that plan them, so the screen can flag item models on no line.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_read import ItemInfo, item_infos
from procurement_api.models import (
    EbomProcessItem,
    EbomReqPartGroup,
    EbomRow,
    ItemModel,
    ItemPart,
    PartGroup,
    ProductionModel,
    SubstituteGroup,
)
from procurement_api.parts_index import GroupInfo, load_parts


@dataclass
class PartCode(ItemInfo):
    #: Rows holding the code: in the process asked, else in every process.
    targets: int = 0
    processes: list[str] = field(default_factory=list)
    #: A code of the process asked (``ebom_process_item``).
    process_code: bool = False
    #: ``updated_at`` of its part group, sent back when changing it.
    part_updated_at: datetime | None = None


@dataclass
class PartMember:
    item: str
    updated_at: datetime


@dataclass
class PartGroupView:
    id: int
    name: str
    category: str
    note: str
    codes: list[PartMember]
    #: Rows, in every process, holding one of its codes.
    targets: int
    required_types: int
    updated_at: datetime
    updated_by: str


@dataclass
class GroupView(GroupInfo):
    version: int = 1
    created_by: str = ""
    updated_at: datetime | None = None
    updated_by: str = ""


@dataclass
class ModelView:
    model_code: str
    #: Lines where it is planned, and where it is kept without a plan.
    lines: list[str] = field(default_factory=list)
    idle_lines: list[str] = field(default_factory=list)


@dataclass
class PartsView:
    codes: list[PartCode]
    substitute_groups: list[GroupView]
    models: list[ModelView]


async def _uses(db: AsyncSession, process: str | None) -> tuple[dict[str, set[str]], dict[str, int], set[str]]:
    """Processes using each code, rows per code (in ``process`` when given), codes of ``process``."""
    processes: dict[str, set[str]] = defaultdict(set)
    rows: dict[str, int] = defaultdict(int)
    for p, code, n in await db.execute(select(EbomRow.process_code, EbomRow.item, func.count())
                                       .group_by(EbomRow.process_code, EbomRow.item)):
        processes[code].add(p)
        if process is None or p == process:
            rows[code] += n
    own: set[str] = set()
    for p, code in await db.execute(select(EbomProcessItem.process_code, EbomProcessItem.item)):
        processes[code].add(p)
        if p == process:
            own.add(code)
    return processes, rows, own


async def read_parts(db: AsyncSession, process: str | None) -> PartsView:
    parts = await load_parts(db)
    processes, rows, own = await _uses(db, process)
    if process is None:
        codes = set(processes) | set(parts.part_group_of) | set(parts.models_of)
    else:
        codes = {c for c, used in processes.items() if process in used}
    links = {p.item: p for p in await db.scalars(select(ItemPart))}
    out = [PartCode(**vars(info), targets=rows.get(info.item, 0), processes=sorted(processes.get(info.item, ())),
                    process_code=info.item in own,
                    part_updated_at=links[info.item].updated_at if info.item in links else None)
           for info in await item_infos(db, codes, parts)]
    return PartsView(out, await substitute_groups(db), await models(db))


async def substitute_groups(db: AsyncSession) -> list[GroupView]:
    parts = await load_parts(db)
    stored = {g.id: g for g in await db.scalars(select(SubstituteGroup))}
    return [GroupView(**vars(g), version=stored[g.id].version, created_by=stored[g.id].created_by,
                      updated_at=stored[g.id].updated_at, updated_by=stored[g.id].updated_by)
            for g in sorted(parts.groups.values(), key=lambda x: x.name.lower()) if g.id in stored]


async def models(db: AsyncSession) -> list[ModelView]:
    out: dict[str, ModelView] = {}
    stmt = select(ProductionModel).order_by(ProductionModel.model_code, ProductionModel.line_id)
    for m in await db.scalars(stmt):
        view = out.setdefault(m.model_code, ModelView(m.model_code))
        lines = view.lines if m.is_planned else view.idle_lines
        if m.line_id not in lines:
            lines.append(m.line_id)
    for code in await db.scalars(select(ItemModel.model_code).distinct()):
        out.setdefault(code, ModelView(code))
    return sorted(out.values(), key=lambda v: v.model_code.lower())


async def part_groups(db: AsyncSession) -> list[PartGroupView]:
    members: dict[int, list[PartMember]] = defaultdict(list)
    for p in await db.scalars(select(ItemPart).order_by(ItemPart.item)):
        members[p.part_group_id].append(PartMember(p.item, p.updated_at))
    counted = {gid: n for gid, n in await db.execute(select(ItemPart.part_group_id, func.count(EbomRow.id))
                                                     .join(EbomRow, EbomRow.item == ItemPart.item)
                                                     .group_by(ItemPart.part_group_id))}
    types = {gid: n for gid, n in await db.execute(select(EbomReqPartGroup.part_group_id, func.count())
                                                   .group_by(EbomReqPartGroup.part_group_id))}
    groups = await db.scalars(select(PartGroup).order_by(func.lower(PartGroup.name)))
    return [PartGroupView(g.id, g.name, g.category, g.note, members.get(g.id, []), counted.get(g.id, 0),
                          types.get(g.id, 0), g.updated_at, g.updated_by) for g in groups]
