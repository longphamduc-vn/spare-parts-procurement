"""Registering the codes of a process from a list (docs/plans/ebom/HANDOFF.md, step "codes first").

Each line gives a code, and may give its part group (the file's sub category), the category of that
group and the production models of the code. The import adds the codes to the process, files them
in their part groups (a group missing is created), sets the categories and adds the models: one
save, recorded and undone as a whole. It never removes anything: a code's other models stay.

A category left empty takes the EMS catalog group of the group's first code, for a new group or one
with no category yet; one group given two categories is refused. A code whose substitute is already
a code of the process is filed but not added again (one code of the process per substitute family).
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_access import check_process
from procurement_api.ebom_changes import (
    Change,
    Effects,
    Problems,
    SaveMeta,
    SaveResult,
    Values,
    commit_changes,
    iso,
)
from procurement_api.ebom_save import known_items, status_warnings
from procurement_api.errors import NotFoundError
from procurement_api.models import EbomProcessItem, Item, ItemPart, PartGroup, Process
from procurement_api.parts_index import PartsIndex, load_parts
from procurement_api.parts_save import ItemPartData, PartGroupData, PartsChange, parts_changes
from procurement_api.requisitions import Actor


@dataclass(frozen=True)
class ImportLine:
    item: str
    #: Part group name; empty: the code's part group is left as it is.
    group: str = ""
    category: str = ""
    models: tuple[str, ...] = ()


@dataclass
class _Code:
    group: str = ""
    category: str = ""
    models: list[str] = field(default_factory=list)


def _merge(lines: list[ImportLine], problems: Problems) -> dict[str, _Code]:
    """One entry per code: its lines' models together, one part group."""
    out: dict[str, _Code] = {}
    for line in lines:
        code = line.item.strip().upper()
        if not code:
            continue
        entry = out.setdefault(code, _Code())
        group, category = line.group.strip(), line.category.strip()
        if group and entry.group and group.lower() != entry.group.lower():
            problems.add(code, "group", "DUPLICATE", f"{code} is given two part groups: {entry.group} and {group}.")
        entry.group = entry.group or group
        entry.category = entry.category or category
        entry.models.extend(m for m in (x.strip() for x in line.models) if m and m not in entry.models)
    return out


def _group_categories(codes: dict[str, _Code], problems: Problems) -> dict[str, tuple[str, str]]:
    """Part group (lower case) -> (name as written, category given or '')."""
    out: dict[str, tuple[str, str]] = {}
    for code, entry in codes.items():
        if not entry.group:
            continue
        name, category = out.get(entry.group.lower(), (entry.group, ""))
        if entry.category and category and entry.category.lower() != category.lower():
            problems.add(code, "category", "CATEGORY_CONFLICT",
                         f"Part group {name} is given two categories: {category} and {entry.category}.")
        out[entry.group.lower()] = (name, category or entry.category)
    return out


async def _catalog_groups(db: AsyncSession, codes: list[str]) -> dict[str, str]:
    rows = await db.execute(select(Item.item, Item.catalog_group).where(Item.item.in_(codes)))
    return {item: group for item, group in rows.all()}


async def _parts_change(db: AsyncSession, codes: dict[str, _Code], groups: dict[str, tuple[str, str]],
                        parts: PartsIndex) -> PartsChange:
    stored = {g.name.lower(): g for g in await db.scalars(select(PartGroup))}
    filed = {p.item: p for p in await db.scalars(select(ItemPart).where(ItemPart.item.in_(list(codes))))}
    catalog = await _catalog_groups(db, list(codes))
    change = PartsChange()
    for key, (name, category) in groups.items():
        first = next(c for c, e in codes.items() if e.group.lower() == key)
        group = stored.get(key)
        if group is None:
            change.part_groups.append(PartGroupData(None, name, category=category or catalog.get(first, "")))
        elif (category and category != group.category) or (not category and not group.category):
            change.part_groups.append(PartGroupData(group.id, group.name, group.note, iso(group.updated_at),
                                                    category=category or catalog.get(first, "")))
    for code, entry in codes.items():
        group = stored.get(entry.group.lower())
        part = filed.get(code)
        if entry.group and not (part and group and part.part_group_id == group.id):
            change.item_parts.append(ItemPartData(code, entry.group, iso(part.updated_at) if part else None))
        have = parts.models_of.get(code, set())
        change.model_adds.extend((code, m) for m in entry.models if m not in have)
    return change


def _process_items(process: str, codes: dict[str, _Code], held: set[str], parts: PartsIndex,
                   warnings: list[Values]) -> list[Change]:
    families = {parts.family_key(c): c for c in sorted(held)}
    out: list[Change] = []
    for code in codes:
        if code in held:
            continue
        family = parts.family_key(code)
        if family in families:
            warnings.append({"key": code, "field": "item", "code": "ALREADY_COVERED",
                             "message": f"{code} and {families[family]} are substitutes: only "
                                        f"{families[family]} is a code of {process}."})
            continue
        families[family] = code
        out.append(Change("ebom_process_item", {"process_code": process, "item": code}, None, {"note": ""},
                          process_code=process, item=code))
    return out


async def import_codes(db: AsyncSession, actor: Actor, process_code: str, lines: list[ImportLine],
                       meta: SaveMeta) -> SaveResult:
    process = process_code.strip().upper()
    check_process(actor, process)
    if await db.get(Process, process) is None:
        raise NotFoundError(f"Process {process} not found.", code="EBOM_PROCESS_NOT_FOUND")
    problems = Problems()
    codes = _merge(lines, problems)
    for code in sorted(set(codes) - await known_items(db, set(codes))):
        problems.add(code, "item", "ITEM_UNKNOWN", f"{code} is not in the item catalogue: look it up in EMS first.")
    groups = _group_categories(codes, problems)
    problems.raise_if_any(f"code list of {process}")
    parts = await load_parts(db)
    held = set(await db.scalars(select(EbomProcessItem.item).where(EbomProcessItem.process_code == process)))
    warnings = await status_warnings(db, set(codes))
    changes = _process_items(process, codes, held, parts, warnings)
    changes += await parts_changes(db, actor, await _parts_change(db, codes, groups, parts), problems)
    problems.raise_if_any(f"code list of {process}")
    effects = Effects(processes=[process] if changes else [])
    if meta.dry_run or not changes:
        return SaveResult(None, len(changes), warnings, effects)
    return SaveResult(await commit_changes(db, changes, meta), len(changes), warnings, effects)
