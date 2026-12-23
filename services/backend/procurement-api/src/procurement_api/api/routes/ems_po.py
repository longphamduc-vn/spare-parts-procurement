"""EMS PO tracking, see ``procurement_api.ems_po_sync`` and docs/plans/ems-po-tracking-plan.md.

``GET /api/v1/ems-po/lines``: the stored PO lines (no EMS call), corrections applied.
``POST /api/v1/ems-po/progress``: the PO line of each requisition, for whoever may read the requisition.
``/api/v1/ems-po/sync``: the month grid, the runs, the settings, starting and stopping a run (ADMIN).
Corrections (ADMIN) and setting a line aside (ADMIN, LEC) are stored here; EMS is never written.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import ems_po_edit as edit_svc
from procurement_api import ems_po_progress as progress_svc
from procurement_api import ems_po_read as read_svc
from procurement_api import ems_po_sync as sync_svc
from procurement_api import scopes
from procurement_api.api.auth import CurrentUser, require
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.ems_po_store import SOURCES
from procurement_api.errors import AppError, NotFoundError
from procurement_api.models import EmsPoLine, UserSession

router = APIRouter(prefix="/api/v1/ems-po", tags=["EMS PO tracking"])
Db = Annotated[AsyncSession, Depends(get_session)]
Reader = Annotated[UserSession, require("ems_po.read")]
SyncAdmin = Annotated[UserSession, require("ems_po.sync")]
Corrector = Annotated[UserSession, require("ems_po.correct")]
Ignorer = Annotated[UserSession, require("ems_po.ignore")]


class LineOut(BaseModel):
    wo_no: str
    is_emergency: bool
    block_month: str
    prv_no: str
    po_request_no: str
    po_no: str
    item: str
    item_desc: str
    request_qty: float
    po_qty: float
    receiving_qty: float
    issue_qty: float | None
    po_cancel: bool
    prv_status: str
    request_date: str
    po_date: str
    receiving_date: str
    delivery_confirm_date: str
    vendor_name: str
    budget_dept: str
    budget_dept_code: str
    em_no: str
    requestor_name: str
    requestor_dept: str
    status: str
    is_open: bool
    labels: list[str]
    unit_price: float | None
    #: ISSUE: the price of the PO's issues; PO: the PO's current price (provisional).
    price_source: str
    price_provisional: bool
    ignored: bool
    ignore_note: str
    ignored_by: str
    #: Fields an Admin corrected, and those EMS changed since.
    corrected: list[str]
    ems_changed: list[str]
    ems_values: dict[str, Any]
    synced_at: str


class LinePageOut(BaseModel):
    total: int
    lines: list[LineOut]


class BlockOut(BaseModel):
    source: str
    month: str
    ok: bool
    rows: int
    open_lines: int
    error: str
    seconds: float
    loaded_at: str


class RunOut(BaseModel):
    id: int
    trigger: str
    started_by: str
    started_at: str
    finished_at: str | None
    blocks_done: int
    blocks_failed: int
    lines_new: int
    lines_changed: int
    lines_closed: int
    error: str


class RunStatusOut(BaseModel):
    running: bool
    trigger: str
    run_id: int | None
    blocks_total: int
    blocks_done: int
    blocks_failed: int
    current: str
    started_at: str | None
    finished_at: str | None
    last_error: str
    lines_new: int
    lines_changed: int
    lines_closed: int


class SyncSettingsOut(BaseModel):
    enabled: bool
    weekdays: list[int]
    times: list[str]
    reload_months: int
    first_month: str
    interval_seconds: float
    max_consecutive_errors: int
    query_days: int


class SyncConfigOut(BaseModel):
    settings: SyncSettingsOut
    #: Name it when saving; null: never saved.
    version: int | None
    updated_by: str


class SyncOverviewOut(BaseModel):
    status: RunStatusOut
    config: SyncConfigOut
    blocks: list[BlockOut]
    runs: list[RunOut]


class SyncConfigIn(BaseModel):
    version: int | None = None
    settings: dict[str, Any]


class BlockIn(BaseModel):
    source: str
    month: str = Field(pattern=r"^\d{4}-\d{2}$")


class SyncStartIn(BaseModel):
    #: schedule: what a scheduled run reads ("Run now"); backfill: every block not loaded yet,
    #: newest first; months: the ``blocks`` given.
    trigger: Literal["schedule", "backfill", "months"] = "schedule"
    blocks: list[BlockIn] = Field(default_factory=list, max_length=2000)


def _manager(request: Request) -> sync_svc.EmsPoSyncManager:
    manager: sync_svc.EmsPoSyncManager = request.app.state.ems_po_sync
    return manager


@dataclass
class LineFilter:
    """Query parameters of the line list."""

    open_only: bool = False
    emergency: bool | None = None
    status: Annotated[str, Query(max_length=30)] = ""
    month: Annotated[str, Query(pattern=r"^(\d{4}-\d{2})?$")] = ""
    q: Annotated[str, Query(max_length=60)] = ""
    ignored: bool | None = None
    limit: Annotated[int, Query(ge=1, le=read_svc.MAX_LIMIT)] = 100
    offset: Annotated[int, Query(ge=0)] = 0


@router.get("/lines", summary="EMS PO lines (stored, corrections applied)", response_model=LinePageOut)
async def list_lines(request: Request, db: Db, _: Reader, f: Annotated[LineFilter, Depends()]) -> LinePageOut:
    query = read_svc.LineQuery(open_only=f.open_only, emergency=f.emergency, status=f.status, month=f.month,
                               q=f.q, ignored=f.ignored, limit=f.limit, offset=f.offset)
    total, lines = await read_svc.list_lines(db, query, _manager(request).today())
    return LinePageOut(total=total, lines=[LineOut(**line) for line in lines])


class ProgressIn(BaseModel):
    requisition_ids: list[str] = Field(..., max_length=progress_svc.MAX_REQUISITIONS)


class ProgressOut(BaseModel):
    requisition_id: str
    #: The linked line (by WO number, else PRV number); None when not linked.
    line: LineOut | None
    #: The line's received quantity that falls to this requisition.
    allocated_qty: float | None
    shared_with: int
    #: Unlinked purchases: lines of the item requested since, linked to no requisition.
    suggestions: list[LineOut]


class ProgressListOut(BaseModel):
    items: list[ProgressOut]


@router.post("/progress", summary="PO progress of requisitions (requisition read right)",
             response_model=ProgressListOut)
async def requisition_progress(request: Request, db: Db, user: CurrentUser, body: ProgressIn) -> ProgressListOut:
    reach = await scopes.reach(db, await current_actor(request, db, user), "requisition.read", wide=True)
    found = await progress_svc.progress(db, body.requisition_ids, reach, _manager(request).today())
    return ProgressListOut(items=[
        ProgressOut(requisition_id=p.requisition_id, line=LineOut(**p.line) if p.line else None,
                    allocated_qty=p.allocated_qty, shared_with=p.shared_with,
                    suggestions=[LineOut(**s) for s in p.suggestions])
        for p in found
    ])


async def _config(db: AsyncSession) -> SyncConfigOut:
    row = await sync_svc.read_config(db)
    settings = await sync_svc.load_settings(db)
    return SyncConfigOut(settings=SyncSettingsOut(**sync_svc.settings_value(settings)),
                         version=row.version if row else None, updated_by=row.updated_by if row else "")


async def _overview(request: Request, db: AsyncSession) -> SyncOverviewOut:
    counts = await read_svc.open_counts(db)
    blocks = [
        BlockOut(source=b.source, month=b.month, ok=b.ok, rows=b.rows, error=b.error, seconds=b.seconds,
                 loaded_at=b.loaded_at.isoformat(),
                 open_lines=0 if b.source == "issue" else counts.get((b.source == "emergency", b.month), 0))
        for b in await read_svc.blocks(db)
    ]
    runs = [
        RunOut(id=r.id, trigger=r.trigger, started_by=r.started_by, started_at=r.started_at.isoformat(),
               finished_at=r.finished_at.isoformat() if r.finished_at else None, blocks_done=r.blocks_done,
               blocks_failed=r.blocks_failed, lines_new=r.lines_new, lines_changed=r.lines_changed,
               lines_closed=r.lines_closed, error=r.error)
        for r in await read_svc.recent_runs(db)
    ]
    return SyncOverviewOut(status=RunStatusOut(**_manager(request).status()), config=await _config(db),
                           blocks=blocks, runs=runs)


@router.get("/sync", summary="EMS sync: month grid, runs, settings, progress", response_model=SyncOverviewOut)
async def get_sync(request: Request, db: Db, _: SyncAdmin) -> SyncOverviewOut:
    return await _overview(request, db)


@router.put(
    "/sync/settings", summary="Save the EMS sync settings", response_model=SyncConfigOut,
    responses={409: {"description": "CONFIG_CHANGED"}, 422: {"description": "CONFIG_INVALID"}},
)
async def save_sync_settings(db: Db, body: SyncConfigIn, admin: SyncAdmin) -> SyncConfigOut:
    await sync_svc.save_settings(db, body.version, body.settings, admin.employee_number)
    return await _config(db)


@router.post(
    "/sync/start", summary="Start an EMS sync run", response_model=RunStatusOut,
    responses={409: {"description": "SYNC_ALREADY_RUNNING"}, 422: {"description": "NO_BLOCK_CHOSEN"}},
)
async def start_sync(request: Request, body: SyncStartIn, admin: SyncAdmin) -> RunStatusOut:
    blocks = [(b.source, b.month) for b in body.blocks]
    if body.trigger == "months" and not blocks:
        raise AppError("Choose at least one month to load.", code="NO_BLOCK_CHOSEN", status_code=422)
    if any(source not in SOURCES for source, _ in blocks):
        raise AppError(f"A source is one of {', '.join(SOURCES)}.", code="NO_BLOCK_CHOSEN", status_code=422)
    return RunStatusOut(**await _manager(request).start(body.trigger, by=admin.employee_number, months=blocks))


@router.post("/sync/stop", summary="Stop the EMS sync run after its current block", response_model=RunStatusOut)
async def stop_sync(request: Request, _: SyncAdmin) -> RunStatusOut:
    return RunStatusOut(**_manager(request).stop())


class LineCorrectionsIn(BaseModel):
    #: Field -> value; an empty value (or the EMS value) removes the correction.
    values: dict[str, Annotated[str, Field(max_length=edit_svc.MAX_VALUE)]]


class CorrectionIn(BaseModel):
    wo_no: str = Field(max_length=40)
    field: str = Field(max_length=40)
    value: str = Field(default="", max_length=edit_svc.MAX_VALUE)


class CorrectionsImportIn(BaseModel):
    corrections: list[CorrectionIn] = Field(max_length=edit_svc.MAX_BATCH)


class CorrectionsResultOut(BaseModel):
    set: int
    cleared: int
    unchanged: int


class IgnoreIn(BaseModel):
    ignored: bool
    note: str = Field(default="", max_length=edit_svc.MAX_NOTE)


async def _line(request: Request, db: AsyncSession, wo_no: str) -> LineOut:
    line = await read_svc.get_line(db, wo_no, _manager(request).today())
    if line is None:
        raise NotFoundError(f"No line {wo_no}.")
    return LineOut(**line)


@router.put(
    "/lines/{wo_no}/corrections", summary="Correct fields of one line (ADMIN)", response_model=LineOut,
    responses={404: {"description": "NOT_FOUND"}, 422: {"description": "CORRECTIONS_INVALID"}},
)
async def correct_line(request: Request, db: Db, wo_no: str, body: LineCorrectionsIn, admin: Corrector) -> LineOut:
    if await db.get(EmsPoLine, wo_no) is None:
        raise NotFoundError(f"No line {wo_no}.")
    items = [edit_svc.Correction(wo_no, name, value) for name, value in body.values.items()]
    await edit_svc.apply_corrections(db, items, admin.employee_number)
    return await _line(request, db, wo_no)


@router.post(
    "/corrections/import", summary="Apply corrections from a file, all or none (ADMIN)",
    response_model=CorrectionsResultOut, responses={422: {"description": "CORRECTIONS_INVALID, with errors"}},
)
async def import_corrections(db: Db, body: CorrectionsImportIn, admin: Corrector) -> CorrectionsResultOut:
    items = [edit_svc.Correction(c.wo_no.strip(), c.field.strip(), c.value) for c in body.corrections]
    result = await edit_svc.apply_corrections(db, items, admin.employee_number)
    return CorrectionsResultOut(set=result.set, cleared=result.cleared, unchanged=result.unchanged)


@router.put(
    "/lines/{wo_no}/ignore", summary="Set a line aside, or take it back (ADMIN, LEC)", response_model=LineOut,
    responses={404: {"description": "NOT_FOUND"}, 422: {"description": "NOTE_REQUIRED"}},
)
async def ignore_line(request: Request, db: Db, wo_no: str, body: IgnoreIn, user: Ignorer) -> LineOut:
    await edit_svc.set_ignored(db, wo_no, body.ignored, body.note, user.employee_number)
    return await _line(request, db, wo_no)
