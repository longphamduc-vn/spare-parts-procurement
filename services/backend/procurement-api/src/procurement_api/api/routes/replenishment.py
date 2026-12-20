"""Replenishment data of procurement-web (``procurement_api.replenishment``).

``/api/v1/replenishment/{kind}`` with kind ``rules``, ``substitute-groups`` or ``prep-lines`` (the
logged-in user's cart): documents as the web keeps them. ``PUT`` creates (``version`` null) or
replaces the copy read at ``version``; another value answers 409 ``REPLENISHMENT_CHANGED``.
Substitute groups keep this JSON but live in their own tables (``procurement_api.substitutes``).
``/api/v1/item-notes``: custom names and lead times per Q-code.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import replenishment as svc
from procurement_api import substitutes
from procurement_api.api.auth import CurrentUser
from procurement_api.api.routes.requisitions import CurrentActor, current_actor
from procurement_api.db import get_session
from procurement_api.models import ItemNote, ReplenishmentDoc

router = APIRouter(tags=["Replenishment"])
Db = Annotated[AsyncSession, Depends(get_session)]
KindPath = Literal["rules", "substitute-groups", "prep-lines"]
SUBSTITUTE_GROUPS = "substitute-groups"
P = "/api/v1/replenishment/{kind}"


class DocOut(BaseModel):
    document: dict[str, Any]
    #: Name it when saving or deleting.
    version: int
    updated_at: datetime
    updated_by: str


class DocList(BaseModel):
    items: list[DocOut]


class DocIn(BaseModel):
    #: null: create; else the version read.
    version: int | None = None
    document: dict[str, Any]


class NotesOut(BaseModel):
    custom_names: dict[str, str]
    lead_times: dict[str, int]


class NoteIn(BaseModel):
    #: null keeps it, "" clears it.
    custom_name: str | None = Field(None, max_length=300)
    #: null keeps it, 0 clears it.
    lead_time_days: int | None = Field(None, ge=0, le=3650)


class NoteOut(BaseModel):
    code: str
    custom_name: str
    lead_time_days: int
    #: False when the note was cleared (nothing left to keep).
    kept: bool


def _out(row: ReplenishmentDoc) -> DocOut:
    return DocOut(document=svc.document(row), version=row.version, updated_at=row.updated_at,
                  updated_by=row.updated_by)


def _group_out(group: substitutes.GroupDoc) -> DocOut:
    return DocOut(document=group.document, version=group.version, updated_at=group.updated_at,
                  updated_by=group.updated_by)


@router.get(P, response_model=DocList, summary="List replenishment data")
async def list_docs(kind: KindPath, request: Request, user: CurrentUser, db: Db) -> DocList:
    if kind == SUBSTITUTE_GROUPS:
        return DocList(items=[_group_out(g) for g in await substitutes.list_groups(db)])
    actor = await current_actor(request, db, user)
    return DocList(items=[_out(r) for r in await svc.list_docs(db, svc.KINDS[kind], actor)])


@router.put(P + "/{doc_id}", response_model=DocOut, summary="Save replenishment data")
async def save_doc(kind: KindPath, doc_id: str, body: DocIn, actor: CurrentActor, db: Db) -> DocOut:
    if kind == SUBSTITUTE_GROUPS:
        return _group_out(await substitutes.save_group(db, actor, doc_id, body.version, body.document))
    return _out(await svc.save(db, svc.KINDS[kind], actor, doc_id, body.version, body.document))


@router.delete(P + "/{doc_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete replenishment data")
async def delete_doc(
    kind: KindPath, doc_id: str, version: Annotated[int, Query()], actor: CurrentActor, db: Db,
) -> None:
    if kind == SUBSTITUTE_GROUPS:
        await substitutes.delete_group(db, actor, doc_id, version)
        return
    await svc.delete(db, svc.KINDS[kind], actor, doc_id, version)


@router.get("/api/v1/item-notes", response_model=NotesOut, summary="List custom names and lead times")
async def list_notes(_user: CurrentUser, db: Db) -> NotesOut:
    rows = await svc.list_notes(db)
    return NotesOut(custom_names={r.code: r.custom_name for r in rows if r.custom_name},
                    lead_times={r.code: r.lead_time_days for r in rows if r.lead_time_days})


@router.put("/api/v1/item-notes/{code}", response_model=NoteOut, summary="Save a custom name or lead time")
async def save_note(code: str, body: NoteIn, request: Request, user: CurrentUser, db: Db) -> NoteOut:
    row: ItemNote | None = await svc.save_note(db, await current_actor(request, db, user), code,
                                               body.custom_name, body.lead_time_days)
    if row is None:
        return NoteOut(code=code.strip().upper(), custom_name="", lead_time_days=0, kept=False)
    return NoteOut(code=row.code, custom_name=row.custom_name, lead_time_days=row.lead_time_days, kept=True)
