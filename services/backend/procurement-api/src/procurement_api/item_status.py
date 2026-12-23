"""Volatile EMS item status (interlocks, item-detail pricing/detail), change history, and watch list.

See docs/qcode-lookup-plan.md, section 4.2:
* ``refresh_codes`` refreshes interlocks in batches of up to 100 inventoryItemIds and item-detail detail
  sequentially with a configurable delay.
* ``item_status_history`` is append-only and records a row only when a normalized field value
  actually changes (or on the first check with ``source="first"``).
* Interlock-only updates never touch item-detail fields.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from procurement_api import items as items_svc
from procurement_api.directory import OpsflowDirectory
from procurement_api.errors import AppError
from procurement_api.models import Item, ItemStatus, ItemStatusHistory, ItemTeamStock, ItemWatch

logger = logging.getLogger("procurement_api.item_status")

MAX_MANUAL_REFRESH = 50
MAX_CONSECUTIVE_DETAIL_ERRORS = 3
MAX_JOBS_KEPT = 50

# Field name in history -> (attribute on ItemStatus, kind: "bool" | "num" | "str")
INTERLOCK_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("stop_po", "stop_po", "bool"),
    ("disuse", "disuse", "bool"),
    ("aging", "aging", "bool"),
    ("unit_price_status_code", "unit_price_status_code", "str"),
    ("unit_price_flag", "unit_price_flag", "str"),
    ("transfer", "transfer", "bool"),
    ("transfer_qty", "transfer_qty", "num"),
    ("wait_repair", "wait_repair", "bool"),
    ("wait_repair_qty", "wait_repair_qty", "num"),
    ("po_opt_target", "po_opt_target", "bool"),
    ("status", "item_status_code", "str"),
    ("quality_mgt_target", "quality_mgt_target", "bool"),
)

PRICE_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("unit_price_po", "unit_price_po", "num"),
    ("lowest_unit_price", "lowest_unit_price", "num"),
    ("unit_price_gap_pct", "unit_price_gap_pct", "num"),
)

TARGET_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("min_order_qty", "min_order_qty", "num"),
    ("lead_time_days", "lead_time_days", "num"),
)

BUYER_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("buyer_id", "buyer_id", "str"),
    ("po_ownership", "po_ownership", "str"),
)

MAX_BUYER_CODES = 50

CATALOG_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("ref_price", "ref_price", "num"),
    ("ref_price_repair", "ref_price_repair", "num"),
    ("ref_price_reuse", "ref_price_reuse", "num"),
    ("red_flag", "red_flag", "bool"),
)

DETAIL_FIELDS: tuple[tuple[str, str, str], ...] = (
    ("stop_po_reason", "stop_po_reason", "str"),
    ("stop_po_desc", "stop_po_desc", "str"),
    ("stop_po_requestor", "stop_po_requestor", "str"),
    ("stop_po_implemented_at", "stop_po_implemented_at", "str"),
    ("unit_price_po_exact", "unit_price_po_exact", "num"),
    ("vendor_name", "vendor_name", "str"),
    ("request_qty", "request_qty", "num"),
    ("po_standby_qty", "po_standby_qty", "num"),
    ("po_remained_qty", "po_remained_qty", "num"),
)


def parse_flag(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    return str(value).strip().upper() in {"Y", "YES", "TRUE", "1"}


def parse_float(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "")
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def parse_str(value: Any, max_len: int | None = None) -> str:
    text = "" if value is None else str(value).strip()
    return text[:max_len] if max_len else text


def normalize_for_history(value: Any, kind: str) -> str:
    """Canonical string representation so equivalent values never trigger spurious history rows."""
    if kind == "bool":
        return "true" if parse_flag(value) else "false"
    if kind == "num":
        num = parse_float(value)
        if num is None:
            return ""
        try:
            d = Decimal(str(num)).normalize()
            text = format(d, "f")
            if "." in text:
                text = text.rstrip("0").rstrip(".")
            return "0" if text in {"", "-0"} else text
        except InvalidOperation:
            return str(num)
    return parse_str(value)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def _apply_and_record(
    db: AsyncSession,
    row: ItemStatus,
    new_values: dict[str, Any],
    field_specs: tuple[tuple[str, str, str], ...],
    *,
    is_first: bool,
    previous_checked_at: datetime | None,
    now: datetime,
    reason: str,
) -> bool:
    """Compare normalized values, append history rows on change (or first), and update ``row``."""
    changed_any = False
    for hist_field, attr, kind in field_specs:
        if attr not in new_values:
            continue
        new_val = new_values[attr]
        old_val = getattr(row, attr)
        old_norm = normalize_for_history(old_val, kind)
        new_norm = normalize_for_history(new_val, kind)
        setattr(row, attr, new_val)

        if is_first:
            db.add(
                ItemStatusHistory(
                    item=row.item,
                    field=hist_field,
                    old_value="",
                    new_value=new_norm,
                    changed_at=now,
                    previous_checked_at=None,
                    source="first",
                )
            )
            changed_any = True
        elif old_norm != new_norm:
            db.add(
                ItemStatusHistory(
                    item=row.item,
                    field=hist_field,
                    old_value=old_norm,
                    new_value=new_norm,
                    changed_at=now,
                    previous_checked_at=previous_checked_at,
                    source=reason,
                )
            )
            changed_any = True

    if changed_any:
        row.status_changed_at = now
    return changed_any


async def _get_or_create_status(db: AsyncSession, code: str) -> ItemStatus:
    existing = await db.get(ItemStatus, code)
    if existing is None:
        existing = ItemStatus(item=code)
        db.add(existing)
    return existing


@dataclass
class RefreshSummary:
    total: int = 0
    done: int = 0
    failed: int = 0
    skipped: int = 0
    not_found: list[str] | None = None
    last_error: str = ""
    stock_ok: int = 0
    interlock_ok: int = 0
    price_ok: int = 0
    target_ok: int = 0
    detail_ok: int = 0
    # Current step: stock | interlock | price | target | detail | "" (finished).
    phase: str = ""


def price_sites() -> list[str]:
    """The company's EMS sites (``ems.sites`` of the endpoint map): price-by-site reads usd<site>."""
    from ems_auth.endpoints import section

    return [str(s) for s in section("ems")["sites"]]


