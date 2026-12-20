"""Substitute groups as the Suggestions screen reads and writes them
(``/api/v1/replenishment/substitute-groups``): the JSON documents of before (``id``, ``name``,
``direction``, ``primaryCode``, ``codes``, ``note``, ``createdBy``, ``updatedAt``), now built from
``substitute_group`` and ``substitute_member`` (docs/plans/ebom-plan.md, section 7).

A save goes through the parts save with reason REPLACEMENT, so it is checked and recorded like one
of EBOM › Parts. A change that needs a choice for EBOM rows (a code leaving its group while rows hold
it) is refused here: it is made on EBOM › Parts.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_access import SUBSTITUTE_EDIT
from procurement_api.ebom_changes import SaveMeta, iso
from procurement_api.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from procurement_api.models import SubstituteGroup
from procurement_api.parts_index import GroupInfo, load_groups
from procurement_api.parts_save import PartsChange, save_parts
from procurement_api.requisitions import Actor
from procurement_api.substitute_save import GroupData

ID_MAX = 80
REASON = "REPLACEMENT"
SAMPLE_REASON = "INITIAL"


@dataclass(frozen=True)
class GroupDoc:
    document: dict[str, Any]
    version: int
    updated_at: datetime
    updated_by: str


def _doc(group: SubstituteGroup, info: GroupInfo) -> GroupDoc:
    document = {"id": group.id, "name": group.name, "direction": group.direction, "primaryCode": info.primary,
                "codes": list(info.codes), "note": group.note, "createdBy": group.created_by,
                "updatedAt": iso(group.updated_at) or ""}
    return GroupDoc(document, group.version, group.updated_at, group.updated_by)


async def list_groups(db: AsyncSession) -> list[GroupDoc]:
    infos = await load_groups(db)
    stmt = select(SubstituteGroup).order_by(SubstituteGroup.created_at, SubstituteGroup.id)
    return [_doc(g, infos[g.id]) for g in await db.scalars(stmt) if g.id in infos]


def _invalid(detail: str) -> AppError:
    return AppError(detail, code="REPLENISHMENT_INVALID", status_code=422)


def _check_writer(actor: Actor) -> None:
    if not actor.can(SUBSTITUTE_EDIT):
        raise ForbiddenError(f"Your role ({actor.role}) does not change substitute groups.",
                             code="REPLENISHMENT_FORBIDDEN")


async def _legacy(db: AsyncSession, e: AppError, doc_id: str) -> AppError:
    """The error the old API gave for the first problem of a refused save."""
    errors = e.extra.get("errors") or []
    if e.code != "EBOM_INVALID" or not errors:
        return e
    code, message = errors[0]["code"], errors[0]["message"]
    if code == "CONFLICT":
        group = await db.get(SubstituteGroup, doc_id)
        return ConflictError(f"Someone saved substitute group {doc_id} since you read it; read it again.",
                             code="REPLENISHMENT_CHANGED", extra={"current_version": group.version if group else None})
    if code == "NOT_FOUND":
        return NotFoundError(f"Substitute group {doc_id} not found.", code="REPLENISHMENT_NOT_FOUND")
    if code == "EXISTS":
        return ConflictError(f"Substitute group {doc_id} already exists.", code="REPLENISHMENT_EXISTS")
    if code in ("REQUIRED", "PRIMARY_NOT_MEMBER", "INVALID"):
        return _invalid(message)
    return ConflictError(message, code=code, extra={"errors": errors})


def _group(doc_id: str, version: int | None, document: dict[str, Any]) -> GroupData:
    if not doc_id or len(doc_id) > ID_MAX:
        raise _invalid(f"The id must have 1 to {ID_MAX} characters.")
    if str(document.get("id") or doc_id) != doc_id:
        raise _invalid("The id of the document differs from the one in the path.")
    codes = document.get("codes")
    if not isinstance(codes, list) or not all(isinstance(c, str) for c in codes):
        raise _invalid("A substitute group needs its codes.")
    return GroupData(id=doc_id, name=str(document.get("name") or doc_id), primary=str(document.get("primaryCode") or ""),
                     codes=tuple(codes), direction=str(document.get("direction") or "TWO_WAY"),
                     note=str(document.get("note") or ""), version=version,
                     created_by=str(document.get("createdBy") or ""))


async def _save(db: AsyncSession, actor: Actor, doc_id: str, change: PartsChange) -> None:
    _check_writer(actor)
    try:
        await save_parts(db, actor, change, SaveMeta(REASON, "", actor.employee_id or actor.sso_id))
    except AppError as e:
        raise await _legacy(db, e, doc_id) from e


async def save_group(db: AsyncSession, actor: Actor, doc_id: str, version: int | None,
                     document: dict[str, Any]) -> GroupDoc:
    """Create (``version`` None) or replace the group read at ``version``."""
    await _save(db, actor, doc_id, PartsChange(groups=[_group(doc_id, version, document)]))
    group = await db.get(SubstituteGroup, doc_id)
    if group is None:
        raise NotFoundError(f"Substitute group {doc_id} not found.", code="REPLENISHMENT_NOT_FOUND")
    await db.refresh(group)
    return _doc(group, (await load_groups(db))[doc_id])


async def delete_group(db: AsyncSession, actor: Actor, doc_id: str, version: int) -> None:
    await _save(db, actor, doc_id, PartsChange(group_deletes=[(doc_id, version)]))


async def import_sample(db: AsyncSession, documents: list[dict[str, Any]], actor: Actor) -> int:
    """Sample groups (sample_seed.py), saved and recorded like a save of EBOM › Parts."""
    groups = [_group(str(d.get("id") or ""), None, d) for d in documents]
    if groups:
        await save_parts(db, actor, PartsChange(groups=groups),
                         SaveMeta(SAMPLE_REASON, "Sample data", actor.employee_id or actor.sso_id))
    return len(groups)
