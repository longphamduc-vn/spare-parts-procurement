"""Status and price rules of the EMS PO tracking (values invented)."""

from __future__ import annotations

from dataclasses import replace
from datetime import date

import pytest

from procurement_api import ems_po_rules as r

TODAY = date(2026, 3, 10)
BASE = r.LineFacts(request_qty=10, po_qty=10, receiving_qty=0, po_cancel=False, po_no="PA-1", prv_status="")


def status(**changes: object) -> r.LineStatus:
    return r.line_status(replace(BASE, **changes), TODAY)  # type: ignore[arg-type]


def test_ems_values() -> None:
    assert r.ems_date("20260105101010000") == "2026-01-05"
    assert r.ems_date("20260230") == "" and r.ems_date("") == "" and r.ems_date(None) == ""
    assert r.number({"q": "1,234.5"}, "q") == 1234.5
    assert r.number({"q": ""}, "q") is None and r.number({"q": "n/a"}, "q") is None
    assert r.flag({"f": "y"}, "f") and not r.flag({"f": "N"}, "f")


def test_open_statuses_follow_the_po_and_the_receipts() -> None:
    assert status(po_no="", po_qty=0) == r.LineStatus(r.WAITING_PO, True, ())
    assert status().status == r.ORDERED
    assert status(receiving_qty=4).status == r.PARTLY_RECEIVED
    assert status(delivery_confirm_date="2026-03-09").labels == (r.LATE,)
    assert status(delivery_confirm_date="2026-03-10").labels == ()


def test_received_in_full_wins_over_the_cancel_flag() -> None:
    received = status(receiving_qty=10, po_cancel=True)
    assert received == r.LineStatus(r.RECEIVED, False, (r.CANCELLED_BUT_RECEIVED,))
    assert status(receiving_qty=12).status == r.RECEIVED


@pytest.mark.parametrize("changes", [
    {"po_cancel": True},
    {"po_cancel": True, "receiving_qty": 6},  # partial cancel is a PO Cancel
    {"prv_status": "Quotation Cancelled", "po_no": ""},
])
def test_cancelled_lines_are_closed(changes: dict[str, object]) -> None:
    assert status(**changes) == r.LineStatus(r.PO_CANCEL, False, ())


def test_rejected_prv_is_closed_for_the_sync() -> None:
    assert status(prv_status="Rejected", po_no="", po_qty=0) == r.LineStatus(r.REJECTED, False, ())


def test_issued_label_and_no_late_label_once_closed() -> None:
    assert status(receiving_qty=10, issue_qty=10, delivery_confirm_date="2026-01-01").labels == (r.ISSUED,)
    assert status(receiving_qty=10, issue_qty=3).labels == ()


def test_price_from_issues_else_provisional_po_price() -> None:
    assert r.line_price([11.0, 10.5], 12.0) == r.LinePrice(11.0, r.PRICE_ISSUE, False)
    assert r.line_price([], 12.0) == r.LinePrice(12.0, r.PRICE_PO, True)
    assert r.line_price([], None) == r.LinePrice(None, r.PRICE_PO, False)
