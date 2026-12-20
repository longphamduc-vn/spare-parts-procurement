"""The sample EBOM (``seed/sample/ebom.json``, loaded by ``sample_seed``): part groups, item models
and EBOM saves of a process, each made through the checks and the history of the EBOM screens.

EBOM rows point to ``item``, so the items the sample uses are stored first when missing, as a
lookup of the simulated EMS stores them (the simulator has the same codes). A save the checks refuse
against the stored data (a target that is not there) is skipped and counted, like master data.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_changes import SaveMeta
from procurement_api.ebom_req_save import ReqTypeData
from procurement_api.ebom_save import ItemData, ProcessChange, RowData, known_items, save_process
from procurement_api.errors import AppError
from procurement_api.models import Item, PartGroup
from procurement_api.parts_save import ItemPartData, PartGroupData, PartsChange, save_parts
from procurement_api.requisitions import Actor

_ITEM_FIELDS = ("item", "item_desc", "catalog_group", "category_code", "maker", "model", "inventory_item_id")
Doc = dict[str, Any]


async def _store_items(db: AsyncSession, rows: list[Doc]) -> None:
    stored = await known_items(db, {str(r["item"]).upper() for r in rows})
    db.add_all(Item(**{k: str(r.get(k) or "") for k in _ITEM_FIELDS}) for r in rows
               if str(r["item"]).upper() not in stored)
    await db.commit()


def _meta(doc: Doc, actor: Actor) -> SaveMeta:
    return SaveMeta(str(doc.get("reason") or "INITIAL"), str(doc.get("note") or ""), actor.employee_id or actor.sso_id)


def _parts_change(doc: Doc) -> PartsChange:
    return PartsChange(
        part_groups=[PartGroupData(None, g["name"], g.get("note", "")) for g in doc.get("part_groups") or []],
        item_parts=[ItemPartData(code, group) for code, group in (doc.get("item_parts") or {}).items()],
        model_adds=[(code, m) for code, models in (doc.get("models") or {}).items() for m in models],
    )


def _req_types(docs: list[Doc], groups: dict[str, int]) -> list[ReqTypeData]:
    """The required types whose part groups exist (a refused parts save leaves none)."""
    out: list[ReqTypeData] = []
    for t in docs:
        ids = tuple(groups[n.lower()] for n in t.get("part_groups") or [] if n.lower() in groups)
        categories = tuple(t.get("categories") or [])
        if ids or categories:
            out.append(ReqTypeData(None, t["name"], t.get("note", ""), categories, ids, tuple(t.get("targets") or [])))
    return out


def _process_change(doc: Doc, groups: dict[str, int]) -> ProcessChange:
    return ProcessChange(
        rows=[RowData(r["target"], r["item"], int(r["qty"]), r.get("note", "")) for r in doc.get("rows") or []],
        items=[ItemData(code) for code in doc.get("codes") or []],
        req_types=_req_types(doc.get("required_types") or [], groups),
    )


async def seed(db: AsyncSession, data: Doc, actor: Actor) -> tuple[int, int]:
    """Returns the saves made and those refused."""
    await _store_items(db, data.get("items") or [])
    made = refused = 0
    parts = data.get("parts") or {}
    try:
        await save_parts(db, actor, _parts_change(parts), _meta(parts, actor))
        made += 1
    except AppError:
        await db.rollback()
        refused += 1
    groups = {g.name.lower(): g.id for g in await db.scalars(select(PartGroup))}
    for doc in data.get("saves") or []:
        try:
            await save_process(db, actor, str(doc["process"]), _process_change(doc, groups), _meta(doc, actor))
            made += 1
        except AppError:
            await db.rollback()
            refused += 1
    return made, refused
