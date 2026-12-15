"""Sample PO lines of one request month (docs/plans/ems-po-tracking-plan.md).

The months of the last year (from today) each hold a fixed set of WO lines, one per case of the
PO tracking: waiting for PO, ordered, late, partly received, received (issued or not), cancelled,
partly cancelled, cancelled but received, rejected PRV, blank or other budget team, long text, and
emergency POs with and without a PRV. Older months hold none, so a first load back to 2016 is quick.

Deterministic: one month always gives the same lines (seeded by the month), dates are clamped to
today so nothing lies in the future. Items come from the simulator's database, people from its
employee directory; teams, vendors and numbers are fictional.
"""

from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from ems_sim.engine.handlers.item_view import ItemFacts, _buyers
from ems_sim.models.entities import Item

#: Months back from the current one that hold sample lines.
WINDOW_MONTHS = 12

#: Fictional budget teams (code, name), in the shape of the captured ones.
TEAMS = (
    ("62401", "SITE-A Team 01"),
    ("62402", "SITE-A Team 02"),
    ("62403", "SITE-A Team 03"),
    ("62404", "SITE-A Team 04"),
    ("62405", "SITE-A Team 05"),
)

#: The cases of one month, normal POs first. ``recv`` and ``issued`` are shares of the PO quantity.
NORMAL, EMERGENCY = "NORMAL", "EMERGENCY"


@dataclass(frozen=True)
class Case:
    name: str
    prv_status: str = "PO(Remained)"
    prv_code: str = "QP011"
    has_po: bool = True
    recv: float = 0.0
    issued: float = 0.0
    cancel: bool = False
    late: bool = False
    budget: str = "same"  # same | blank | other
    long_text: bool = False
    source: str = NORMAL
    has_prv: bool = True


RECEIVED_STATUS = ("Receiving Completed", "QP012")

CASES = (
    Case("waiting_po", prv_status="Confirm PO Review", prv_code="QP007", has_po=False),
    Case("waiting_po_2", prv_status="Confirm PO Review", prv_code="QP007", has_po=False),
    Case("ordered"),
    Case("ordered_late", late=True),
    Case("partly_received", recv=0.5),
    Case("received", recv=1.0, prv_status=RECEIVED_STATUS[0], prv_code=RECEIVED_STATUS[1]),
    Case("received_issued", recv=1.0, issued=1.0, prv_status=RECEIVED_STATUS[0], prv_code=RECEIVED_STATUS[1]),
    Case("received_partly_issued", recv=1.0, issued=0.5, prv_status=RECEIVED_STATUS[0], prv_code=RECEIVED_STATUS[1]),
    # The status code of a cancelled or rejected PRV is not in the captures: QP013 / QP004 are made up.
    Case("po_cancel", cancel=True, prv_status="PO Cancel", prv_code="QP013"),
    Case("partly_cancelled", recv=0.5, cancel=True, prv_status="PO Cancel", prv_code="QP013"),
    Case("cancelled_but_received", recv=1.0, cancel=True, prv_status="PO Cancel", prv_code="QP013"),
    Case("rejected", prv_status="Rejected", prv_code="QP004", has_po=False),
    Case("budget_blank", budget="blank"),
    Case("budget_other", budget="other", recv=1.0, prv_status=RECEIVED_STATUS[0], prv_code=RECEIVED_STATUS[1]),
    Case("long_text", long_text=True, recv=1.0, issued=1.0, prv_status=RECEIVED_STATUS[0], prv_code=RECEIVED_STATUS[1]),
    Case("emergency", source=EMERGENCY, has_prv=False),
    Case("emergency_issued", source=EMERGENCY, has_prv=False, recv=1.0, issued=1.0),
    Case("emergency_with_prv", source=EMERGENCY, recv=0.5),
)

LONG_NOTE = (
    "Sample note: the line stopped twice this week; replace the worn part during the planned stop "
    "and keep one spare on the shelf. "
) * 4

#: The actual (issue) price is a little under the PO price EMS shows later.
ISSUE_PRICE_SHARE = 0.92