def _apply_catalog(
    db: AsyncSession,
    st: ItemStatus,
    raw: dict[str, Any],
    *,
    now: datetime,
    reason: str,
) -> None:
    """Apply stock-status catalog & stock fields to ``st`` (recording history for ``CATALOG_FIELDS``)."""
    prev_checked = _as_utc(st.stock_checked_at)
    is_first = prev_checked is None
    new_vals: dict[str, Any] = {
        "ref_price": parse_float(raw.get("ref_price")),
        "ref_price_repair": parse_float(raw.get("ref_price_repair")),
        "ref_price_reuse": parse_float(raw.get("ref_price_reuse")),
        "red_flag": parse_flag(raw.get("red_flag")),
    }
    _apply_and_record(
        db,
        st,
        new_vals,
        CATALOG_FIELDS,
        is_first=is_first,
        previous_checked_at=prev_checked,
        now=now,
        reason=reason,
    )
    st.onhand_qty = parse_float(raw.get("stock_onhand_qty"))
    st.allocated_qty = parse_float(raw.get("stock_allocated_qty"))
    st.available_qty = parse_float(raw.get("stock_available_qty"))
    st.stock_transfer_qty = parse_float(raw.get("stock_transfer_qty"))
    st.stock_repair_request_qty = parse_float(raw.get("stock_repair_request_qty"))
    st.stock_wait_repair_qty = parse_float(raw.get("stock_wait_repair_qty"))
    if raw.get("uom"):
        st.uom = parse_str(raw.get("uom"), 20)
    if raw.get("fdm_url"):
        st.fdm_url = parse_str(raw.get("fdm_url"))
    if raw.get("buy_item_type"):
        st.buy_item_type = parse_str(raw.get("buy_item_type"), 100)
    st.stock_checked_at = now


def parse_step_errors(raw: str | None) -> dict[str, str]:
    """Parse ``ItemStatus.step_errors`` JSON text into a ``{step: message}`` dict."""
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {str(k): str(v) for k, v in data.items() if v}


def _set_step_error(st: ItemStatus, step: str, err_msg: str) -> None:
    """Record ``err_msg`` for ``step`` on ``st.step_errors``, or clear it when empty."""
    errors = parse_step_errors(st.step_errors)
    if err_msg:
        errors[step] = err_msg
    else:
        errors.pop(step, None)
    st.step_errors = json.dumps(errors) if errors else ""


def _apply_interlock(
    db: AsyncSession,
    st: ItemStatus,
    raw: dict[str, Any],
    *,
    now: datetime,
    reason: str,
) -> Literal["on", "off"] | None:
    """Apply interlock flags to ``st``. Returns ``"on"`` (N->Y), ``"off"`` (Y->N), or ``None``."""
    prev_checked = _as_utc(st.checked_at)
    is_first = prev_checked is None
    prev_stop_po = bool(st.stop_po)
    new_stop_po = parse_flag(raw.get("stop_po_flag"))
    new_vals: dict[str, Any] = {
        "stop_po": new_stop_po,
        "disuse": parse_flag(raw.get("disuse_inventory_flag")),
        "aging": parse_flag(raw.get("aging_flag")),
        "unit_price_status_code": parse_str(raw.get("unit_price_status_code"), 30),
        "unit_price_flag": parse_str(raw.get("unit_price_flag"), 10),
        "transfer": parse_flag(raw.get("transfer_flag")),
        "transfer_qty": parse_float(raw.get("transfer_qty")) or 0.0,
        "wait_repair": parse_flag(raw.get("wait_repair_flag")),
        "wait_repair_qty": parse_float(raw.get("wait_repair_qty")) or 0.0,
        "po_opt_target": parse_flag(raw.get("po_opt_target_flag")),
        "item_status_code": parse_str(raw.get("item_status_code"), 50),
        "quality_mgt_target": parse_flag(raw.get("quality_mgt_target_flag")),
    }
    _apply_and_record(
        db,
        st,
        new_vals,
        INTERLOCK_FIELDS,
        is_first=is_first,
        previous_checked_at=prev_checked,
        now=now,
        reason=reason,
    )
    st.checked_at = now
    st.last_error = ""
    if (not prev_stop_po) and new_stop_po:
        return "on"
    if prev_stop_po and (not new_stop_po):
        return "off"
    return None


