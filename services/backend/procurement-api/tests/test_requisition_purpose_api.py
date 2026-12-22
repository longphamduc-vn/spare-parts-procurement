"""Quote-only requisitions (docs/plans/quote-only-requisition-plan.md): never ordered, closed as
quoted by LEC after approval, purpose fixed once submitted, listed by purpose."""

import httpx
from fastapi.testclient import TestClient

from tests.test_requisitions_api import R, client, draft, login, register

__all__ = ["client"]


# What every quote-only requisition leaving draft carries.
Q = {"purpose": "QUOTE_ONLY", "quotePurpose": "BUDGET", "quoteDueDate": "2099-01-31"}


def put(c: TestClient, headers: dict[str, str], rid: str, version: int, **doc: object) -> httpx.Response:
    return c.put(f"{R}/{rid}", json={"version": version, "requisition": draft(rid, **doc)}, headers=headers)


def test_purpose_defaults_to_purchase_and_is_checked(client: TestClient) -> None:
    alice = login(client, "alice01")
    register(client, alice, draft("REQ-1"), draft("REQ-2", **Q))
    lst = client.get(R, params={"purpose": "QUOTE_ONLY"}, headers=alice).json()
    assert [i["requisition"]["id"] for i in lst["items"]] == ["REQ-2"]
    assert client.get(R, params={"purpose": "PURCHASE"}, headers=alice).json()["total"] == 1
    assert client.get(R, params={"purpose": "OTHER"}, headers=alice).status_code == 422
    res = client.post(R, json={"requisitions": [draft("REQ-3", purpose="MAYBE")]}, headers=alice)
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_INVALID"
    # Nobody registers a requisition as already quoted.
    res = client.post(R, json={"requisitions": [draft("REQ-4", **Q, status="QUOTED")]},
                      headers=login(client, "boss01"))
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_INVALID_STATUS"


def test_a_quote_only_requisition_is_never_ordered(client: TestClient) -> None:
    alice, lec = login(client, "alice01"), login(client, "lec01")
    register(client, alice, draft("REQ-1", **Q))
    assert put(client, lec, "REQ-1", 1, **Q, status="APPROVED").status_code == 200
    res = put(client, lec, "REQ-1", 2, **Q, status="ORDERED")
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_QUOTE_ONLY_NO_PO"
    # Changing it to a purchase after submit is refused too: the purpose is fixed.
    res = put(client, lec, "REQ-1", 2, status="ORDERED")
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_PURPOSE_LOCKED"


def test_lec_closes_a_quote_only_requisition_as_quoted(client: TestClient) -> None:
    alice, lec = login(client, "alice01"), login(client, "lec01")
    register(client, alice, draft("REQ-1", **Q), draft("REQ-2"), draft("REQ-3", **Q, status="DRAFT"))
    # Draft or purchase: refused.
    res = put(client, lec, "REQ-3", 1, **Q, status="QUOTED")
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_INVALID_STATUS"
    assert put(client, lec, "REQ-2", 1, status="APPROVED").status_code == 200
    assert put(client, lec, "REQ-2", 2, status="QUOTED").json()["code"] == "REQUISITION_INVALID_STATUS"

    # Option B: requestor may not close it; LEC may close directly from SUBMITTED (skipping leader/cost).
    res = put(client, alice, "REQ-1", 1, **Q, status="QUOTED")
    assert res.status_code == 403 and res.json()["code"] == "REQUISITION_FORBIDDEN"
    res = put(client, lec, "REQ-1", 1, **Q, status="QUOTED", quotedUnitPrice=12.5)
    assert res.status_code == 200, res.text
    # Stays editable as quoted (notes, links).
    res = put(client, alice, "REQ-1", 2, **Q, status="QUOTED", purchaseRequisitionId="REQ-9")
    assert res.status_code == 200, res.text


def test_the_purpose_may_change_while_a_draft(client: TestClient) -> None:
    alice = login(client, "alice01")
    register(client, alice, draft("REQ-1", status="DRAFT"))
    res = put(client, alice, "REQ-1", 1, status="DRAFT", **Q)
    assert res.status_code == 200 and res.json()["requisition"]["purpose"] == "QUOTE_ONLY"


def test_a_quote_only_requisition_says_why_and_by_when(client: TestClient) -> None:
    alice = login(client, "alice01")
    res = client.post(R, json={"requisitions": [draft("REQ-1", purpose="QUOTE_ONLY")]}, headers=alice)
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_QUOTE_FIELDS"
    res = client.post(R, json={"requisitions": [draft("REQ-1", **{**Q, "quoteDueDate": "31/01/2099"})]}, headers=alice)
    assert res.json()["code"] == "REQUISITION_QUOTE_FIELDS"
    # A draft may stay incomplete; it is checked when it is submitted.
    register(client, alice, draft("REQ-2", purpose="QUOTE_ONLY", status="DRAFT"))
    assert put(client, alice, "REQ-2", 1, purpose="QUOTE_ONLY", status="SUBMITTED").json()["code"] == "REQUISITION_QUOTE_FIELDS"
    assert put(client, alice, "REQ-2", 1, **Q, status="SUBMITTED").status_code == 200
