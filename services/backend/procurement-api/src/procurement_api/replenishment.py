"""Replenishment data: rules, substitute groups, purchase prep lines, custom names and lead times
(docs/sso-simulation-and-api-data-plan.md, step 5).

The web keeps the rules of the screens (utils/replenishment.ts, utils/substitutes.ts); the API
keeps the data, says who may change it, and refuses a save made from an outdated copy.

Rights (as utils/permissions.ts of the web):

* reading: any logged-in user; prep lines: only one's own cart;
* rules: REQUESTOR, ADMIN;
* substitute groups: REQUESTOR, APPROVER, ADMIN; a code belongs to at most one group;
* prep lines: REQUESTOR, ADMIN, each in their own cart;
* custom names and lead times: REQUESTOR, APPROVER, ADMIN.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import scopes
from procurement_api.db import utcnow
from procurement_api.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from procurement_api.models import ItemNote, ReplenishmentDoc
from procurement_api.requisitions import Actor


@dataclass(frozen=True)
class Kind:
    name: str
    label: str
    #: Permission (auth/permissions.py) needed to change one.
    permission: str
    #: Documents belong to the user who saved them first (the cart).
    owned: bool = False


KINDS: dict[str, Kind] = {
    "rules": Kind("rule", "Replenishment rule", "replenishment.rule.edit"),
    "substitute-groups": Kind("substitute-group", "Substitute group", "replenishment.substitute.edit"),
    "prep-lines": Kind("prep-line", "Purchase prep line", "replenishment.cart", owned=True),
}
NOTE_PERMISSION = "replenishment.item_note.edit"


def _text(doc: dict[str, Any], key: str) -> str:
    value = doc.get(key)
    return value.strip() if isinstance(value, str) else ""


def _invalid(detail: str) -> AppError:
    return AppError(detail, code="REPLENISHMENT_INVALID", status_code=422)


def _check_writer(kind: Kind, actor: Actor) -> None:
    if not actor.can(kind.permission):
        raise ForbiddenError(f"Your role ({actor.role}) does not change {kind.label.lower()}s.",
                             code="REPLENISHMENT_FORBIDDEN")


def _codes(doc: dict[str, Any]) -> list[str]:
    codes = doc.get("codes")
    if not isinstance(codes, list) or not codes or not all(isinstance(c, str) and c.strip() for c in codes):
        raise _invalid("A substitute group needs its codes.")
    return [c.strip().upper() for c in codes]


async def _check(db: AsyncSession, kind: Kind, doc_id: str, doc: dict[str, Any]) -> None:
    if kind.name == "substitute-group":
        codes = _codes(doc)
        if _text(doc, "primaryCode").upper() not in codes:
            raise _invalid("The primary code of a substitute group must be one of its codes.")
        others = await db.scalars(select(ReplenishmentDoc).where(
            ReplenishmentDoc.kind == kind.name, ReplenishmentDoc.id != doc_id))
        mine = set(codes)
        for other in others:
            taken = mine & {str(c).strip().upper() for c in other.data.get("codes") or []}
            if taken:
                raise ConflictError(f"{', '.join(sorted(taken))} already in the group "
                                    f"'{other.data.get('name') or other.id}'.",
                                    code="SUBSTITUTE_CODE_TAKEN")
    else:
        if not _text(doc, "itemCode") or not _text(doc, "team"):
            raise _invalid(f"A {kind.label.lower()} needs its itemCode and team.")


def _apply(row: ReplenishmentDoc, doc: dict[str, Any]) -> None:
    row.data = {k: v for k, v in doc.items() if k != "id"}
    row.team = _text(doc, "team")[:50]
    row.item_code = (_text(doc, "itemCode") or _text(doc, "primaryCode")).upper()[:50]


def document(row: ReplenishmentDoc) -> dict[str, Any]:
    return {**row.data, "id": row.id}


async def list_docs(db: AsyncSession, kind: Kind, actor: Actor) -> list[ReplenishmentDoc]:
    query = select(ReplenishmentDoc).where(ReplenishmentDoc.kind == kind.name)
    if kind.owned:
        query = query.where(ReplenishmentDoc.owner_sso_id == actor.sso_id)
    else:
        # Rules and groups of the teams the user reaches; a group of no team is everyone's.
        teams = (await scopes.reach(db, actor, "replenishment.read", wide=True)).teams
        if teams is not None:
            query = query.where(ReplenishmentDoc.team.in_(teams | {""}))
    return list(await db.scalars(query.order_by(ReplenishmentDoc.created_at, ReplenishmentDoc.id)))


async def _get(db: AsyncSession, kind: Kind, doc_id: str, actor: Actor) -> ReplenishmentDoc | None:
    row = await db.get(ReplenishmentDoc, (kind.name, doc_id))
    if row is not None and kind.owned and row.owner_sso_id != actor.sso_id:
        raise ForbiddenError(f"{kind.label} {doc_id} is in someone else's cart.", code="REPLENISHMENT_FORBIDDEN")
    return row


OUT_OF_SCOPE = "REPLENISHMENT_OUT_OF_SCOPE"


async def _check_scope(db: AsyncSession, kind: Kind, actor: Actor, team: str, doc: dict[str, Any]) -> None:
    """LEC: teams of their department. Engineers: their team, their process or common items."""
    if kind.owned or not actor.scoped:
        return
    if team or kind.name == "rule":
        await scopes.check_team(db, actor, kind.permission, team, OUT_OF_SCOPE)
    if kind.name == "rule":
        await scopes.check_process(db, actor, kind.permission, _text(doc, "processStep"),
                                   _text(doc, "itemCode"), OUT_OF_SCOPE)


def _check_version(kind: Kind, row: ReplenishmentDoc, version: int | None) -> None:
    if version != row.version:
        raise ConflictError(f"Someone saved {kind.label.lower()} {row.id} since you read it; read it again.",
                            code="REPLENISHMENT_CHANGED", extra={"current_version": row.version})


async def save(
    db: AsyncSession, kind: Kind, actor: Actor, doc_id: str, version: int | None, doc: dict[str, Any],
) -> ReplenishmentDoc:
    """Create (``version`` None) or replace a document read at ``version``."""
    _check_writer(kind, actor)
    if not doc_id or len(doc_id) > 80:
        raise _invalid("The id must have 1 to 80 characters.")
    if _text(doc, "id") and _text(doc, "id") != doc_id:
        raise _invalid("The id of the document differs from the one in the path.")
    row = await _get(db, kind, doc_id, actor)
    if row is not None:
        await _check_scope(db, kind, actor, row.team, row.data)
    await _check_scope(db, kind, actor, _text(doc, "team"), doc)
    await _check(db, kind, doc_id, doc)
    if row is None:
        if version is not None:
            raise NotFoundError(f"{kind.label} {doc_id} not found.", code="REPLENISHMENT_NOT_FOUND")
        row = ReplenishmentDoc(kind=kind.name, id=doc_id, version=1, created_by=actor.sso_id,
                               updated_by=actor.sso_id, owner_sso_id=actor.sso_id if kind.owned else "")
        _apply(row, doc)
        db.add(row)
    else:
        if version is None:
            raise ConflictError(f"{kind.label} {doc_id} already exists.", code="REPLENISHMENT_EXISTS")
        _check_version(kind, row, version)
        _apply(row, doc)
        row.version += 1
        row.updated_by = actor.sso_id
        row.updated_at = utcnow()
    await db.commit()
    return row


async def delete(db: AsyncSession, kind: Kind, actor: Actor, doc_id: str, version: int) -> None:
    _check_writer(kind, actor)
    row = await _get(db, kind, doc_id, actor)
    if row is None:
        raise NotFoundError(f"{kind.label} {doc_id} not found.", code="REPLENISHMENT_NOT_FOUND")
    await _check_scope(db, kind, actor, row.team, row.data)
    _check_version(kind, row, version)
    await db.delete(row)
    await db.commit()


# ------------------------------------------------------------------ custom names and lead times

async def list_notes(db: AsyncSession) -> list[ItemNote]:
    return list(await db.scalars(select(ItemNote).order_by(ItemNote.code)))


async def save_note(
    db: AsyncSession, actor: Actor, code: str, custom_name: str | None, lead_time_days: int | None,
) -> ItemNote | None:
    """Set what is given (``None`` keeps it, ``""`` / 0 clears it); a note left empty is removed."""
    if not actor.can(NOTE_PERMISSION):
        raise ForbiddenError(f"Your role ({actor.role}) does not change custom names and lead times.",
                             code="REPLENISHMENT_FORBIDDEN")
    key = code.strip().upper()
    if not key or len(key) > 50:
        raise _invalid("The code must have 1 to 50 characters.")
    row = await db.get(ItemNote, key)
    name = (custom_name.strip() if custom_name is not None else row.custom_name if row else "")[:300]
    days = lead_time_days if lead_time_days is not None else row.lead_time_days if row else 0
    if not name and not days:
        if row is not None:
            await db.delete(row)
            await db.commit()
        return None
    if row is None:
        row = ItemNote(code=key)
        db.add(row)
    row.custom_name, row.lead_time_days, row.updated_by = name, days, actor.sso_id
    row.updated_at = utcnow()
    await db.commit()
    return row


# ------------------------------------------------------------------ sample data

async def import_sample(
    db: AsyncSession, docs: dict[str, list[dict[str, Any]]], notes: dict[str, dict[str, Any]], user: str,
) -> dict[str, int]:
    """Load sample rules and groups, and the item names and lead times (``notes``: ``custom_names``,
    ``lead_times``), as they are (sample_seed.py). Does not commit."""
    loaded: dict[str, int] = {}
    for path, rows in docs.items():
        kind = KINDS[path]
        for doc in rows:
            row = ReplenishmentDoc(kind=kind.name, id=_text(doc, "id")[:80], version=1, created_by=user,
                                   updated_by=user, owner_sso_id="")
            _apply(row, doc)
            db.add(row)
        loaded[path] = len(rows)
    names = {c.strip().upper(): str(n) for c, n in (notes.get("custom_names") or {}).items()}
    lead_times = {c.strip().upper(): int(d) for c, d in (notes.get("lead_times") or {}).items()}
    codes = set(names) | set(lead_times)
    for code in sorted(codes):
        db.add(ItemNote(code=code, custom_name=names.get(code, "")[:300],
                        lead_time_days=lead_times.get(code, 0), updated_by=user))
    loaded["item-notes"] = len(codes)
    await db.flush()
    return loaded