@dataclass(frozen=True)
class SampleLine:
    """One WO line as EMS would hold it: the request, its PO, the receipt and the issue."""

    case: Case
    seq: int
    month: str  # YYYYMM
    item: ItemFacts
    qty: float
    request_at: datetime
    po_at: datetime | None
    delivery_on: date | None
    received_qty: float
    received_on: date | None
    issued_qty: float
    issued_on: date | None
    requestor: tuple[str, str]
    team: tuple[str, str]
    budget: tuple[str, str]

    @property
    def emergency(self) -> bool:
        return self.case.source == EMERGENCY

    @property
    def wo_no(self) -> str:
        return f"WO-S{self.month}{self.seq:03d}"

    @property
    def wip_entity_id(self) -> str:
        return f"9{self.month}{self.seq:03d}"

    @property
    def prv_no(self) -> str:
        return f"Q{self.month[2:]}-S{self.seq:05d}" if self.case.has_prv else ""

    @property
    def po_request_no(self) -> str:
        return f"WOP-S{self.month}{self.seq:03d}" if self.case.has_po else ""

    @property
    def po_no(self) -> str:
        return f"PS{self.month}{self.seq:03d}" if self.po_at else ""

    @property
    def issue_price(self) -> float:
        return round(self.item.price * ISSUE_PRICE_SHARE, 2)

    @property
    def description(self) -> str:
        """The item text; the long-text case adds a long note, to test truncation on screen."""
        return f"{self.item.description} {LONG_NOTE}".strip() if self.case.long_text else self.item.description

    @property
    def comment(self) -> str:
        return LONG_NOTE.strip() if self.case.long_text else "Sample note: replace a worn part on the line."

    @property
    def em_no(self) -> str:
        return f"S9SAMPLEEM{self.seq:04d}"


def month_key(day: date) -> str:
    return f"{day.year:04d}{day.month:02d}"


def months_in(start: date, end: date) -> list[date]:
    """The first day of every month from ``start`` to ``end``."""
    out, cur = [], start.replace(day=1)
    while cur <= end:
        out.append(cur)
        cur = (cur.replace(day=28) + timedelta(days=4)).replace(day=1)
    return out


def in_window(first: date, today: date) -> bool:
    """A month of the last WINDOW_MONTHS (the current one included)."""
    months_back = (today.year - first.year) * 12 + today.month - first.month
    return 0 <= months_back < WINDOW_MONTHS


def _clamp(day: date, today: date) -> date:
    return min(day, today)


@dataclass
class _Month:
    first: date
    today: date
    items: list[Item]
    rng: random.Random


def _case_line(m: _Month, case: Case, seq: int) -> SampleLine:
    rng, first, today = m.rng, m.first, m.today
    item = ItemFacts(m.items[rng.randrange(len(m.items))], None)
    last_day = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    request_on = _clamp(first + timedelta(days=rng.randrange((last_day - first).days + 1)), today)
    request_at = datetime.combine(request_on, time(8 + rng.randrange(9), rng.randrange(60)))
    qty = float(rng.choice((1, 2, 4, 5, 10, 20)))
    if 0 < case.recv < 1 or 0 < case.issued < 1:
        qty = max(qty, 2.0)  # a part of one piece rounds to nothing
    po_on = _clamp(request_on + timedelta(days=2 + rng.randrange(6)), today) if case.has_po else None
    delivery = None
    if po_on:
        delivery = today - timedelta(days=3 + rng.randrange(10)) if case.late else po_on + timedelta(days=20 + rng.randrange(40))
    received = float(min(qty - 1, max(1, round(qty * case.recv))) if case.recv < 1 else qty) if case.recv else 0.0
    received_on = _clamp(po_on + timedelta(days=10 + rng.randrange(15)), today) if received and po_on else None
    issued = float(min(received - 1, max(1, round(received * case.issued))) if case.issued < 1 else received) if case.issued else 0.0
    issued_on = _clamp(received_on + timedelta(days=1 + rng.randrange(5)), today) if issued and received_on else None
    people = _buyers()
    team = TEAMS[rng.randrange(len(TEAMS))]
    budget = {"same": team, "blank": ("", ""), "other": TEAMS[(TEAMS.index(team) + 1) % len(TEAMS)]}[case.budget]
    return SampleLine(
        case=case, seq=seq, month=month_key(first), item=item, qty=qty, request_at=request_at,
        po_at=datetime.combine(po_on, time(14, 0)) if po_on else None, delivery_on=delivery,
        received_qty=received, received_on=received_on, issued_qty=issued, issued_on=issued_on,
        requestor=people[rng.randrange(len(people))], team=team, budget=budget,
    )


def month_lines(first: date, items: list[Item], today: date) -> list[SampleLine]:
    """The sample lines requested in the month starting ``first``; none outside the window."""
    if not items or not in_window(first, today) or first > today:
        return []
    m = _Month(first, today, sorted(items, key=lambda i: i.id), random.Random(f"po-sample:{month_key(first)}"))
    return [_case_line(m, case, seq) for seq, case in enumerate(CASES, start=1)]

