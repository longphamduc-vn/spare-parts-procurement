"""Rules of the EMS PO tracking (docs/plans/ems-po-tracking-plan.md): EMS values, line status, price.

Pure functions: no database, no EMS. The status comes from the quantities, not from the cancel
flag alone: EMS marks some POs cancelled that were received in full.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

#: Statuses of a line. Open ones are re-read by the sync.
WAITING_PO, ORDERED, PARTLY_RECEIVED = "WAITING_PO", "ORDERED", "PARTLY_RECEIVED"
RECEIVED, PO_CANCEL, REJECTED = "RECEIVED", "PO_CANCEL", "REJECTED"
OPEN_STATUSES = frozenset({WAITING_PO, ORDERED, PARTLY_RECEIVED})

#: Labels beside the status.
CANCELLED_BUT_RECEIVED, LATE, ISSUED = "CANCELLED_BUT_RECEIVED", "LATE", "ISSUED"

#: Price sources.
PRICE_ISSUE, PRICE_PO = "ISSUE", "PO"


def text(row: dict[str, Any], key: str, size: int | None = None) -> str:
    value = row.get(key)
    out = "" if value is None else str(value).strip()
    return out[:size] if size else out


def number(row: dict[str, Any], key: str) -> float | None:
    """An EMS number ("1,234.5", "", None); None when it is not one."""
    raw = text(row, key).replace(",", "")
    if not raw:
        return None
    try:
        return float(raw)
    except ValueError:
        return None


def ems_date(raw: Any) -> str:
    """``yyyyMMdd[HHmmssSSS]`` as ``YYYY-MM-DD``; "" when it is not a date."""
    digits = "" if raw is None else str(raw).strip()[:8]
    if len(digits) != 8 or not digits.isdigit():
        return ""
    try:
        return date(int(digits[:4]), int(digits[4:6]), int(digits[6:])).isoformat()
    except ValueError:
        return ""


def flag(row: dict[str, Any], key: str) -> bool:
    return text(row, key).upper() == "Y"


@dataclass(frozen=True)
class LineFacts:
    """What the status of a line depends on."""

    request_qty: float
    po_qty: float
    receiving_qty: float
    po_cancel: bool
    po_no: str
    prv_status: str
    delivery_confirm_date: str = ""
    issue_qty: float | None = None


@dataclass(frozen=True)
class LineStatus:
    status: str
    is_open: bool
    labels: tuple[str, ...]


def ordered_qty(facts: LineFacts) -> float:
    """The PO quantity, else the requested one (no PO yet)."""
    return facts.po_qty if facts.po_qty > 0 else facts.request_qty


def _base_status(facts: LineFacts) -> str:
    prv = facts.prv_status.lower()
    ordered = ordered_qty(facts)
    if ordered > 0 and facts.receiving_qty >= ordered:
        return RECEIVED
    if facts.po_cancel or "cancel" in prv:
        return PO_CANCEL
    if "reject" in prv:
        return REJECTED
    if not facts.po_no:
        return WAITING_PO
    return PARTLY_RECEIVED if facts.receiving_qty > 0 else ORDERED


def line_status(facts: LineFacts, today: date) -> LineStatus:
    """Status from the quantities; a received line stays received even when EMS says cancelled."""
    status = _base_status(facts)
    labels: list[str] = []
    if status == RECEIVED and facts.po_cancel:
        labels.append(CANCELLED_BUT_RECEIVED)
    is_open = status in OPEN_STATUSES
    if is_open and facts.delivery_confirm_date and facts.delivery_confirm_date < today.isoformat():
        labels.append(LATE)
    if facts.issue_qty is not None and facts.receiving_qty > 0 and facts.issue_qty >= facts.receiving_qty:
        labels.append(ISSUED)
    return LineStatus(status=status, is_open=is_open, labels=tuple(labels))


@dataclass(frozen=True)
class LinePrice:
    unit_price: float | None
    source: str
    provisional: bool


def line_price(issue_prices: list[float], po_price: float | None) -> LinePrice:
    """The issue price of the PO when it was issued (``issue_prices`` latest first), else the PO's
    current price, provisional: EMS moves PO prices to the current item price."""
    if issue_prices:
        return LinePrice(unit_price=issue_prices[0], source=PRICE_ISSUE, provisional=False)
    return LinePrice(unit_price=po_price, source=PRICE_PO, provisional=po_price is not None)