def _apply_price(
    db: AsyncSession,
    st: ItemStatus,
    raw: dict[str, Any],
    *,
    now: datetime,
    reason: str,
) -> None:
    """Apply price-by-site PO price & site price comparison fields to ``st``."""
    prev_checked = _as_utc(st.price_checked_at)
    is_first = prev_checked is None
    new_vals: dict[str, Any] = {
        "unit_price_po": parse_float(raw.get("unit_price_po_usd")),
        "lowest_unit_price": parse_float(raw.get("lowest_unit_price")),
        "unit_price_gap_pct": parse_float(raw.get("unit_price_gap_pct")),
    }
    _apply_and_record(
        db,
        st,
        new_vals,
        PRICE_FIELDS,
        is_first=is_first,
        previous_checked_at=prev_checked,
        now=now,
        reason=reason,
    )
    sites: dict[str, float] = {}
    raw_columns = raw.get("site_columns")
    columns: dict[str, Any] = raw_columns if isinstance(raw_columns, dict) else {}
    for org in price_sites():
        val = parse_float(columns.get(f"usd{org}"))
        if val is not None:
            sites[org] = val
    st.price_by_site = json.dumps(sites) if sites else ""
    st.lowest_unit_price_org = parse_str(raw.get("lowest_unit_price_org"), 10)
    st.price_checked_at = now


def _apply_target(
    db: AsyncSession,
    st: ItemStatus,
    raw: dict[str, Any],
    *,
    now: datetime,
    reason: str,
) -> None:
    """Apply target-stock detail target-stock fields (MOQ, lead time) to ``st``."""
    prev_checked = _as_utc(st.target_checked_at)
    is_first = prev_checked is None
    new_vals: dict[str, Any] = {
        "min_order_qty": parse_float(raw.get("min_order_qty")),
        "lead_time_days": parse_float(raw.get("lead_time_days")),
    }
    _apply_and_record(
        db,
        st,
        new_vals,
        TARGET_FIELDS,
        is_first=is_first,
        previous_checked_at=prev_checked,
        now=now,
        reason=reason,
    )
    st.target_checked_at = now


def _apply_detail(
    db: AsyncSession,
    st: ItemStatus,
    raw: dict[str, Any],
    *,
    now: datetime,
    reason: str,
) -> None:
    """Apply item-detail detail fields to ``st`` (reads ``stop_po_reason`` from ``stop_po``)."""
    prev_detail = _as_utc(st.detail_checked_at)
    is_first_detail = prev_detail is None
    stop_po_reason = parse_str(raw.get("stop_po"))
    new_detail: dict[str, Any] = {
        "stop_po_reason": stop_po_reason,
        "stop_po_desc": parse_str(raw.get("stop_po_desc")),
        "stop_po_requestor": parse_str(raw.get("stop_po_requestor"), 100),
        "stop_po_implemented_at": parse_str(raw.get("stop_po_implemented_at"), 30),
        "unit_price_po_exact": parse_float(raw.get("unit_price_po")),
        "vendor_name": parse_str(raw.get("vendor_name"), 200),
        "request_qty": parse_float(raw.get("request_qty")),
        "po_standby_qty": parse_float(raw.get("po_standby_qty")),
        "po_remained_qty": parse_float(raw.get("po_remained_qty")),
    }
    _apply_and_record(
        db,
        st,
        new_detail,
        DETAIL_FIELDS,
        is_first=is_first_detail,
        previous_checked_at=prev_detail,
        now=now,
        reason=reason,
    )
    st.stop_po_detail = bool(stop_po_reason)
    if raw.get("hold_reason") is not None:
        st.hold_reason = parse_str(raw.get("hold_reason"))
    st.detail_checked_at = now


async def _upsert_item_from_stock_status(
    db: AsyncSession, raw: dict[str, Any], now: datetime
) -> Item | None:
    """Create or update an ``Item`` master row from an stock-status ``lookup_items`` row."""
    code = parse_str(raw.get("item"), 50).upper()
    if not code:
        return None
    item = await db.get(Item, code)
    if item is None:
        item = Item(
            item=code,
            item_desc=parse_str(raw.get("item_desc"), 255),
            catalog_group=parse_str(raw.get("catalog_group"), 120),
            maker=parse_str(raw.get("maker"), 120),
            model=parse_str(raw.get("model"), 120),
            inventory_item_id=parse_str(raw.get("inventory_item_id"), 50),
        )
        db.add(item)
    else:
        if raw.get("item_desc") is not None:
            item.item_desc = parse_str(raw.get("item_desc"), 255)
        if raw.get("catalog_group") is not None:
            item.catalog_group = parse_str(raw.get("catalog_group"), 120)
        if raw.get("maker") is not None:
            item.maker = parse_str(raw.get("maker"), 120)
        if raw.get("model") is not None:
            item.model = parse_str(raw.get("model"), 120)
        if raw.get("inventory_item_id"):
            item.inventory_item_id = parse_str(raw.get("inventory_item_id"), 50)
    return item


def _utcnow() -> datetime:
    return datetime.now(UTC)


@dataclass
class RefreshOptions:
    """How ``refresh_codes`` runs. ``min_age_seconds``: codes read that recently are skipped
    (anti-spam); ``detail_interval_seconds``: pause between the one-by-one item-detail calls."""

    reason: str = "manual"
    min_age_seconds: float = 300.0
    detail_interval_seconds: float = 3.0
    interlock_batch_size: int = 100
    include_detail: bool = True
    now_fn: Callable[[], datetime] = _utcnow
    on_progress: Callable[[RefreshSummary], None] | None = None


