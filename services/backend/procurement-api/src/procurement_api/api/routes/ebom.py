"""EBOM registration (docs/plans/ebom-plan.md, section 7): ``/api/v1/ebom``.

Every signed-in user reads; a save needs the permission of each change it holds (``ebom_access``)
and a reason. A save is checked as a whole: one problem answers 422 ``EBOM_INVALID`` with every
problem (``errors``: key, field, code, message) and nothing is saved. ``dry_run`` answers the effects
and warnings without saving. Bodies: ``ebom_models.py``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import code_import, ebom_history, ebom_progress, ebom_read, parts_read
from procurement_api.api.auth import CurrentUser
from procurement_api.api.routes.ebom_models import (
    CategoriesOut,
    CategoryOut,
    CodeImportIn,
    EbomProgressOut,
    HistoryOut,
    ItemsOut,
    PartGroupsOut,
    PartsOut,
    PartsSaveIn,
    ProcessEbomOut,
    ProcessSaveIn,
    SaveOut,
    UndoIn,
)
from procurement_api.api.routes.requisitions import CurrentActor
from procurement_api.db import get_session
from procurement_api.ebom_changes import SaveMeta, SaveResult
from procurement_api.ebom_req_save import ReqTypeData
from procurement_api.ebom_save import ItemData, ProcessChange, RowData, save_process
from procurement_api.models import ItemCategory
from procurement_api.parts_index import load_parts
from procurement_api.parts_save import ItemPartData, PartGroupData, PartsChange, save_parts
from procurement_api.requisitions import Actor
from procurement_api.substitute_save import GroupData, RowChoice

router = APIRouter(prefix="/api/v1/ebom", tags=["EBOM"])
Db = Annotated[AsyncSession, Depends(get_session)]
MAX_CODES = 500
MAX_PAGE = 200


def _meta(body: ProcessSaveIn | PartsSaveIn | CodeImportIn, actor: Actor) -> SaveMeta:
    return SaveMeta(body.reason, body.note.strip(), actor.employee_id or actor.sso_id, body.dry_run)


def _out(result: SaveResult) -> SaveOut:
    return SaveOut.model_validate(result)


@router.get("/processes/{code}", response_model=ProcessEbomOut, summary="EBOM of a process")
async def read_process(code: str, _user: CurrentUser, db: Db) -> ProcessEbomOut:
    return ProcessEbomOut.model_validate(await ebom_read.read_process(db, code))


def _process_change(body: ProcessSaveIn) -> ProcessChange:
    return ProcessChange(
        rows=[RowData(r.target_code, r.item, r.qty, r.note, r.updated_at) for r in body.rows],
        row_deletes=[(r.target_code, r.item) for r in body.row_deletes],
        items=[ItemData(c.item, c.note, c.updated_at) for c in body.codes],
        item_deletes=list(body.code_deletes),
        req_types=[ReqTypeData(t.id, t.name, t.note, tuple(t.categories), tuple(t.part_groups), tuple(t.targets),
                               t.updated_at) for t in body.req_types],
        req_type_deletes=list(body.req_type_deletes),
    )


@router.post("/processes/{code}/save", response_model=SaveOut, summary="Save codes, rows and required types")
async def save_process_ebom(code: str, body: ProcessSaveIn, actor: CurrentActor, db: Db) -> SaveOut:
    return _out(await save_process(db, actor, code, _process_change(body), _meta(body, actor)))


@router.post("/processes/{code}/import", response_model=SaveOut, summary="Register codes of a process from a list")
async def import_process_codes(code: str, body: CodeImportIn, actor: CurrentActor, db: Db) -> SaveOut:
    lines = [code_import.ImportLine(x.item, x.group, x.category, tuple(x.models)) for x in body.lines]
    return _out(await code_import.import_codes(db, actor, code, lines, _meta(body, actor)))


@router.get("/items", response_model=ItemsOut, summary="Details of codes and of their substitute codes")
async def read_items(codes: Annotated[list[str], Query(max_length=MAX_CODES)], _user: CurrentUser, db: Db) -> ItemsOut:
    wanted = {c.strip().upper() for c in codes if c.strip()}
    return ItemsOut.model_validate({"items": await ebom_read.item_infos(db, wanted, await load_parts(db))})


@router.get("/parts", response_model=PartsOut, summary="Codes in use, substitute groups and models")
async def read_parts(_user: CurrentUser, db: Db, process: str | None = None) -> PartsOut:
    code = await ebom_read.check_process(db, process) if process else None
    return PartsOut.model_validate(await parts_read.read_parts(db, code))


@router.get("/part-groups", response_model=PartGroupsOut, summary="Part groups and what uses them")
async def read_part_groups(_user: CurrentUser, db: Db) -> PartGroupsOut:
    return PartGroupsOut.model_validate({"items": await parts_read.part_groups(db)})


@router.get("/categories", response_model=CategoriesOut, summary="Item categories a required type may use")
async def read_categories(_user: CurrentUser, db: Db) -> CategoriesOut:
    rows = await db.scalars(select(ItemCategory).where(ItemCategory.catalog_group_id != "")
                            .order_by(ItemCategory.description))
    return CategoriesOut(items=[CategoryOut(catalog_group_id=c.catalog_group_id, name=c.description) for c in rows])


def _parts_change(body: PartsSaveIn) -> PartsChange:
    return PartsChange(
        part_groups=[PartGroupData(g.id, g.name, g.note, g.updated_at, g.category) for g in body.part_groups],
        part_group_deletes=list(body.part_group_deletes),
        item_parts=[ItemPartData(p.item, p.group, p.updated_at) for p in body.item_parts],
        item_part_deletes=list(body.item_part_deletes),
        model_adds=[(m.item, m.model_code) for m in body.model_adds],
        model_removes=[(m.item, m.model_code) for m in body.model_removes],
        groups=[GroupData(g.id, g.name, g.primary, tuple(g.codes), g.direction, g.note, g.version)
                for g in body.substitute_groups],
        group_deletes=[(g.id, g.version) for g in body.substitute_group_deletes],
        row_choices=[RowChoice(c.process_code, c.target_code, c.item, c.action == "MOVE_TO_PRIMARY")
                     for c in body.row_choices],
    )


@router.post("/parts/save", response_model=SaveOut, summary="Save part groups, item models and substitute groups")
async def save_parts_data(body: PartsSaveIn, actor: CurrentActor, db: Db) -> SaveOut:
    return _out(await save_parts(db, actor, _parts_change(body), _meta(body, actor)))


@dataclass
class HistoryQuery:
    """Filters of the history: a process, a target (and those under it), a code, one save."""

    process: Annotated[str, Query(max_length=20)] = ""
    target: Annotated[str, Query(max_length=14)] = ""
    item: Annotated[str, Query(max_length=50)] = ""
    save: Annotated[str, Query(max_length=36)] = ""
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE)] = 50
    offset: Annotated[int, Query(ge=0)] = 0


@router.get("/history", response_model=HistoryOut, summary="Saves and their changes, newest first")
async def read_history(_user: CurrentUser, db: Db, q: Annotated[HistoryQuery, Depends()]) -> HistoryOut:
    page = await ebom_history.history(db, ebom_history.HistoryFilter(q.process, q.target, q.item, q.save,
                                                                     q.limit, q.offset))
    return HistoryOut.model_validate(page)


@router.post("/saves/{save_id}/undo", response_model=SaveOut, summary="Undo a save as a whole")
async def undo_save(save_id: str, body: UndoIn, actor: CurrentActor, db: Db) -> SaveOut:
    return _out(await ebom_history.undo(db, actor, save_id, body.note, body.dry_run))


@router.get("/progress", response_model=EbomProgressOut, summary="Coverage of the EBOM per machine or unit")
async def read_progress(
    process: str, _user: CurrentUser, db: Db, level: Literal["MACHINE", "UNIT"] = "MACHINE", line: str = "",
) -> EbomProgressOut:
    return EbomProgressOut.model_validate(await ebom_progress.progress(db, process, level, line.strip()))
