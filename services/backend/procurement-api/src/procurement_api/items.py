"""Item catalogue (Item, Item Desc, Catalog Group, Maker, Model), filled from EMS on demand.

* ``search``: the catalogue only, never EMS.
* ``lookup``: the Q-codes asked for. Codes the catalogue has are answered from it; the others are
  asked from EMS in one run of the ops-workflow ``item-catalog-lookup`` and stored, so EMS is
  asked for a code once. A code EMS does not know is not asked again for ``MISS_SECONDS``.
"""

from __future__ import annotations

import asyncio
import re
import time
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.directory import OpsflowDirectory
from procurement_api.errors import AppError
from procurement_api.models import Item

MAX_LOOKUP = 200
MISS_SECONDS = 600
CODE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,49}$")

_lock = asyncio.Lock()
#: Q-code -> time EMS last answered that it does not know it.
_misses: dict[str, float] = {}


@dataclass
class Lookup:
    items: list[Item] = field(default_factory=list)
    not_found: list[str] = field(default_factory=list)
    #: Codes fetched from EMS by this lookup (added to the catalogue).
    fetched: list[str] = field(default_factory=list)


def normalize(codes: list[str]) -> list[str]:
    """Upper-cased, trimmed, without repeats; a code that is not a Q-code shape is refused."""
    out: list[str] = []
    for raw in codes:
        code = raw.strip().upper()
        if not code or code in out:
            continue
        if not CODE.match(code):
            raise AppError(f"'{raw}' is not an item code.", code="INVALID_ITEM_CODE", status_code=422)
        out.append(code)
    if len(out) > MAX_LOOKUP:
        raise AppError(f"Look up at most {MAX_LOOKUP} codes at a time.", code="TOO_MANY_CODES",
                       status_code=422)
    return out


async def _stored(db: AsyncSession, codes: list[str]) -> dict[str, Item]:
    if not codes:
        return {}
    rows = await db.scalars(select(Item).where(Item.item.in_(codes)))
    return {r.item: r for r in rows}


def _text(row: dict[str, Any], name: str, size: int | None = None) -> str:
    value = row.get(name)
    text = "" if value is None else str(value).strip()
    return text[:size] if size else text


async def lookup(db: AsyncSession, codes: list[str], directory: OpsflowDirectory) -> Lookup:
    codes = normalize(codes)
    found = await _stored(db, codes)
    now = time.monotonic()
    missing = [c for c in codes if c not in found and now - _misses.get(c, -MISS_SECONDS) >= MISS_SECONDS]
    fetched: list[str] = []
    if missing:
        async with _lock:  # one EMS lookup at a time; another may have fetched these meanwhile
            found.update(await _stored(db, missing))
            missing = [c for c in missing if c not in found]
            if missing:
                wanted = set(missing)
                for row in await directory.lookup_items(missing):
                    code = _text(row, "item").upper()
                    if code not in wanted or code in found:
                        continue
                    item = Item(item=code, item_desc=_text(row, "item_desc"),
                                catalog_group=_text(row, "catalog_group", 200),
                                maker=_text(row, "maker", 200), model=_text(row, "model", 200),
                                inventory_item_id=_text(row, "inventory_item_id", 50))
                    db.add(item)
                    found[code] = item
                    fetched.append(code)
                await db.commit()
                for code in missing:
                    if code not in found:
                        _misses[code] = time.monotonic()
    return Lookup(items=[found[c] for c in codes if c in found],
                  not_found=[c for c in codes if c not in found], fetched=fetched)


@dataclass(frozen=True)
class ItemSearch:
    """A catalogue search: ``q`` is the start of the code or part of desc / maker / model."""

    q: str = ""
    catalog_group: str = ""
    category_code: str = ""
    maker: str = ""
    limit: int = 50
    offset: int = 0


async def search(db: AsyncSession, criteria: ItemSearch | None = None) -> tuple[list[Item], int]:
    """Catalogue rows matching ``search``, by code."""
    s = criteria or ItemSearch()
    q, catalog_group, category_code, maker = s.q, s.catalog_group, s.category_code, s.maker
    query = select(Item)
    q = q.strip()
    if q:
        like = f"%{q}%"
        query = query.where(or_(Item.item.ilike(f"{q}%"), Item.item_desc.ilike(like),
                                Item.maker.ilike(like), Item.model.ilike(like)))
    if catalog_group.strip():
        query = query.where(Item.catalog_group == catalog_group.strip())
    if category_code.strip():
        query = query.where(Item.category_code == category_code.strip().upper())
    if maker.strip():
        query = query.where(Item.maker.ilike(f"%{maker.strip()}%"))
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = await db.scalars(query.order_by(Item.item).limit(s.limit).offset(s.offset))
    return list(rows), int(total)