# price-by-site and target-stock detail are read in batches of this size.
STEP_BATCH = 100


@dataclass(frozen=True)
class _BatchStep:
    """One per-code EMS step read in batches (price-by-site prices, target-stock detail targets)."""

    name: str
    failure: str
    fetch: Callable[[OpsflowDirectory, list[str]], Awaitable[list[dict[str, Any]]]]
    apply: Callable[..., Any]
    ok_field: str


_PRICE_STEP = _BatchStep(
    name="price",
    failure="price-by-site price batch failed",
    fetch=lambda d, codes: d.fetch_item_po_prices(codes),
    apply=_apply_price,
    ok_field="price_ok",
)
_TARGET_STEP = _BatchStep(
    name="target",
    failure="target-stock detail target batch failed",
    fetch=lambda d, codes: d.fetch_item_targets(codes),
    apply=_apply_target,
    ok_field="target_ok",
)


def _unique_codes(codes: list[str]) -> list[str]:
    """Normalized codes in order, without repeats (normalized in lookup-sized slices)."""
    out: list[str] = []
    seen: set[str] = set()
    for start in range(0, len(codes), items_svc.MAX_LOOKUP):
        for code in items_svc.normalize(codes[start : start + items_svc.MAX_LOOKUP]):
            if code not in seen:
                seen.add(code)
                out.append(code)
    return out


def _rows_by_code(
    rows: list[dict[str, Any]], max_len: int | None = None
) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for r in rows:
        code = parse_str(r.get("item"), max_len).upper()
        if code:
            out[code] = r
    return out


def _needs_stop_po_reason(st: ItemStatus | None) -> bool:
    """Stop PO is on but EMS gave no reason yet: item-detail has it."""
    return st is not None and bool(st.stop_po) and not parse_str(st.stop_po_reason)


