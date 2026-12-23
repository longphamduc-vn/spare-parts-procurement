"""Item catalogue, see ``procurement_api.items``.

``GET /api/v1/items``: search the catalogue (no EMS call).
``POST /api/v1/items/lookup``: the given Q-codes; codes not in the catalogue are fetched from EMS
once (through ops-workflow) and added.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import item_status as status_svc
from procurement_api import item_sync as sync_svc
from procurement_api import items as svc
from procurement_api.api.auth import CurrentUser, ItemLoader
from procurement_api.db import get_session
from procurement_api.errors import AppError, ConflictError
from procurement_api.models import Item, ItemCategory, ItemStatus, ItemStatusHistory, ItemTeamStock

router = APIRouter(prefix="/api/v1/items", tags=["Items"])
Db = Annotated[AsyncSession, Depends(get_session)]


class TeamStockOut(BaseModel):
    department_code: str = ""
    department_name: str = ""
    onhand_qty: int = 0
    issuing_qty: int = 0
    note: str = ""
    updated_at: str | None = None


class ItemStatusOut(BaseModel):
    item: str
    stop_po: bool
    disuse: bool
    aging: bool
    unit_price_status_code: str
    unit_price_flag: str
    transfer: bool
    transfer_qty: float
    wait_repair: bool
    wait_repair_qty: float
    po_opt_target: bool
    item_status_code: str
    checked_at: str | None
    ref_price: float | None
    onhand_qty: float | None
    allocated_qty: float | None
    available_qty: float | None
    uom: str
    fdm_url: str
    hold_reason: str
    stop_po_detail: bool = False
    buyer_id: str = ""
    buyer_name: str = ""
    po_ownership: str = ""
    po_type_code: str = ""
    buyer_checked_at: str | None = None
    stop_po_reason: str
    price_reg_status: str
    unit_price_po: float | None
    alternate_item: str
    min_order_qty: float | None
    buy_item_type: str
    vendor_name: str
    request_qty: float | None
    po_standby_qty: float | None
    po_remained_qty: float | None
    detail_checked_at: str | None
    status_changed_at: str | None
    last_error: str
    step_errors: dict[str, str] = Field(default_factory=dict)
    red_flag: bool = False
    ref_price_repair: float | None = None
    ref_price_reuse: float | None = None
    stock_transfer_qty: float | None = None
    stock_repair_request_qty: float | None = None
    stock_wait_repair_qty: float | None = None
    stock_checked_at: str | None = None
    quality_mgt_target: bool = False
    stop_po_desc: str = ""
    stop_po_requestor: str = ""
    stop_po_implemented_at: str = ""
    unit_price_po_exact: float | None = None
    price_by_site: dict[str, float] = Field(default_factory=dict)
    # The user's own EMS site among price_by_site (ems.own_site of the endpoint map).
    own_site: str = ""
    lowest_unit_price: float | None = None
    lowest_unit_price_org: str = ""
    unit_price_gap_pct: float | None = None
    price_checked_at: str | None = None
    lead_time_days: float | None = None
    target_checked_at: str | None = None
    can_purchase: bool = True
    block_reasons: list[str] = Field(default_factory=list)
    team_stock: list[TeamStockOut] = Field(default_factory=list)


def _own_site() -> str:
    from ems_auth.endpoints import section

    return str(section("ems")["own_site"])


def _parse_price_by_site(raw: str) -> dict[str, float]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return {}
    if not isinstance(parsed, dict):
        return {}
    return {str(k): float(v) for k, v in parsed.items() if isinstance(v, (int, float))}


PRICE_REGISTERED = "UP001"


def _compute_block_fields(st: ItemStatus) -> tuple[bool, list[str]]:
    # Only a registered price (EMS UP001) can be bought; every other status is no price (a warning).
    no_price = st.unit_price_status_code.strip() != PRICE_REGISTERED
    is_unused_stop = st.stop_po and st.stop_po_reason.strip().lower() == "unused code for 2 years"
    blocked_stop_po = st.stop_po and not is_unused_stop
    can_purchase = not blocked_stop_po
    reasons: list[str] = []
    if blocked_stop_po:
        reasons.append("STOP_PO")
    if no_price:
        reasons.append("NO_PRICE")
    if st.disuse:
        reasons.append("DISUSE")
    return can_purchase, reasons


def _team_stock_out(rows: list[ItemTeamStock] | None) -> list[TeamStockOut]:
    if not rows:
        return []
    return [
        TeamStockOut(
            department_code=r.department_code,
            department_name=r.department_name,
            onhand_qty=r.onhand_qty,
            issuing_qty=r.issuing_qty,
            note=r.note,
            updated_at=r.updated_at.isoformat() if r.updated_at else None,
        )
        for r in rows
    ]


def _status_out(
    st: ItemStatus | None,
    team_stock: list[ItemTeamStock] | None = None,
) -> ItemStatusOut | None:
    if st is None:
        return None
    can_purchase, block_reasons = _compute_block_fields(st)
    return ItemStatusOut(
        item=st.item,
        stop_po=st.stop_po,
        disuse=st.disuse,
        aging=st.aging,
        unit_price_status_code=st.unit_price_status_code,
        unit_price_flag=st.unit_price_flag,
        transfer=st.transfer,
        transfer_qty=st.transfer_qty,
        wait_repair=st.wait_repair,
        wait_repair_qty=st.wait_repair_qty,
        po_opt_target=st.po_opt_target,
        item_status_code=st.item_status_code,
        checked_at=st.checked_at.isoformat() if st.checked_at else None,
        ref_price=st.ref_price,
        onhand_qty=st.onhand_qty,
        allocated_qty=st.allocated_qty,
        available_qty=st.available_qty,
        uom=st.uom,
        fdm_url=st.fdm_url,
        hold_reason=st.hold_reason,
        stop_po_detail=st.stop_po_detail,
        stop_po_reason=st.stop_po_reason,
        price_reg_status=st.price_reg_status,
        unit_price_po=st.unit_price_po,
        alternate_item=st.alternate_item,
        min_order_qty=st.min_order_qty,
        buy_item_type=st.buy_item_type,
        vendor_name=st.vendor_name,
        request_qty=st.request_qty,
        po_standby_qty=st.po_standby_qty,
        po_remained_qty=st.po_remained_qty,
        detail_checked_at=st.detail_checked_at.isoformat() if st.detail_checked_at else None,
        status_changed_at=st.status_changed_at.isoformat() if st.status_changed_at else None,
        last_error=st.last_error,
        step_errors=status_svc.parse_step_errors(st.step_errors),
        red_flag=st.red_flag,
        ref_price_repair=st.ref_price_repair,
        ref_price_reuse=st.ref_price_reuse,
        stock_transfer_qty=st.stock_transfer_qty,
        stock_repair_request_qty=st.stock_repair_request_qty,
        stock_wait_repair_qty=st.stock_wait_repair_qty,
        stock_checked_at=st.stock_checked_at.isoformat() if st.stock_checked_at else None,
        quality_mgt_target=st.quality_mgt_target,
        stop_po_desc=st.stop_po_desc,
        stop_po_requestor=st.stop_po_requestor,
        stop_po_implemented_at=st.stop_po_implemented_at,
        unit_price_po_exact=st.unit_price_po_exact,
        price_by_site=_parse_price_by_site(st.price_by_site),
        own_site=_own_site(),
        lowest_unit_price=st.lowest_unit_price,
        lowest_unit_price_org=st.lowest_unit_price_org,
        unit_price_gap_pct=st.unit_price_gap_pct,
        price_checked_at=st.price_checked_at.isoformat() if st.price_checked_at else None,
        lead_time_days=st.lead_time_days,
        target_checked_at=st.target_checked_at.isoformat() if st.target_checked_at else None,
        buyer_id=st.buyer_id,
        buyer_name=st.buyer_name,
        po_ownership=st.po_ownership,
        po_type_code=st.po_type_code,
        buyer_checked_at=st.buyer_checked_at.isoformat() if st.buyer_checked_at else None,
        can_purchase=can_purchase,
        block_reasons=block_reasons,
        team_stock=_team_stock_out(team_stock),
    )


class ItemOut(BaseModel):
    item: str
    item_desc: str
    catalog_group: str
    category_code: str
    maker: str
    model: str
    inventory_item_id: str
    updated_at: str
    status: ItemStatusOut | None = None


def _out(
    r: Item,
    st: ItemStatus | None = None,
    team_stock: list[ItemTeamStock] | None = None,
) -> ItemOut:
    return ItemOut(
        item=r.item,
        item_desc=r.item_desc,
        catalog_group=r.catalog_group,
        category_code=r.category_code,
        maker=r.maker,
        model=r.model,
        inventory_item_id=r.inventory_item_id,
        updated_at=r.updated_at.isoformat(),
        status=_status_out(st, team_stock),
    )


class ItemPage(BaseModel):
    items: list[ItemOut]
    total: int


class LookupIn(BaseModel):
    codes: list[str] = Field(min_length=1, max_length=svc.MAX_LOOKUP * 2)


class LookupOut(BaseModel):
    items: list[ItemOut]
    not_found: list[str]
    fetched: list[str]


class CheckOut(BaseModel):
    items: list[ItemOut]
    not_found: list[str]


class StockSearchIn(BaseModel):
    category_code: str = Field(default="", max_length=50)
    category_desc: str = Field(default="", max_length=200)
    model: str = Field(default="", max_length=200)
    models: list[Annotated[str, Field(max_length=200)]] = Field(
        default_factory=list, description="Several maker models; EMS is asked once per model."
    )
    stock_only: bool = False


class StockSearchOut(BaseModel):
    items: list[ItemOut]
    total: int
    models_without_results: list[str] = Field(default_factory=list)


class RefreshIn(BaseModel):
    codes: list[str] = Field(min_length=1, max_length=status_svc.MAX_MANUAL_REFRESH * 2)


class RefreshJobOut(BaseModel):
    job_id: str
    running: bool
    total: int
    done: int
    failed: int
    skipped: int
    not_found: list[str]
    started_at: str | None
    finished_at: str | None
    last_error: str
    phase: str = ""


class SingleItemStatusOut(BaseModel):
    item: str
    status: ItemStatusOut | None


class HistoryRowOut(BaseModel):
    id: int
    item: str
    field: str
    old_value: str
    new_value: str
    changed_at: str
    previous_checked_at: str | None
    source: str


def _hist_out(h: ItemStatusHistory) -> HistoryRowOut:
    return HistoryRowOut(
        id=h.id,
        item=h.item,
        field=h.field,
        old_value=h.old_value,
        new_value=h.new_value,
        changed_at=h.changed_at.isoformat(),
        previous_checked_at=h.previous_checked_at.isoformat() if h.previous_checked_at else None,
        source=h.source,
    )


class HistoryPageOut(BaseModel):
    items: list[HistoryRowOut]
    total: int


class WatchIn(BaseModel):
    codes: list[str] = Field(min_length=1, max_length=svc.MAX_LOOKUP)
    source: str = Field(default="requisition", max_length=50)


class UnwatchIn(BaseModel):
    codes: list[str] = Field(min_length=1, max_length=svc.MAX_LOOKUP)


class WatchOut(BaseModel):
    codes: list[str]


class DailyRefreshOut(BaseModel):
    enabled: bool
    daily_at: str
    timezone: str
    running: bool
    last_run_at: str | None
    last_total: int
    last_done: int
    last_failed: int
    last_skipped: int
    last_error: str


class SyncStartIn(BaseModel):
    #: selected: the categories in ``category_codes``; stale: not crawled for ``stale_hours`` or
    #: failed; all: every category. Excluded categories are skipped by stale and all.
    mode: sync_svc.CrawlMode | None = None
    category_codes: list[str] = Field(default_factory=list, max_length=5000)
    #: Older form of ``mode``: true = stale, false = all.
    only_stale: bool = False


class CrawlSettingsOut(BaseModel):
    interval_seconds: float
    row_cap: int
    stale_hours: int
    max_consecutive_errors: int
    excluded: list[str]


class CrawlConfigOut(BaseModel):
    settings: CrawlSettingsOut
    #: The values used when nothing is saved (env), for "back to defaults".
    defaults: CrawlSettingsOut
    #: Name it when saving; null: never saved.
    version: int | None
    updated_at: str | None
    updated_by: str


class CrawlConfigIn(BaseModel):
    version: int | None = None
    settings: dict[str, object]


class SyncStatusOut(BaseModel):
    running: bool
    phase: str
    categories_total: int
    categories_done: int
    categories_failed: int
    current_category: str
    items_upserted: int
    started_at: str | None
    finished_at: str | None
    last_error: str


class ItemCategoryOut(BaseModel):
    code: str
    description: str
    item_count: int | None
    last_synced_at: str | None
    last_error: str
    maybe_truncated: bool


class CategoryListOut(BaseModel):
    categories: list[ItemCategoryOut]


def _cat_out(c: ItemCategory) -> ItemCategoryOut:
    return ItemCategoryOut(
        code=c.code,
        description=c.description,
        item_count=c.item_count,
        last_synced_at=c.last_synced_at.isoformat() if c.last_synced_at else None,
        last_error=c.last_error,
        maybe_truncated=c.maybe_truncated,
    )


@dataclass
class ItemQuery:
    """Query parameters of the catalogue search."""

    q: Annotated[str, Query(max_length=200)] = ""
    catalog_group: Annotated[str, Query(max_length=200)] = ""
    category_code: Annotated[str, Query(max_length=50)] = ""
    maker: Annotated[str, Query(max_length=200)] = ""
    limit: Annotated[int, Query(ge=1, le=500)] = 50
    offset: Annotated[int, Query(ge=0)] = 0


@router.get("", summary="Search the item catalogue", response_model=ItemPage)
async def search_items(db: Db, _: CurrentUser, query: Annotated[ItemQuery, Depends()]) -> ItemPage:
    rows, total = await svc.search(db, svc.ItemSearch(
        q=query.q, catalog_group=query.catalog_group, category_code=query.category_code,
        maker=query.maker, limit=query.limit, offset=query.offset))
    codes = [r.item for r in rows]
    statuses = await status_svc.get_statuses_by_codes(db, codes)
    team_stocks = await status_svc.get_team_stock_by_codes(db, codes)
    return ItemPage(items=[_out(r, statuses.get(r.item), team_stocks.get(r.item)) for r in rows], total=total)


@router.post("/lookup", summary="Look up items in EMS", response_model=LookupOut,
             responses={422: {"description": "INVALID_ITEM_CODE, TOO_MANY_CODES"},
                        502: {"description": "EMS or ops-workflow error"},
                        503: {"description": "OPSFLOW_UNAVAILABLE"},
                        504: {"description": "DIRECTORY_SEARCH_TIMEOUT"}})
async def lookup_items(request: Request, body: LookupIn, db: Db, _: CurrentUser) -> LookupOut:
    found = await svc.lookup(db, body.codes, request.app.state.directory)
    codes = [r.item for r in found.items]
    statuses = await status_svc.get_statuses_by_codes(db, codes)
    team_stocks = await status_svc.get_team_stock_by_codes(db, codes)
    return LookupOut(
        items=[_out(r, statuses.get(r.item), team_stocks.get(r.item)) for r in found.items],
        not_found=found.not_found,
        fetched=found.fetched,
    )


@router.post(
    "/check", summary="Check items (Q-Code verification)",
    response_model=CheckOut,
    responses={422: {"description": "INVALID_ITEM_CODE, TOO_MANY_CODES"}},
)
async def check_items(request: Request, body: LookupIn, db: Db, _: CurrentUser) -> CheckOut:
    """Return catalog rows + stored item_status (never calls interlocks or item-detail)."""
    found = await svc.lookup(db, body.codes, request.app.state.directory)
    codes = [r.item for r in found.items]
    statuses = await status_svc.get_statuses_by_codes(db, codes)
    team_stocks = await status_svc.get_team_stock_by_codes(db, codes)
    return CheckOut(
        items=[_out(r, statuses.get(r.item), team_stocks.get(r.item)) for r in found.items],
        not_found=found.not_found,
    )


@router.post(
    "/stock-search",
    summary="Search EMS stock status by category or model",
    response_model=StockSearchOut,
    responses={
        422: {"description": "SEARCH_CRITERIA_REQUIRED"},
        502: {"description": "EMS or ops-workflow error"},
        503: {"description": "OPSFLOW_UNAVAILABLE"},
        504: {"description": "DIRECTORY_SEARCH_TIMEOUT"},
    },
)
async def stock_search_items(
    request: Request, body: StockSearchIn, db: Db, _: CurrentUser
) -> StockSearchOut:
    """Fetch matching items from EMS stock status (catalog and/or models) and store them."""
    found = await status_svc.search_stock_items(
        db,
        request.app.state.directory,
        category_code=body.category_code,
        category_desc=body.category_desc,
        models=[body.model, *body.models],
        stock_only=body.stock_only,
    )
    codes = [r.item for r in found.items]
    statuses = await status_svc.get_statuses_by_codes(db, codes)
    team_stocks = await status_svc.get_team_stock_by_codes(db, codes)
    return StockSearchOut(
        items=[_out(r, statuses.get(r.item), team_stocks.get(r.item)) for r in found.items],
        total=len(found.items),
        models_without_results=found.models_without_results,
    )


@router.get("/categories", summary="List item categories", response_model=CategoryListOut)
async def list_item_categories(db: Db, _: CurrentUser) -> CategoryListOut:
    cats = await sync_svc.list_categories(db)
    return CategoryListOut(categories=[_cat_out(c) for c in cats])


def _crawl_defaults(request: Request) -> sync_svc.CrawlSettings:
    settings = request.app.state.settings
    return sync_svc.CrawlSettings(
        interval_seconds=settings.item_sync_interval_seconds, row_cap=settings.item_sync_row_cap
    )


def _crawl_out(crawl: sync_svc.CrawlSettings) -> CrawlSettingsOut:
    return CrawlSettingsOut(**sync_svc.crawl_settings_value(crawl))


async def _crawl_config(request: Request, db: AsyncSession) -> CrawlConfigOut:
    defaults = _crawl_defaults(request)
    row = await sync_svc.read_crawl_config(db)
    return CrawlConfigOut(
        settings=_crawl_out(sync_svc.crawl_settings_from(row.value if row else None, defaults)),
        defaults=_crawl_out(defaults),
        version=row.version if row else None,
        updated_at=row.updated_at.isoformat() if row else None,
        updated_by=row.updated_by if row else "",
    )


@router.post(
    "/categories/refresh", summary="Load the category list from EMS (step 1 of the crawl)",
    response_model=CategoryListOut,
    responses={409: {"description": "SYNC_ALREADY_RUNNING"}},
)
async def refresh_item_categories(request: Request, db: Db, _admin: ItemLoader) -> CategoryListOut:
    manager: sync_svc.ItemSyncManager = request.app.state.item_sync
    if manager.running:
        raise ConflictError("A crawl is running; wait for it or stop it first.", code="SYNC_ALREADY_RUNNING")
    cats = await sync_svc.refresh_categories(db, request.app.state.directory)
    return CategoryListOut(categories=[_cat_out(c) for c in cats])


@router.get("/crawl-settings", summary="Crawl settings", response_model=CrawlConfigOut)
async def get_crawl_settings(request: Request, db: Db, _admin: ItemLoader) -> CrawlConfigOut:
    return await _crawl_config(request, db)


@router.put(
    "/crawl-settings", summary="Save the crawl settings", response_model=CrawlConfigOut,
    responses={409: {"description": "CONFIG_CHANGED"}, 422: {"description": "CONFIG_INVALID"}},
)
async def save_crawl_settings(
    request: Request, body: CrawlConfigIn, db: Db, admin: ItemLoader
) -> CrawlConfigOut:
    await sync_svc.save_crawl_settings(
        db, _crawl_defaults(request), body.version, body.settings, admin.employee_number
    )
    return await _crawl_config(request, db)


@router.post(
    "/sync", summary="Crawl item categories from EMS (step 2: selected, stale or all)",
    response_model=SyncStatusOut,
    responses={409: {"description": "SYNC_ALREADY_RUNNING, NO_CATEGORIES"},
               422: {"description": "NO_CATEGORY_CHOSEN"}},
)
async def start_item_sync(
    request: Request,
    db: Db,
    _admin: ItemLoader,
    body: SyncStartIn | None = None,
) -> SyncStatusOut:
    body = body or SyncStartIn()
    mode = body.mode or ("stale" if body.only_stale else "all")
    if mode == "selected" and not body.category_codes:
        raise AppError("Choose at least one category to crawl.", code="NO_CATEGORY_CHOSEN", status_code=422)
    if not await sync_svc.list_categories(db):
        raise ConflictError("Load the category list from EMS first.", code="NO_CATEGORIES")
    manager: sync_svc.ItemSyncManager = request.app.state.item_sync
    status = manager.start(
        request.app.state.sessionmaker,
        request.app.state.directory,
        crawl=await sync_svc.load_crawl_settings(db, _crawl_defaults(request)),
        mode=mode,
        category_codes=body.category_codes,
    )
    return SyncStatusOut(**status)


@router.get("/sync", summary="Item catalogue sync status", response_model=SyncStatusOut)
async def get_item_sync(request: Request, _admin: ItemLoader) -> SyncStatusOut:
    manager: sync_svc.ItemSyncManager = request.app.state.item_sync
    return SyncStatusOut(**manager.status())


@router.post("/sync/stop", summary="Stop the item catalogue sync", response_model=SyncStatusOut)
async def stop_item_sync(request: Request, _admin: ItemLoader) -> SyncStatusOut:
    manager: sync_svc.ItemSyncManager = request.app.state.item_sync
    return SyncStatusOut(**manager.stop())


@router.post(
    "/status/refresh", summary="Refresh item status from EMS",
    response_model=RefreshJobOut,
    responses={422: {"description": "EMPTY_CODES, INVALID_ITEM_CODE, TOO_MANY_CODES"}},
)
async def start_status_refresh(
    request: Request,
    body: RefreshIn,
    _: CurrentUser,
) -> RefreshJobOut:
    manager: status_svc.ItemStatusRefreshManager = request.app.state.item_status_refresh
    settings = request.app.state.settings
    job = manager.start(
        request.app.state.sessionmaker,
        request.app.state.directory,
        body.codes,
        status_svc.RefreshOptions(
            min_age_seconds=settings.price_min_age_seconds,
            detail_interval_seconds=settings.price_detail_interval_seconds,
            interlock_batch_size=settings.price_interlock_batch_size,
        ),
    )
    return RefreshJobOut(**job)


@router.get(
    "/status/refresh/{job_id}", summary="Item status refresh progress",
    response_model=RefreshJobOut,
    responses={404: {"description": "JOB_NOT_FOUND"}},
)
async def get_status_refresh(request: Request, job_id: str, _: CurrentUser) -> RefreshJobOut:
    manager: status_svc.ItemStatusRefreshManager = request.app.state.item_status_refresh
    job = manager.get(job_id)
    if job is None:
        raise AppError(f"Refresh job '{job_id}' not found.", code="JOB_NOT_FOUND", status_code=404)
    return RefreshJobOut(**job)


@router.get("/status/changes", summary="List item status changes", response_model=HistoryPageOut)
async def list_status_changes(
    db: Db,
    _: CurrentUser,
    since: Annotated[str, Query(max_length=50)] = "",
    field: Annotated[str, Query(max_length=60)] = "",
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> HistoryPageOut:
    since_dt: datetime | None = None
    if since.strip():
        try:
            parsed = datetime.fromisoformat(since.strip().replace("Z", "+00:00"))
            since_dt = parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)
        except ValueError as exc:
            raise AppError(
                f"Invalid ISO datetime for 'since': '{since}'.",
                code="INVALID_DATETIME",
                status_code=422,
            ) from exc
    rows, total = await status_svc.list_changes(db, since=since_dt, field=field, limit=limit, offset=offset)
    return HistoryPageOut(items=[_hist_out(r) for r in rows], total=total)


@router.get("/status/daily", summary="Daily refresh status", response_model=DailyRefreshOut)
async def get_daily_status(request: Request, _admin: ItemLoader) -> DailyRefreshOut:
    info: status_svc.DailyRefreshInfo = request.app.state.item_daily_refresh_info
    return DailyRefreshOut(**info.to_dict())


class BuyersIn(BaseModel):
    codes: list[str] = Field(min_length=1, max_length=status_svc.MAX_BUYER_CODES)


class ItemBuyerOut(BaseModel):
    item: str
    buyer_id: str
    buyer_name: str
    po_ownership: str
    po_type_code: str
    buyer_checked_at: str | None


@router.post("/buyers", summary="Read the purchaser assignment of items from EMS",
             response_model=list[ItemBuyerOut])
async def refresh_item_buyers(body: BuyersIn, request: Request, _: CurrentUser) -> list[ItemBuyerOut]:
    rows = await status_svc.refresh_buyers(
        request.app.state.sessionmaker, request.app.state.directory, body.codes,
    )
    return [
        ItemBuyerOut(
            item=st.item, buyer_id=st.buyer_id, buyer_name=st.buyer_name,
            po_ownership=st.po_ownership, po_type_code=st.po_type_code,
            buyer_checked_at=st.buyer_checked_at.isoformat() if st.buyer_checked_at else None,
        )
        for st in rows
    ]


@router.post("/watch", summary="Watch items", response_model=WatchOut)
async def watch_items(body: WatchIn, db: Db, user: CurrentUser) -> WatchOut:
    codes = await status_svc.watch_codes(db, body.codes, registered_by=user.employee_number, source=body.source)
    return WatchOut(codes=codes)


@router.delete("/watch", summary="Stop watching items", response_model=WatchOut)
async def unwatch_items(
    db: Db,
    _: CurrentUser,
    body: Annotated[UnwatchIn, Body()],
) -> WatchOut:
    codes = await status_svc.unwatch_codes(db, body.codes)
    return WatchOut(codes=codes)


@router.get("/{code}/status", summary="Item status", response_model=SingleItemStatusOut)
async def get_item_status(code: str, db: Db, _: CurrentUser) -> SingleItemStatusOut:
    clean = code.strip().upper()
    st = await status_svc.get_status(db, clean)
    team_stocks = await status_svc.get_team_stock_by_codes(db, [clean])
    return SingleItemStatusOut(item=clean, status=_status_out(st, team_stocks.get(clean)))


class DetailIn(BaseModel):
    force: bool = False


@router.post("/{code}/detail", summary="Refresh item detail from EMS", response_model=SingleItemStatusOut)
async def refresh_item_detail(
    code: str,
    request: Request,
    db: Db,
    _: CurrentUser,
    body: Annotated[DetailIn | None, Body()] = None,
) -> SingleItemStatusOut:
    clean = code.strip().upper()
    st = await status_svc.refresh_detail(
        request.app.state.sessionmaker,
        request.app.state.directory,
        clean,
        force=body.force if body is not None else False,
    )
    if st is None:
        raise AppError(f"Item {clean} not found in catalog", code="item_not_found", status_code=404)
    team_stocks = await status_svc.get_team_stock_by_codes(db, [st.item])
    return SingleItemStatusOut(item=st.item, status=_status_out(st, team_stocks.get(st.item)))


@router.get("/{code}/status/history", summary="Item status history", response_model=HistoryPageOut)
async def get_item_status_history(
    code: str,
    db: Db,
    _: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> HistoryPageOut:
    rows, total = await status_svc.list_history(db, code, limit=limit, offset=offset)
    return HistoryPageOut(items=[_hist_out(r) for r in rows], total=total)
