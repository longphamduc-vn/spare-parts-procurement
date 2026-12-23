"""EMS PO tracking API: rights, a run through a mocked ops-workflow, lines with price (values invented)."""

from __future__ import annotations

import json
import time
from dataclasses import replace
from typing import Any

import httpx
import requests
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.directory import OpsflowDirectory
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
}

ROWS: dict[str, list[dict[str, str]]] = {
    "ems-po-month": [
        {"wo_no": "WO-1", "prv_no": "Q-1", "po_no": "PA-1", "item": "QTEST0001", "request_qty": "4", "po_qty": "4",
         "receiving_qty": "4", "po_price": "12", "budget_dept": "Team A", "budget_dept_code": "60001",
         "request_date": "20260105000000000"},
        {"wo_no": "WO-2", "prv_no": "Q-2", "po_no": "PA-2", "item": "QTEST0002", "request_qty": "1", "po_qty": "1",
         "receiving_qty": "0", "po_price": "30", "request_date": "20260106000000000"},
    ],
    "ems-emergency-po-month": [
        {"wo_no": "WO-3", "prv_no": "", "po_no": "PA-3", "item": "QTEST0003", "request_qty": "2",
         "receiving_qty": "0", "request_date": "20260107000000000"},
    ],
    "ems-issue-month": [
        {"transaction_id": "T1", "item": "QTEST0001", "issue_qty": "4", "unit_price": "10.5", "po_no": "PA-1",
         "issue_date": "20260110000000000"},
    ],
}
DATASETS = {"ems-po-month": "ems_po_lines", "ems-emergency-po-month": "ems_emergency_po_lines",
            "ems-issue-month": "ems_issue_history"}


class Engine:
    """ops-workflow answering the three month workflows at once."""

    def __init__(self) -> None:
        self.runs: dict[str, tuple[str, list[dict[str, str]]]] = {}
        self.inputs: list[tuple[str, dict[str, Any]]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.startswith("/api/v1/workflows/") and path.endswith("/runs"):
            workflow = path.split("/")[4]
            self.inputs.append((workflow, json.loads(request.content)["inputs"]))
            run_id = f"r{len(self.runs) + 1}"
            self.runs[run_id] = (DATASETS[workflow], ROWS[workflow])
            return httpx.Response(200, json={"run_id": run_id, "status": "success"})
        if path.endswith("/result"):
            dataset, rows = self.runs[path.split("/")[4]]
            return httpx.Response(200, json={dataset: rows})
        return httpx.Response(404, json={})


def make_client(settings: Settings, engine: Engine, default_role: str = "REQUESTOR") -> TestClient:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401)
        return USERS[sso_id.lower()]

    cfg = replace(settings, super_admins=("boss01",), default_role=default_role)
    directory = OpsflowDirectory("http://engine.test", "k", transport=httpx.MockTransport(engine))
    app = create_app(cfg, Authenticator(cfg.auth, sso=SimSso(), ems=fake_ems), directory=directory)
    return TestClient(app)


def login(c: TestClient, user: str) -> dict[str, str]:
    res = sso_login(c, user)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def wait_run(c: TestClient, headers: dict[str, str]) -> dict[str, Any]:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        body: dict[str, Any] = c.get("/api/v1/ems-po/sync", headers=headers).json()
        if not body["status"]["running"]:
            return body
        time.sleep(0.02)
    raise AssertionError("the run did not finish")


def no_pause(c: TestClient, boss: dict[str, str]) -> None:
    res = c.put("/api/v1/ems-po/sync/settings", headers=boss,
                json={"version": None, "settings": {"interval_seconds": 0}})
    assert res.status_code == 200, res.text


def test_a_run_stores_lines_with_their_price(settings: Settings, migrated: str) -> None:
    engine = Engine()
    with make_client(settings, engine) as c:
        boss = login(c, "boss01")
        no_pause(c, boss)
        blocks = [{"source": s, "month": "2026-01"} for s in ("po", "emergency", "issue")]
        res = c.post("/api/v1/ems-po/sync/start", headers=boss, json={"trigger": "months", "blocks": blocks})
        assert res.status_code == 200, res.text
        overview = wait_run(c, boss)
        assert overview["runs"][0]["blocks_done"] == 3 and overview["runs"][0]["lines_new"] == 3
        assert {(b["source"], b["open_lines"]) for b in overview["blocks"]} == {
            ("po", 1), ("emergency", 1), ("issue", 0)}
        # The month is read in ranges of query_days (default 10).
        assert ("ems-po-month", {"date_from": "20260101", "date_to": "20260110"}) in engine.inputs

        page = c.get("/api/v1/ems-po/lines", headers=boss).json()
        lines = {line["wo_no"]: line for line in page["lines"]}
        assert page["total"] == 3
        assert (lines["WO-1"]["status"], lines["WO-1"]["unit_price"], lines["WO-1"]["price_source"]) == (
            "RECEIVED", 10.5, "ISSUE")
        assert (lines["WO-2"]["unit_price"], lines["WO-2"]["price_provisional"]) == (30.0, True)
        assert lines["WO-3"]["is_emergency"] and lines["WO-3"]["prv_no"] == ""
        open_only = c.get("/api/v1/ems-po/lines", headers=boss, params={"open_only": True}).json()
        assert {line["wo_no"] for line in open_only["lines"]} == {"WO-2", "WO-3"}
        found = c.get("/api/v1/ems-po/lines", headers=boss, params={"q": "PA-3"}).json()
        assert [line["wo_no"] for line in found["lines"]] == ["WO-3"]