class _RefreshRun:
    """State shared by the steps of one ``refresh_codes`` run."""

    def __init__(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        directory: OpsflowDirectory,
        opts: RefreshOptions,
        summary: RefreshSummary,
    ) -> None:
        self.sessionmaker = sessionmaker
        self.directory = directory
        self.opts = opts
        self.summary = summary
        self.failed: set[str] = set()

    def now(self) -> datetime:
        return _as_utc(self.opts.now_fn()) or datetime.now(UTC)

    def progress(self) -> None:
        if self.opts.on_progress:
            self.opts.on_progress(self.summary)

    def fail(self, codes: list[str], err_msg: str) -> None:
        self.failed.update(codes)
        self.summary.failed = len(self.failed)
        self.summary.last_error = err_msg

    async def save_error(self, codes: list[str], err_msg: str, step: str | None) -> None:
        """Store the error on each code's status (and on its step, when given)."""
        async with self.sessionmaker() as db:
            for code in codes:
                st = await _get_or_create_status(db, code)
                st.last_error = err_msg
                if step:
                    _set_step_error(st, step, err_msg)
            await db.commit()

    async def skip_recent(self, codes: list[str]) -> list[str]:
        """Codes not read within ``min_age_seconds``; the others count as skipped."""
        now = self.now()
        async with self.sessionmaker() as db:
            existing = await get_statuses_by_codes(db, codes)
        min_age = timedelta(seconds=self.opts.min_age_seconds)
        to_read: list[str] = []
        for code in codes:
            st = existing.get(code)
            checked = _as_utc(st.checked_at) if st else None
            if checked is not None and self.opts.min_age_seconds > 0 and (now - checked) < min_age:
                self.summary.skipped += 1
            else:
                to_read.append(code)
        return to_read

    async def read_stock(self, codes: list[str]) -> list[Item]:
        """Step 1, stock-status in batches of 200: catalogue row and stock. Returns the codes EMS knows."""
        found: list[Item] = []
        not_found: list[str] = []
        for start in range(0, len(codes), items_svc.MAX_LOOKUP):
            chunk = codes[start : start + items_svc.MAX_LOOKUP]
            try:
                rows = await self.directory.lookup_items(chunk)
            except Exception as exc:
                err_msg = f"stock-status lookup failed: {exc}"
                logger.warning(err_msg)
                self.fail(chunk, err_msg)
                continue
            found += await self._save_stock(chunk, _rows_by_code(rows, 50), not_found)
            self.progress()
        self.summary.not_found = not_found
        return found

    async def _save_stock(
        self, chunk: list[str], by_code: dict[str, dict[str, Any]], not_found: list[str]
    ) -> list[Item]:
        now = self.now()
        found: list[Item] = []
        async with self.sessionmaker() as db:
            for code in chunk:
                raw = by_code.get(code)
                item = await _upsert_item_from_stock_status(db, raw, now) if raw is not None else None
                if item is None:
                    not_found.append(code)
                    continue
                st = await _get_or_create_status(db, code)
                _apply_catalog(db, st, raw or {}, now=now, reason=self.opts.reason)
                found.append(item)
                self.summary.stock_ok += 1
            await db.commit()
        return found

    async def fail_missing_inventory(self, found: list[Item]) -> None:
        """Interlocks are read by inventory id: codes without one fail here."""
        missing = [it.item for it in found if not it.inventory_item_id]
        if not missing:
            return
        async with self.sessionmaker() as db:
            for code in missing:
                st = await _get_or_create_status(db, code)
                st.last_error = f"{code}: Missing inventory_item_id"
            await db.commit()
        self.fail(missing, f"{missing[-1]}: Missing inventory_item_id")
        self.progress()

    async def read_interlocks(self, items: list[Item]) -> tuple[set[str], set[str]]:
        """Step 2, interlocks in batches (max 100).

        Returns (codes that failed, codes whose stop PO flipped)."""
        failed: set[str] = set()
        flipped: set[str] = set()
        inv_to_code = {it.inventory_item_id: it.item for it in items}
        size = max(1, min(self.opts.interlock_batch_size, 100))
        for start in range(0, len(items), size):
            batch = items[start : start + size]
            chunk = [it.item for it in batch]
            try:
                rows = await self.directory.fetch_item_interlocks(
                    [it.inventory_item_id for it in batch]
                )
            except Exception as exc:
                err_msg = f"Interlock batch failed: {exc}"
                logger.warning(err_msg)
                failed.update(chunk)
                self.fail(chunk, err_msg)
                await self.save_error(chunk, err_msg, "interlock")
                self.progress()
                continue
            by_code = self._interlocks_by_code(rows, inv_to_code)
            await self._save_interlocks(chunk, by_code, failed, flipped)
            self.summary.failed = len(self.failed)
            self.progress()
        return failed, flipped

    @staticmethod
    def _interlocks_by_code(
        rows: list[dict[str, Any]], inv_to_code: dict[str, str]
    ) -> dict[str, dict[str, Any]]:
        """Interlock rows by code; a row without its code is matched by inventory id."""
        out: dict[str, dict[str, Any]] = {}
        for r in rows:
            inv_id = parse_str(r.get("inventory_item_id"))
            code = parse_str(r.get("item")).upper() or inv_to_code.get(inv_id, "")
            if code:
                out[code] = r
        return out

    async def _save_interlocks(
        self,
        chunk: list[str],
        by_code: dict[str, dict[str, Any]],
        failed: set[str],
        flipped: set[str],
    ) -> None:
        now = self.now()
        async with self.sessionmaker() as db:
            for code in chunk:
                st = await _get_or_create_status(db, code)
                raw = by_code.get(code)
                if raw is None:
                    err_msg = f"{code}: No interlock row returned"
                    st.last_error = err_msg
                    _set_step_error(st, "interlock", err_msg)
                    self.failed.add(code)
                    self.summary.last_error = err_msg
                    failed.add(code)
                    continue
                if _apply_interlock(db, st, raw, now=now, reason=self.opts.reason) is not None:
                    flipped.add(code)
                _set_step_error(st, "interlock", "")
                self.summary.interlock_ok += 1
            await db.commit()

    async def read_batch_step(self, codes: list[str], step: _BatchStep) -> None:
        """Steps 3 and 4 (price-by-site, target-stock detail) in batches of 100; a failed batch does not stop the run."""
        for start in range(0, len(codes), STEP_BATCH):
            chunk = codes[start : start + STEP_BATCH]
            try:
                rows = await step.fetch(self.directory, chunk)
            except Exception as exc:
                err_msg = f"{step.failure}: {exc}"
                logger.warning(err_msg)
                self.fail(chunk, err_msg)
                await self.save_error(chunk, err_msg, step.name)
                self.progress()
                continue
            by_code = _rows_by_code(rows)
            now = self.now()
            async with self.sessionmaker() as db:
                for code in chunk:
                    raw = by_code.get(code)
                    if raw is None:
                        continue
                    st = await _get_or_create_status(db, code)
                    step.apply(db, st, raw, now=now, reason=self.opts.reason)
                    _set_step_error(st, step.name, "")
                    setattr(self.summary, step.ok_field, getattr(self.summary, step.ok_field) + 1)
                await db.commit()
            self.progress()

    async def read_details(self, items: list[Item], active: set[str], flipped: set[str]) -> None:
        """Step 5, item-detail one code at a time, only where stop PO flipped or lacks its reason."""
        async with self.sessionmaker() as db:
            status_map = await get_statuses_by_codes(db, [it.item for it in items])
        targets = [
            it
            for it in items
            if it.item in flipped or _needs_stop_po_reason(status_map.get(it.item))
        ]
        # done counts only codes that finished every step: codes waiting for item-detail are not done yet.
        pending = {it.item for it in targets}
        self.summary.phase = "detail"
        self.summary.done = len(active - self.failed - pending)
        self.progress()
        errors_in_row = 0
        for idx, it in enumerate(targets):
            if idx > 0 and self.opts.detail_interval_seconds > 0:
                await asyncio.sleep(self.opts.detail_interval_seconds)
            ok = await self._read_detail(it)
            pending.discard(it.item)
            self.summary.done = len(active - self.failed - pending)
            self.progress()
            errors_in_row = 0 if ok else errors_in_row + 1
            if errors_in_row >= MAX_CONSECUTIVE_DETAIL_ERRORS:
                self.summary.last_error = (
                    f"Stopped after {MAX_CONSECUTIVE_DETAIL_ERRORS} consecutive item-detail errors "
                    f"(last: {self.summary.last_error})"
                )
                self.progress()
                break

    async def _read_detail(self, it: Item) -> bool:
        """One item-detail call; False when it failed (the error is stored on the code)."""
        try:
            row = await self.directory.fetch_item_detail(it.inventory_item_id)
        except Exception as exc:
            err_msg = f"{it.item}: {exc}"
            logger.warning("item-detail detail error for %s: %s", it.item, exc)
            self.fail([it.item], err_msg)
            await self.save_error([it.item], err_msg, "detail")
            return False
        now = self.now()
        if row is not None:
            async with self.sessionmaker() as db:
                st = await _get_or_create_status(db, it.item)
                _apply_detail(db, st, row, now=now, reason=self.opts.reason)
                _set_step_error(st, "detail", "")
                await db.commit()
            self.summary.detail_ok += 1
        return True


