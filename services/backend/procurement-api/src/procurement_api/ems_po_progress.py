"""The PO progress of requisitions, from the stored EMS PO lines (docs/plans/ems-po-tracking-plan.md, step 5).

A requisition is linked to a line by ``emsWoNo`` (set when LEC confirms a suggestion) or by ``emsPrvNo``.
Requisitions linked to the same line share its received quantity: the one used first takes its
quantity first. An unlinked purchase gets up to ``MAX_SUGGESTIONS`` lines of its item, requested on
or after it and linked to no other requisition; LEC confirms one.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ems_po_read import lines_out
from procurement_api.models import EmsPoLine, Requisition
from procurement_api.scopes import Reach

MAX_REQUISITIONS = 500
MAX_SUGGESTIONS = 3
PURCHASE = "PURCHASE"


@dataclass(frozen=True)
class Claim:
    """A requisition's claim on the received quantity of its line."""

    requisition_id: str
    #: Sort key: the usage start in force, else the creation time.
    first_use: str
    quantity: float


@dataclass
class Progress:
    requisition_id: str
    line: dict[str, Any] | None = None
    allocated_qty: float | None = None
    #: Requisitions sharing the line, this one included.
    shared_with: int = 0
    suggestions: list[dict[str, Any]] = field(default_factory=list)


def link_of(doc: dict[str, Any]) -> tuple[str, str]:
    """(WO number, PRV number) the requisition is linked with, "" when none."""
    return str(doc.get("emsWoNo") or "").strip(), str(doc.get("emsPrvNo") or "").strip()


def claim_of(row: Requisition) -> Claim:
    doc = row.data
    first_use = str(doc.get("replannedUsageStart") or doc.get("usageStart") or doc.get("createdAt") or "")
    wanted = doc.get("approvedQuantity")
    if wanted is None:
        wanted = doc.get("quantity")
    try:
        quantity = max(0.0, float(wanted or 0))
    except (TypeError, ValueError):
        quantity = 0.0
    return Claim(row.id, first_use, quantity)


def allocate(received: float, claims: list[Claim]) -> dict[str, float]:
    """Received quantity per requisition: the first used takes its quantity first."""
    left = max(0.0, received)
    out: dict[str, float] = {}
    for claim in sorted(claims, key=lambda c: (c.first_use, c.requisition_id)):
        take = min(left, claim.quantity)
        out[claim.requisition_id] = take
        left -= take
    return out


@dataclass
class _Lines:
    by_wo: dict[str, EmsPoLine]
    by_prv: dict[str, list[EmsPoLine]]
    by_item: dict[str, list[EmsPoLine]]

    @classmethod
    def of(cls, lines: list[EmsPoLine]) -> _Lines:
        by_prv: dict[str, list[EmsPoLine]] = defaultdict(list)
        by_item: dict[str, list[EmsPoLine]] = defaultdict(list)
        for line in sorted(lines, key=lambda ln: (ln.request_date, ln.wo_no)):
            if line.prv_no:
                by_prv[line.prv_no].append(line)
            by_item[line.item].append(line)
        return cls({ln.wo_no: ln for ln in lines}, by_prv, by_item)

    def linked(self, row: Requisition) -> EmsPoLine | None:
        wo_no, prv_no = link_of(row.data)
        if wo_no in self.by_wo:
            return self.by_wo[wo_no]
        same_prv = self.by_prv.get(prv_no, []) if prv_no else []
        same_item = [ln for ln in same_prv if ln.item == row.item_code]
        found = same_item or same_prv
        return found[0] if found else None

    def suggestions(self, row: Requisition, taken: set[str]) -> list[EmsPoLine]:
        since = row.requested_at[:10]
        found = [ln for ln in self.by_item.get(row.item_code, [])
                 if not ln.ignored and ln.wo_no not in taken and ln.request_date and ln.request_date >= since]
        return found[:MAX_SUGGESTIONS]


async def _load_lines(db: AsyncSession, rows: list[Requisition]) -> list[EmsPoLine]:
    items = {r.item_code for r in rows if r.item_code}
    wos = {w for w, _ in (link_of(r.data) for r in rows) if w}
    prvs = {p for _, p in (link_of(r.data) for r in rows) if p}
    if not (items or wos or prvs):
        return []
    return list(await db.scalars(select(EmsPoLine).where(
        or_(EmsPoLine.item.in_(items), EmsPoLine.wo_no.in_(wos), EmsPoLine.prv_no.in_(prvs)))))


async def _peers(db: AsyncSession, rows: list[Requisition], lines: list[EmsPoLine]) -> list[Requisition]:
    """Every requisition that may be linked to one of ``lines``: ``rows`` and those of the same items."""
    items = {r.item_code for r in rows} | {ln.item for ln in lines}
    items.discard("")
    found = list(await db.scalars(select(Requisition).where(Requisition.item_code.in_(items)))) if items else []
    return list({r.id: r for r in [*found, *rows]}.values())


async def progress(db: AsyncSession, requisition_ids: list[str], reach: Reach, today: date) -> list[Progress]:
    """The progress of the requisitions ``reach`` allows; others are left out."""
    found = await db.scalars(select(Requisition).where(Requisition.id.in_(requisition_ids[:MAX_REQUISITIONS])))
    rows = [r for r in found if reach.allows(r.team, r.requestor_employee_id)]
    stored = await _load_lines(db, rows)
    lines = _Lines.of(stored)
    claims: dict[str, list[Claim]] = defaultdict(list)
    for peer in await _peers(db, rows, stored):
        line = lines.linked(peer)
        if line is not None:
            claims[line.wo_no].append(claim_of(peer))
    shown = {ln["wo_no"]: ln for ln in await lines_out(db, stored, today)}
    out: list[Progress] = []
    for row in sorted(rows, key=lambda r: r.id):
        item = Progress(row.id)
        line = lines.linked(row)
        if line is not None:
            item.line = shown[line.wo_no]
            item.allocated_qty = allocate(line.receiving_qty, claims[line.wo_no]).get(row.id, 0.0)
            item.shared_with = len(claims[line.wo_no])
        elif row.purpose == PURCHASE:
            item.suggestions = [shown[ln.wo_no] for ln in lines.suggestions(row, set(claims))]
        out.append(item)
    return out
