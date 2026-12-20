"""The shared parts data, loaded once per request (docs/plans/ebom-plan.md, section 4.2).

``family`` is what an EBOM row stands for: the codes of its substitute group (they share one row and
one quantity), or the code alone. Two rows of one family on a target are refused.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.models import ItemModel, ItemPart, PartGroup, SubstituteGroup, SubstituteMember


@dataclass
class GroupInfo:
    id: str
    name: str
    direction: str
    note: str
    #: Codes in their order; ``primary`` is one of them.
    codes: list[str]
    primary: str


@dataclass
class PartsIndex:
    groups: dict[str, GroupInfo] = field(default_factory=dict)
    #: Code -> id of its substitute group.
    group_of: dict[str, str] = field(default_factory=dict)
    #: Code -> id of its part group.
    part_group_of: dict[str, int] = field(default_factory=dict)
    part_group_names: dict[int, str] = field(default_factory=dict)
    #: Code -> production models it is limited to (none: every model).
    models_of: dict[str, set[str]] = field(default_factory=dict)

    def family_key(self, code: str) -> str:
        gid = self.group_of.get(code)
        return f"group:{gid}" if gid else f"code:{code}"

    def family(self, code: str) -> list[str]:
        gid = self.group_of.get(code)
        return list(self.groups[gid].codes) if gid else [code]

    def set_groups(self, groups: dict[str, GroupInfo]) -> None:
        """Replace the substitute groups (as they will be after a save)."""
        self.groups = groups
        self.group_of = {c: g.id for g in groups.values() for c in g.codes}


async def load_groups(db: AsyncSession) -> dict[str, GroupInfo]:
    members: dict[str, list[SubstituteMember]] = {}
    stmt = select(SubstituteMember).order_by(SubstituteMember.group_id, SubstituteMember.sort_order,
                                             SubstituteMember.item)
    for m in await db.scalars(stmt):
        members.setdefault(m.group_id, []).append(m)
    out: dict[str, GroupInfo] = {}
    for g in await db.scalars(select(SubstituteGroup).order_by(SubstituteGroup.id)):
        mine = members.get(g.id, [])
        codes = [m.item for m in mine]
        primary = next((m.item for m in mine if m.is_primary), codes[0] if codes else "")
        out[g.id] = GroupInfo(g.id, g.name, g.direction, g.note, codes, primary)
    return out


async def load_parts(db: AsyncSession) -> PartsIndex:
    index = PartsIndex()
    index.set_groups(await load_groups(db))
    index.part_group_of = {p.item: p.part_group_id for p in await db.scalars(select(ItemPart))}
    index.part_group_names = {g.id: g.name for g in await db.scalars(select(PartGroup))}
    for m in await db.scalars(select(ItemModel)):
        index.models_of.setdefault(m.item, set()).add(m.model_code)
    return index