async def refresh_codes(
    sessionmaker: async_sessionmaker[AsyncSession],
    directory: OpsflowDirectory,
    codes: list[str],
    options: RefreshOptions | None = None,
) -> RefreshSummary:
    """Refresh Q-codes: 1. stock-status (200), 2. Interlock (100), 3. price-by-site (100), 4. target-stock detail (100), 5. item-detail."""
    opts = options or RefreshOptions()
    normalized = _unique_codes(codes)
    summary = RefreshSummary(total=len(normalized), not_found=[])
    run = _RefreshRun(sessionmaker, directory, opts, summary)
    run.progress()
    if not normalized:
        return summary
    to_read = await run.skip_recent(normalized)
    run.progress()
    if not to_read:
        return summary

    summary.phase = "stock"
    found = await run.read_stock(to_read)
    if not found:
        summary.phase = ""
        return summary

    summary.phase = "interlock"
    await run.fail_missing_inventory(found)
    with_inventory = [it for it in found if it.inventory_item_id]
    interlock_failed, flipped = await run.read_interlocks(with_inventory)
    items = [it for it in with_inventory if it.item not in interlock_failed]
    active = {it.item for it in items}

    summary.phase = "price"
    await run.read_batch_step([it.item for it in items], _PRICE_STEP)
    summary.phase = "target"
    await run.read_batch_step([it.item for it in items], _TARGET_STEP)

    summary.done = len(active) - len(run.failed & active)
    if not opts.include_detail or not items:
        summary.phase = ""
        run.progress()
        return summary

    await run.read_details(items, active, flipped)
    # Codes left after a stop on consecutive item-detail errors still finished the batch steps.
    summary.done = len(active - run.failed)
    summary.phase = ""
    return summary


