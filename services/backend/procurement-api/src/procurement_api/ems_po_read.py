"""Reading the EMS PO tracking (docs/plans/ems-po-tracking-plan.md): lines with the Admin's
corrections over the EMS values and their price; the sync's month grid and runs.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from procurement_api.ems_po_rules import line_price, line_status
from procurement_api.ems_po_store import facts_of
from procurement_api.models import EmsIssue, EmsPoCorrection, EmsPoLine, EmsSyncBlock, EmsSyncRun

#: Fields an Admin may correct (EMS often has them wrong).
CORRECTABLE = ("budget_dept", "budget_dept_code", "em_no", "requestor_name", "requestor_dept")
MAX_LIMIT = 500


@dataclass(frozen=True)
class LineQuery:
    open_only: bool = False
    emergency: bool | None = None
    status: str = ""
    month: str = ""
    q: str = ""
    #: None: every line; True: only the lines set aside; False: none of them.
    ignored: bool | None = None
    limit: int = 100
    offset: int = 0


def _filtered(query: LineQuery) -> Select[Any]:
    stmt = select(EmsPoLine)
    if query.open_only:
        stmt = stmt.where(EmsPoLine.is_open.is_(True))
    if query.emergency is not None:
        stmt = stmt.where(EmsPoLine.is_emergency.is_(query.emergency))
    if query.status:
        stmt = stmt.where(EmsPoLine.status == query.status)
    if query.month:
        stmt = stmt.where(EmsPoLine.block_month == query.month)
    if query.ignored is not None:
        stmt = stmt.where(EmsPoLine.ignored.is_(query.ignored))
    if query.q.strip():
        like = f"%{query.q.strip()}%"
        stmt = stmt.where(or_(EmsPoLine.wo_no.ilike(like), EmsPoLine.prv_no.ilike(like), EmsPoLine.po_no.ilike(like),
                              EmsPoLine.item.ilike(like), EmsPoLine.po_request_no.ilike(like)))
    return stmt


async def _issue_prices(db: AsyncSession, po_nos: list[str]) -> dict[str, list[float]]:
    """Unit prices of the issues of each PO, latest issue first."""
    prices: dict[str, list[float]] = defaultdict(list)
    if not po_nos:
        return prices
    rows = await db.execute(
        select(EmsIssue.po_no, EmsIssue.unit_price)
        .where(EmsIssue.po_no.in_(po_nos), EmsIssue.unit_price.is_not(None))
        .order_by(EmsIssue.issue_date.desc(), EmsIssue.transaction_id.desc())
    )
    for po_no, price in rows:
        if price is not None:
            prices[po_no].append(float(price))
    return prices


async def _corrections(db: AsyncSession, wo_nos: list[str]) -> dict[str, list[EmsPoCorrection]]:
    found: dict[str, list[EmsPoCorrection]] = defaultdict(list)
    if wo_nos:
        for c in await db.scalars(select(EmsPoCorrection).where(EmsPoCorrection.wo_no.in_(wo_nos))):
            found[c.wo_no].append(c)
    return found


def line_out(line: EmsPoLine, corrections: list[EmsPoCorrection], issue_prices: list[float],
             today: date) -> dict[str, Any]:
    state = line_status(facts_of(line), today)
    price = line_price(issue_prices, line.po_price)
    out: dict[str, Any] = {
        name: getattr(line, name) for name in (
            "wo_no", "is_emergency", "block_month", "prv_no", "po_request_no", "po_no", "item", "item_desc",
            "request_qty", "po_qty", "receiving_qty", "issue_qty", "po_cancel", "prv_status", "request_date",
            "po_date", "receiving_date", "delivery_confirm_date", "vendor_name", "ignored", "ignore_note",
            "ignored_by",
        )
    }
    ems = {name: getattr(line, name) for name in CORRECTABLE}
    fixed = {c.field: c for c in corrections if c.field in CORRECTABLE}
    out.update({name: fixed[name].value if name in fixed else value for name, value in ems.items()})
    out.update(
        status=state.status, is_open=state.is_open, labels=list(state.labels),
        unit_price=price.unit_price, price_source=price.source, price_provisional=price.provisional,
        corrected=sorted(fixed),
        ems_changed=sorted(n for n, c in fixed.items() if str(ems[n] or "") != c.ems_value),
        ems_values=ems,
        synced_at=line.synced_at.isoformat(),
    )
    return out


async def list_lines(db: AsyncSession, query: LineQuery, today: date) -> tuple[int, list[dict[str, Any]]]:
    stmt = _filtered(query)
    total = await db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    limit = max(1, min(query.limit, MAX_LIMIT))
    lines: list[EmsPoLine] = list(await db.scalars(
        stmt.order_by(EmsPoLine.request_date.desc(), EmsPoLine.wo_no.desc()).limit(limit).offset(max(0, query.offset))
    ))
    return total, await lines_out(db, lines, today)


async def lines_out(db: AsyncSession, lines: list[EmsPoLine], today: date) -> list[dict[str, Any]]:
    """``lines`` as the list shows them, in the same order."""
    prices = await _issue_prices(db, sorted({ln.po_no for ln in lines if ln.po_no}))
    fixes = await _corrections(db, [ln.wo_no for ln in lines])
    return [line_out(ln, fixes.get(ln.wo_no, []), prices.get(ln.po_no, []), today) for ln in lines]


async def blocks(db: AsyncSession) -> list[EmsSyncBlock]:
    return list(await db.scalars(select(EmsSyncBlock).order_by(EmsSyncBlock.month.desc(), EmsSyncBlock.source)))


async def open_counts(db: AsyncSession) -> dict[tuple[bool, str], int]:
    """Open lines per (emergency, month)."""
    rows = await db.execute(select(EmsPoLine.is_emergency, EmsPoLine.block_month).where(EmsPoLine.is_open.is_(True)))
    counts: dict[tuple[bool, str], int] = defaultdict(int)
    for emergency, month in rows:
        counts[(bool(emergency), month)] += 1
    return counts


async def recent_runs(db: AsyncSession, limit: int = 20) -> list[EmsSyncRun]:
    return list(await db.scalars(select(EmsSyncRun).order_by(EmsSyncRun.started_at.desc()).limit(limit)))


async def get_line(db: AsyncSession, wo_no: str, today: date) -> dict[str, Any] | None:
    """One line as the list shows it, or None."""
    line = await db.get(EmsPoLine, wo_no)
    return None if line is None else (await lines_out(db, [line], today))[0]