def test_rights(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        alice = login(c, "alice01")
        assert c.get("/api/v1/ems-po/lines", headers=alice).status_code == 403
        assert c.get("/api/v1/ems-po/sync", headers=alice).status_code == 403
    with make_client(settings, Engine(), default_role="LEC") as c:
        lec = login(c, "alice01")
        assert c.get("/api/v1/ems-po/lines", headers=lec).status_code == 200
        assert c.get("/api/v1/ems-po/sync", headers=lec).status_code == 403
        assert c.post("/api/v1/ems-po/sync/start", headers=lec, json={}).status_code == 403


def test_settings_and_start_are_checked(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        boss = login(c, "boss01")
        saved = c.put("/api/v1/ems-po/sync/settings", headers=boss,
                      json={"version": None, "settings": {"enabled": True, "times": ["07:30"]}})
        assert saved.status_code == 200 and saved.json()["version"] == 1
        assert saved.json()["settings"]["times"] == ["07:30"]
        stale = c.put("/api/v1/ems-po/sync/settings", headers=boss, json={"version": None, "settings": {}})
        assert stale.status_code == 409 and stale.json()["code"] == "CONFIG_CHANGED"
        bad = c.put("/api/v1/ems-po/sync/settings", headers=boss,
                    json={"version": 1, "settings": {"times": ["7h30"]}})
        assert bad.status_code == 422 and bad.json()["code"] == "CONFIG_INVALID"
        none = c.post("/api/v1/ems-po/sync/start", headers=boss, json={"trigger": "months"})
        assert none.status_code == 422 and none.json()["code"] == "NO_BLOCK_CHOSEN"
        wrong = c.post("/api/v1/ems-po/sync/start", headers=boss,
                       json={"trigger": "months", "blocks": [{"source": "x", "month": "2026-01"}]})
        assert wrong.status_code == 422


def load_january(c: TestClient, boss: dict[str, str]) -> None:
    no_pause(c, boss)
    blocks = [{"source": s, "month": "2026-01"} for s in ("po", "emergency", "issue")]
    assert c.post("/api/v1/ems-po/sync/start", headers=boss, json={"trigger": "months", "blocks": blocks}).status_code == 200
    wait_run(c, boss)


def test_admin_corrects_a_line_and_takes_it_back(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        boss = login(c, "boss01")
        load_january(c, boss)
        res = c.put("/api/v1/ems-po/lines/WO-1/corrections", headers=boss,
                    json={"values": {"budget_dept": "Team B", "em_no": " EM-01 "}})
        assert res.status_code == 200, res.text
        line = res.json()
        assert (line["budget_dept"], line["em_no"], line["corrected"]) == ("Team B", "EM-01", ["budget_dept", "em_no"])
        assert line["ems_values"]["budget_dept"] == "Team A" and line["ems_changed"] == []
        # An empty value gives the EMS value back.
        back = c.put("/api/v1/ems-po/lines/WO-1/corrections", headers=boss, json={"values": {"budget_dept": ""}}).json()
        assert (back["budget_dept"], back["corrected"]) == ("Team A", ["em_no"])
        bad = c.put("/api/v1/ems-po/lines/WO-1/corrections", headers=boss, json={"values": {"po_qty": "9"}})
        assert bad.status_code == 422 and bad.json()["code"] == "CORRECTIONS_INVALID"
        assert c.put("/api/v1/ems-po/lines/WO-9/corrections", headers=boss, json={"values": {}}).status_code == 404


def test_an_import_applies_all_rows_or_none(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        boss = login(c, "boss01")
        load_january(c, boss)
        rows = [{"wo_no": "WO-1", "field": "budget_dept", "value": "Team B"},
                {"wo_no": "WO-9", "field": "budget_dept", "value": "Team B"}]
        refused = c.post("/api/v1/ems-po/corrections/import", headers=boss, json={"corrections": rows})
        assert refused.status_code == 422
        assert [(e["row"], e["wo_no"]) for e in refused.json()["errors"]] == [(2, "WO-9")]
        assert c.get("/api/v1/ems-po/lines", headers=boss, params={"q": "WO-1"}).json()["lines"][0]["corrected"] == []
        rows[1] = {"wo_no": "WO-2", "field": "requestor_name", "value": "Employee 001"}
        rows.append({"wo_no": "WO-3", "field": "em_no", "value": ""})
        done = c.post("/api/v1/ems-po/corrections/import", headers=boss, json={"corrections": rows})
        assert done.json() == {"set": 2, "cleared": 0, "unchanged": 1}


def test_lec_sets_a_line_aside_with_a_reason(settings: Settings, migrated: str) -> None:
    with make_client(settings, Engine()) as c:
        load_january(c, login(c, "boss01"))
    with make_client(settings, Engine(), default_role="LEC") as c:
        lec = login(c, "alice01")
        no_note = c.put("/api/v1/ems-po/lines/WO-2/ignore", headers=lec, json={"ignored": True})
        assert no_note.status_code == 422 and no_note.json()["code"] == "NOTE_REQUIRED"
        line = c.put("/api/v1/ems-po/lines/WO-2/ignore", headers=lec,
                     json={"ignored": True, "note": "PRV created twice"}).json()
        assert (line["ignored"], line["ignore_note"], line["ignored_by"]) == (True, "PRV created twice", "VH000002")
        aside = c.get("/api/v1/ems-po/lines", headers=lec, params={"ignored": True}).json()
        assert [ln["wo_no"] for ln in aside["lines"]] == ["WO-2"]
        back = c.put("/api/v1/ems-po/lines/WO-2/ignore", headers=lec, json={"ignored": False}).json()
        assert (back["ignored"], back["ignore_note"]) == (False, "")
        # Corrections stay ADMIN's.
        assert c.put("/api/v1/ems-po/lines/WO-2/corrections", headers=lec, json={"values": {}}).status_code == 403