async def refresh_detail(
    sessionmaker: async_sessionmaker[AsyncSession],
    directory: OpsflowDirectory,
    code: str,
    *,
    force: bool = False,
    now_fn: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> ItemStatus | None:
    """Fetch item-detail detail for a single Q-code, respecting 5m cache (or 30s when ``force=True``)."""
    norm_list = items_svc.normalize([code])
    if not norm_list:
        return None
    norm_code = norm_list[0]

    async with sessionmaker() as db:
        item = await db.get(Item, norm_code)
        if item is None:
            lookup_res = await items_svc.lookup(db, [norm_code], directory)
            if not lookup_res.items:
                return None
            item = lookup_res.items[0]

        st = await _get_or_create_status(db, norm_code)
        now = _as_utc(now_fn()) or datetime.now(UTC)
        detail_checked = _as_utc(st.detail_checked_at)
        if detail_checked is not None:
            age = (now - detail_checked).total_seconds()
            min_age = 30.0 if force else 300.0
            if age < min_age:
                return st

        if not item.inventory_item_id:
            return st

        detail_row = await directory.fetch_item_detail(item.inventory_item_id)
        if detail_row is not None:
            _apply_detail(db, st, detail_row, now=now, reason="detail")
            await db.commit()
            await db.refresh(st)
        return st


async def refresh_buyers(
    sessionmaker: async_sessionmaker[AsyncSession],
    directory: OpsflowDirectory,
    codes: list[str],
    *,
    now_fn: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> list[ItemStatus]:
    """Read the purchaser assignment (item-popup) of up to 50 Q-codes and keep it on item_status.

    item-popup searches with LIKE: only the row whose item is the code asked counts. A code EMS does
    not return keeps no buyer (assignment unknown), but its check time is still set.
    """
    norm = items_svc.normalize(codes)
    if not norm:
        return []
    if len(norm) > MAX_BUYER_CODES:
        raise AppError(f"At most {MAX_BUYER_CODES} codes per check.", code="TOO_MANY_CODES", status_code=422)
    rows = await directory.fetch_item_buyers(norm)
    by_code: dict[str, dict[str, Any]] = {}
    for row in rows:
        code = parse_str(row.get("item")).upper()
        if code in norm and code not in by_code:
            by_code[code] = row
    now = _as_utc(now_fn()) or datetime.now(UTC)
    out: list[ItemStatus] = []
    async with sessionmaker() as db:
        for code in norm:
            st = await _get_or_create_status(db, code)
            found = by_code.get(code)
            if found is not None:
                prev = _as_utc(st.buyer_checked_at)
                _apply_and_record(
                    db, st,
                    {"buyer_id": parse_str(found.get("buyer_id"), 30),
                     "po_ownership": parse_str(found.get("po_ownership"), 50)},
                    BUYER_FIELDS,
                    is_first=prev is None, previous_checked_at=prev, now=now, reason="buyer",
                )
                st.buyer_name = parse_str(found.get("buyer_name"), 200)
                st.po_type_code = parse_str(found.get("po_type_code"), 20)
            st.buyer_checked_at = now
            out.append(st)
        await db.commit()
        for st in out:
            await db.refresh(st)
    return out


@dataclass
class RefreshJobState:
    job_id: str
    running: bool = False
    total: int = 0
    done: int = 0
    failed: int = 0
    skipped: int = 0
    not_found: list[str] | None = None
    started_at: str | None = None
    finished_at: str | None = None
    last_error: str = ""
    phase: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "phase": self.phase,
            "running": self.running,
            "total": self.total,
            "done": self.done,
            "failed": self.failed,
            "skipped": self.skipped,
            "not_found": self.not_found or [],
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "last_error": self.last_error,
        }


class ItemStatusRefreshManager:
    """Tracks manual background item status refresh jobs in memory."""

    def __init__(self) -> None:
        self._jobs: dict[str, RefreshJobState] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}

    def get(self, job_id: str) -> dict[str, Any] | None:
        job = self._jobs.get(job_id)
        return job.to_dict() if job else None

    def start(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        directory: OpsflowDirectory,
        codes: list[str],
        options: RefreshOptions | None = None,
    ) -> dict[str, Any]:
        normalized = items_svc.normalize(codes)
        if not normalized:
            raise AppError("Give at least one item code.", code="EMPTY_CODES", status_code=422)
        if len(normalized) > MAX_MANUAL_REFRESH:
            raise AppError(
                f"Refresh at most {MAX_MANUAL_REFRESH} codes at a time.",
                code="TOO_MANY_CODES",
                status_code=422,
            )

        if len(self._jobs) >= MAX_JOBS_KEPT:
            oldest = next(iter(self._jobs))
            self._jobs.pop(oldest, None)

        job_id = uuid.uuid4().hex[:12]
        job = RefreshJobState(
            job_id=job_id,
            running=True,
            total=len(normalized),
            started_at=datetime.now(UTC).isoformat(),
        )
        self._jobs[job_id] = job

        def _update(summary: RefreshSummary) -> None:
            job.total = summary.total
            job.done = summary.done
            job.failed = summary.failed
            job.skipped = summary.skipped
            job.not_found = list(summary.not_found or [])
            job.last_error = summary.last_error
            job.phase = summary.phase

        async def _runner() -> None:
            try:
                summary = await refresh_codes(
                    sessionmaker,
                    directory,
                    normalized,
                    replace(options or RefreshOptions(), reason="manual", on_progress=_update),
                )
                _update(summary)
            except asyncio.CancelledError:
                job.last_error = "Cancelled"
                raise
            except Exception as exc:
                logger.exception("Item status refresh job %s failed", job_id)
                job.last_error = str(exc)
            finally:
                job.running = False
                job.finished_at = datetime.now(UTC).isoformat()
                self._tasks.pop(job_id, None)

        self._tasks[job_id] = asyncio.create_task(_runner(), name=f"item_status_refresh:{job_id}")
        return job.to_dict()

    async def shutdown(self) -> None:
        tasks = list(self._tasks.values())
        for t in tasks:
            if not t.done():
                t.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._tasks.clear()


@dataclass
class DailyRefreshInfo:
    enabled: bool = False
    daily_at: str = "06:00"
    timezone: str = "Asia/Ho_Chi_Minh"
    running: bool = False
    last_run_at: str | None = None
    last_total: int = 0
    last_done: int = 0
    last_failed: int = 0
    last_skipped: int = 0
    last_error: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "daily_at": self.daily_at,
            "timezone": self.timezone,
            "running": self.running,
            "last_run_at": self.last_run_at,
            "last_total": self.last_total,
            "last_done": self.last_done,
            "last_failed": self.last_failed,
            "last_skipped": self.last_skipped,
            "last_error": self.last_error,
        }


# ---------------------------------------------------------------------------
# Query & Watch helpers
# ---------------------------------------------------------------------------


MAX_STOCK_SEARCH_MODELS = 30


@dataclass
class StockSearchResult:
    items: list[Item]
    # Models EMS found nothing for, as the user typed them.
    models_without_results: list[str]


def distinct_models(models: list[str]) -> list[str]:
    """Models without blanks or repeats (case ignored), in the order given."""
    seen: dict[str, str] = {}
    for m in models:
        clean = m.strip()
        if clean and clean.upper() not in seen:
            seen[clean.upper()] = clean
    return list(seen.values())


def _check_stock_criteria(category_code: str, models: list[str]) -> None:
    if len(models) > MAX_STOCK_SEARCH_MODELS:
        raise AppError(
            f"Search at most {MAX_STOCK_SEARCH_MODELS} models at a time.",
            code="TOO_MANY_MODELS",
            status_code=422,
        )
    short_model = any(len(m) < 2 for m in models)
    if short_model or (len(category_code) < 4 and not models):
        raise AppError(
            "Provide a category code (at least 4 characters) or models of at least 2 characters.",
            code="SEARCH_CRITERIA_REQUIRED",
            status_code=422,
        )


