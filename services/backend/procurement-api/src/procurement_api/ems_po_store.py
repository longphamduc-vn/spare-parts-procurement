"""Storing one month block of the EMS PO tracking (docs/plans/ems-po-tracking-plan.md).

A block replaces what it brings: each line (by WO number) or issue (by transaction id) is added
or updated, nothing is deleted (EMS never deletes a PRV). Changes of the tracked fields of a known
line go to the change log. Admin corrections live in their own table and are never touched here.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import utcnow
from procurement_api.ems_po_rules import LineFacts, ems_date, flag, line_status, number, text
from procurement_api.models import EmsIssue, EmsPoChange, EmsPoLine, EmsSyncBlock

#: Sources of the sync, by the month workflow that reads them.
SOURCE_PO, SOURCE_EMERGENCY, SOURCE_ISSUE = "po", "emergency", "issue"
SOURCES = (SOURCE_PO, SOURCE_EMERGENCY, SOURCE_ISSUE)

#: Fields of a line whose change a sync records.
TRACKED = ("status", "prv_status", "po_no", "po_qty", "receiving_qty", "issue_qty",
           "delivery_confirm_date", "po_cancel", "budget_dept_code")

IN_CHUNK = 500

#: A new line before a source fills it (the ORM defaults only apply at flush, the rules read before).
NEW_LINE: dict[str, Any] = {
    "is_emergency": False, "prv_no": "", "po_request_no": "", "po_no": "", "item": "", "item_desc": "",
    "request_qty": 0.0, "po_qty": 0.0, "receiving_qty": 0.0, "issue_qty": None, "po_price": None,
    "po_cancel": False, "prv_status": "", "request_date": "", "po_date": "", "receiving_date": "",
    "delivery_confirm_date": "", "requestor_name": "", "requestor_dept": "", "budget_dept": "",
    "budget_dept_code": "", "em_no": "", "vendor_name": "", "ignored": False, "ignore_note": "", "ignored_by": "",
}


@dataclass(frozen=True)
class BlockOutcome:
    """How a block load went: rows stored, or the error; and how long it took."""

    rows: int = 0
    error: str = ""
    seconds: float = 0.0


@dataclass
class BlockResult:
    rows: int = 0
    new: int = 0
    changed: int = 0
    closed: int = 0


def _common(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "prv_no": text(row, "prv_no", 40),
        "po_request_no": text(row, "po_request_no", 40),
        "po_no": text(row, "po_no", 40),
        "item": text(row, "item", 40),
        "item_desc": text(row, "item_desc"),
        "request_qty": number(row, "request_qty") or 0.0,
        "receiving_qty": number(row, "receiving_qty") or 0.0,
        "po_cancel": flag(row, "po_cancel_flag"),
        "request_date": ems_date(row.get("request_date")),
        "requestor_name": text(row, "requestor_name", 120),
        "requestor_dept": text(row, "requestor_dept", 200),
        "budget_dept": text(row, "budget_dept", 200),
        "vendor_name": text(row, "vendor_name", 200),
    }


def line_values(row: dict[str, Any], source: str) -> dict[str, Any]:
    """Columns of ``ems_po_line`` a row of the source sets (others keep their value)."""
    values = _common(row)
    if source == SOURCE_EMERGENCY:
        values.update(is_emergency=True, issue_qty=number(row, "issue_qty"))
        return values
    values.update(
        po_qty=number(row, "po_qty") or 0.0,
        po_price=number(row, "po_price"),
        prv_status=text(row, "prv_status", 80),
        po_date=ems_date(row.get("po_date")),
        receiving_date=ems_date(row.get("receiving_date")),
        delivery_confirm_date=ems_date(row.get("delivery_confirm_date")),
        budget_dept_code=text(row, "budget_dept_code", 40),
        em_no=text(row, "em_no", 40),
    )
    return values


def facts_of(line: EmsPoLine) -> LineFacts:
    return LineFacts(
        request_qty=line.request_qty, po_qty=line.po_qty, receiving_qty=line.receiving_qty,
        po_cancel=line.po_cancel, po_no=line.po_no, prv_status=line.prv_status,
        delivery_confirm_date=line.delivery_confirm_date, issue_qty=line.issue_qty,
    )


def _snapshot(line: EmsPoLine) -> dict[str, str]:
    return {f: "" if getattr(line, f) is None else str(getattr(line, f)) for f in TRACKED}


async def _existing(db: AsyncSession, model: Any, key: Any, ids: list[str]) -> dict[str, Any]:
    found: dict[str, Any] = {}
    for start in range(0, len(ids), IN_CHUNK):
        chunk = ids[start : start + IN_CHUNK]
        for obj in await db.scalars(select(model).where(key.in_(chunk))):
            found[getattr(obj, key.key)] = obj
    return found


def _rows_by_key(rows: Iterable[Any], key: str) -> dict[str, dict[str, Any]]:
    """Rows with a key, the last one winning when EMS repeats a key."""
    return {text(r, key, 40): r for r in rows if isinstance(r, dict) and text(r, key)}


async def store_line_block(
    db: AsyncSession, source: str, month: str, rows: list[Any], today: date
) -> BlockResult:
    """Add or update the lines of a ``po`` or ``emergency`` block; the caller commits."""
    by_wo = _rows_by_key(rows, "wo_no")
    known = await _existing(db, EmsPoLine, EmsPoLine.wo_no, list(by_wo))
    result = BlockResult(rows=len(by_wo))
    now = utcnow()
    for wo_no, row in by_wo.items():
        line = known.get(wo_no)
        before = _snapshot(line) if line is not None else None
        if line is None:
            line = EmsPoLine(wo_no=wo_no, block_month=month, raw={}, **NEW_LINE)
            db.add(line)
            result.new += 1
        was_open = line.is_open if before is not None else False
        for name, value in line_values(row, source).items():
            setattr(line, name, value)
        line.raw = {**(line.raw or {}), **row}
        line.synced_at = now
        state = line_status(facts_of(line), today)
        line.status, line.is_open = state.status, state.is_open
        if before is not None:
            after = _snapshot(line)
            diff = [f for f in TRACKED if before[f] != after[f]]
            db.add_all(EmsPoChange(wo_no=wo_no, field=f, old=before[f][:200], new=after[f][:200], changed_at=now)
                       for f in diff)
            result.changed += 1 if diff else 0
            result.closed += 1 if was_open and not line.is_open else 0
    return result


def issue_values(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "item": text(row, "item", 40),
        "issue_qty": number(row, "issue_qty") or 0.0,
        "unit_price": number(row, "unit_price"),
        "issue_date": ems_date(row.get("issue_date")),
        "po_no": text(row, "po_no", 40),
        "wo_no": text(row, "wo_no", 40),
        "em_no": text(row, "em_no", 40),
        "budget_dept_code": text(row, "wo_budget_dept_code", 40),
    }


async def store_issue_block(db: AsyncSession, month: str, rows: list[Any]) -> BlockResult:
    """Add or update the issue transactions of a block; the caller commits."""
    by_id = _rows_by_key(rows, "transaction_id")
    known = await _existing(db, EmsIssue, EmsIssue.transaction_id, list(by_id))
    now = utcnow()
    result = BlockResult(rows=len(by_id))
    for tid, row in by_id.items():
        issue = known.get(tid)
        if issue is None:
            issue = EmsIssue(transaction_id=tid, block_month=month)
            db.add(issue)
            result.new += 1
        for name, value in issue_values(row).items():
            setattr(issue, name, value)
        issue.raw = row
        issue.synced_at = now
    return result


async def record_block(db: AsyncSession, source: str, month: str, outcome: BlockOutcome) -> None:
    """The block's last load (an error keeps the rows count of the last good load)."""
    block = await db.get(EmsSyncBlock, (source, month))
    if block is None:
        block = EmsSyncBlock(source=source, month=month, rows=0)
        db.add(block)
    block.ok = not outcome.error
    block.error = outcome.error[:500]
    block.seconds = outcome.seconds
    block.loaded_at = utcnow()
    if not outcome.error:
        block.rows = outcome.rows
