"""PO progress of requisitions: the linked line, the shared received quantity, suggestions (values invented)."""

from __future__ import annotations

from typing import Any

from procurement_api.ems_po_progress import Claim, allocate
from procurement_api.settings import Settings
from tests.test_ems_po_api import Engine, load_january, login, make_client

P = "/api/v1/ems-po/progress"


def test_the_first_used_takes_its_quantity_first() -> None:
    claims = [Claim("REQ-2", "2026-02-01", 3), Claim("REQ-1", "2026-01-20", 3), Claim("REQ-3", "2026-03-01", 2)]
    assert allocate(4, claims) == {"REQ-1": 3, "REQ-2": 1, "REQ-3": 0}
    assert allocate(0, claims) == {"REQ-1": 0, "REQ-2": 0, "REQ-3": 0}
    assert allocate(10, claims[:1]) == {"REQ-2": 3}


def requisition(rid: str, item: str, created: str, **extra: object) -> dict[str, object]:
    return {"id": rid, "code": item, "itemCode": item, "title": "Part", "quantity": 3, "unit": "EA",
            "status": "APPROVED", "team": "TEAM-A", "createdAt": created, **extra}


def test_requisitions_get_their_line_share_and_suggestions(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        load_january(c, login(c, "boss01"))
        alice = login(c, "alice01")
        docs = [
            requisition("REQ-A", "QTEST0001", "2026-01-02T08:00:00Z", emsPrvNo="Q-1", usageStart="2026-02-01"),
            requisition("REQ-B", "QTEST0001", "2026-01-02T09:00:00Z", emsWoNo="WO-1", usageStart="2026-01-20"),
            requisition("REQ-C", "QTEST0002", "2026-01-01T08:00:00Z"),
            requisition("REQ-D", "QTEST0002", "2026-01-10T08:00:00Z"),
            requisition("REQ-Q", "QTEST0002", "2026-01-01T08:00:00Z", purpose="QUOTE_ONLY",
                        quotePurpose="BUDGET", quoteDueDate="2026-02-01"),
        ]
        assert c.post("/api/v1/requisitions", json={"requisitions": docs}, headers=alice).status_code == 201
        # Reading the requisition is enough: Alice has no right on the PO tracking screen.
        assert c.get("/api/v1/ems-po/lines", headers=alice).status_code == 403
        res = c.post(P, json={"requisition_ids": ["REQ-A", "REQ-B", "REQ-C", "REQ-D", "REQ-Q", "NOPE"]}, headers=alice)
        assert res.status_code == 200, res.text
        items: dict[str, dict[str, Any]] = {i["requisition_id"]: i for i in res.json()["items"]}

    assert sorted(items) == ["REQ-A", "REQ-B", "REQ-C", "REQ-D", "REQ-Q"]
    a, b = items["REQ-A"], items["REQ-B"]
    assert (a["line"]["wo_no"], b["line"]["wo_no"]) == ("WO-1", "WO-1")
    # WO-1 received 4: REQ-B is used first and takes 3, REQ-A gets the last one.
    assert (b["allocated_qty"], a["allocated_qty"], a["shared_with"]) == (3, 1, 2)
    assert a["suggestions"] == []
    # REQ-C was asked before WO-2; REQ-D after it, so WO-2 cannot be its PO.
    assert (items["REQ-C"]["line"], [s["wo_no"] for s in items["REQ-C"]["suggestions"]]) == (None, ["WO-2"])
    assert items["REQ-D"]["suggestions"] == []
    # A quote-only requisition is never ordered.
    assert items["REQ-Q"]["suggestions"] == []


def test_a_linked_line_is_not_suggested_again(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        boss = login(c, "boss01")
        load_january(c, boss)
        docs = [requisition("REQ-C", "QTEST0002", "2026-01-01T08:00:00Z", emsWoNo="WO-2"),
                requisition("REQ-E", "QTEST0002", "2026-01-01T08:00:00Z")]
        assert c.post("/api/v1/requisitions", json={"requisitions": docs}, headers=boss).status_code == 201
        items = {i["requisition_id"]: i for i in c.post(
            P, json={"requisition_ids": ["REQ-C", "REQ-E"]}, headers=boss).json()["items"]}
    assert items["REQ-C"]["line"]["wo_no"] == "WO-2" and items["REQ-C"]["allocated_qty"] == 0
    assert items["REQ-E"]["suggestions"] == []