async def search_stock_items(
    db: AsyncSession,
    directory: OpsflowDirectory,
    *,
    category_code: str = "",
    category_desc: str = "",
    models: list[str] | None = None,
    stock_only: bool = False,
) -> StockSearchResult:
    """Query EMS stock status by category and/or each model, upsert items and stock snapshot.

    One EMS call per model (EMS takes one model); an item found by several models is kept once.
    """
    clean_cat = category_code.strip().upper()
    clean_models = distinct_models(models or [])
    _check_stock_criteria(clean_cat, clean_models)
    now = _utcnow()
    items_by_code: dict[str, Item] = {}
    without_results: list[str] = []
    for model in clean_models or [""]:
        raw_rows = await directory.search_stock_items(
            category_code=clean_cat,
            category_desc=category_desc.strip(),
            model=model,
            stock_only=stock_only,
        )
        if model and not raw_rows:
            without_results.append(model)
        for raw in raw_rows:
            if parse_str(raw.get("item"), 50).upper() in items_by_code:
                continue
            item = await _store_stock_row(db, raw, clean_cat, now)
            if item is not None:
                items_by_code[item.item] = item
    await db.commit()
    return StockSearchResult(
        items=[items_by_code[k] for k in sorted(items_by_code)],
        models_without_results=without_results,
    )


async def _store_stock_row(
    db: AsyncSession, raw: dict[str, Any], category_code: str, now: datetime
) -> Item | None:
    item = await _upsert_item_from_stock_status(db, raw, now)
    if item is None:
        return None
    if category_code and not item.category_code:
        item.category_code = category_code[:50]
    st = await _get_or_create_status(db, item.item)
    _apply_catalog(db, st, raw, now=now, reason="manual")
    return item


async def get_statuses_by_codes(db: AsyncSession, codes: list[str]) -> dict[str, ItemStatus]:
    if not codes:
        return {}
    rows = await db.scalars(select(ItemStatus).where(ItemStatus.item.in_(codes)))
    return {r.item: r for r in rows}


async def get_status(db: AsyncSession, code: str) -> ItemStatus | None:
    clean = code.strip().upper()
    if not clean:
        return None
    return await db.get(ItemStatus, clean)


async def get_team_stock_by_codes(db: AsyncSession, codes: list[str]) -> dict[str, list[ItemTeamStock]]:
    """Return per-team stock & issuing rows grouped by normalized Q-code."""
    if not codes:
        return {}
    rows = await db.scalars(
        select(ItemTeamStock)
        .where(ItemTeamStock.item.in_(codes))
        .order_by(ItemTeamStock.item, ItemTeamStock.department_name, ItemTeamStock.department_code)
    )
    grouped: dict[str, list[ItemTeamStock]] = {}
    for r in rows:
        grouped.setdefault(r.item, []).append(r)
    return grouped


async def list_history(
    db: AsyncSession,
    code: str,
    *,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[ItemStatusHistory], int]:
    clean = code.strip().upper()
    base = select(ItemStatusHistory).where(ItemStatusHistory.item == clean)
    total = await db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = await db.scalars(
        base.order_by(desc(ItemStatusHistory.changed_at), desc(ItemStatusHistory.id))
        .limit(limit)
        .offset(offset)
    )
    return list(rows), int(total)


async def list_changes(
    db: AsyncSession,
    *,
    since: datetime | None = None,
    field: str = "",
    limit: int = 100,
    offset: int = 0,
) -> tuple[list[ItemStatusHistory], int]:
    base = select(ItemStatusHistory)
    if since is not None:
        base = base.where(ItemStatusHistory.changed_at >= since)
    if field.strip():
        base = base.where(ItemStatusHistory.field == field.strip())
    total = await db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = await db.scalars(
        base.order_by(desc(ItemStatusHistory.changed_at), desc(ItemStatusHistory.id))
        .limit(limit)
        .offset(offset)
    )
    return list(rows), int(total)


async def watch_codes(
    db: AsyncSession,
    codes: list[str],
    *,
    registered_by: str,
    source: str = "requisition",
) -> list[str]:
    normalized = items_svc.normalize(codes)
    now = datetime.now(UTC)
    for code in normalized:
        existing = await db.get(ItemWatch, code)
        if existing is None:
            db.add(
                ItemWatch(
                    item=code,
                    registered_by=registered_by[:100],
                    registered_at=now,
                    active=True,
                    source=source[:50],
                )
            )
        else:
            existing.active = True
            existing.registered_by = registered_by[:100]
            existing.registered_at = now
            existing.source = source[:50]
    await db.commit()
    return normalized


async def unwatch_codes(db: AsyncSession, codes: list[str]) -> list[str]:
    normalized = items_svc.normalize(codes)
    for code in normalized:
        existing = await db.get(ItemWatch, code)
        if existing is not None:
            existing.active = False
    await db.commit()
    return normalized


async def list_active_watched_codes(
    db: AsyncSession,
    *,
    watch_days: int = 30,
    now: datetime | None = None,
) -> list[str]:
    cutoff = (_as_utc(now) or datetime.now(UTC)) - timedelta(days=max(watch_days, 1))
    rows = await db.scalars(
        select(ItemWatch.item)
        .where(ItemWatch.active.is_(True), ItemWatch.registered_at >= cutoff)
        .order_by(ItemWatch.item)
    )
    return list(rows)
