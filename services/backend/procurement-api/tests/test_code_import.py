"""Registering the codes of a process from a list: codes, part groups, categories and models in one
save, undone as a whole (procurement_api.code_import). Sample: alice is a requestor of PB, bob of PA;
grp-s-1 holds QCAD20056 and QDAC77617; the part group Vacuum Pad has no category."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient
from httpx import Response

from tests.ebom_fixtures import E, H, client, ok, people, problems, read, sample_db

__all__ = ["client", "people", "sample_db"]  # fixtures


def import_codes(c: TestClient, h: H, process: str, lines: list[dict[str, Any]], **body: Any) -> Response:
    return c.post(f"{E}/processes/{process}/import", json={"reason": "INITIAL", "lines": lines, **body}, headers=h)


def part_groups(c: TestClient, h: H) -> dict[str, dict[str, Any]]:
    return {g["name"]: g for g in ok(c.get(f"{E}/part-groups", headers=h))["items"]}


LINES = [
    {"item": "QCAB92953", "group": "Belt", "category": "Drive", "models": ["Model A1"]},
    {"item": "QCAB92953", "group": "Belt", "models": ["Model E1"]},
    {"item": "qcad04933", "group": "belt"},
    {"item": "QCAC25569", "group": "Valve"},
    {"item": "QCAD91015", "group": "Vacuum Pad", "category": "Vacuum"},
    {"item": "QDAG70100"},
]


def test_import_files_codes_groups_categories_and_models(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    dry = ok(import_codes(client, alice, "PB", LINES, dry_run=True))
    assert dry["save_id"] is None and dry["changes"] > 0
    assert not read(client, alice, "PB")["codes"]
    sid = ok(import_codes(client, alice, "PB", LINES))["save_id"]
    codes = {c["item"] for c in read(client, alice, "PB")["codes"]}
    assert codes == {"QCAB92953", "QCAD04933", "QCAC25569", "QCAD91015", "QDAG70100"}
    groups = part_groups(client, alice)
    assert groups["Belt"]["category"] == "Drive"
    assert sorted(m["item"] for m in groups["Belt"]["codes"]) == ["QCAB92953", "QCAD04933"]
    assert groups["Valve"]["category"] == "Q4.Solenoid Valve"  # empty: the EMS catalog group
    assert groups["Vacuum Pad"]["category"] == "Vacuum"
    view = {c["item"]: c for c in ok(client.get(f"{E}/parts", params={"process": "PB"}, headers=alice))["codes"]}
    assert view["QCAB92953"]["models"] == ["Model A1", "Model E1"]
    again = ok(import_codes(client, alice, "PB", LINES))
    assert (again["save_id"], again["changes"]) == (None, 0)  # nothing left to change
    ok(client.post(f"{E}/saves/{sid}/undo", json={}, headers=alice))
    assert not read(client, alice, "PB")["codes"]
    after = part_groups(client, alice)
    assert "Belt" not in after and after["Vacuum Pad"]["category"] == ""


def test_import_refuses_the_whole_list_on_a_problem(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    lines = [{"item": "QXXX00000"}, {"item": "QCAB92953", "group": "Belt", "category": "Drive"},
             {"item": "QCAD04933", "group": "Belt", "category": "Rollers"},
             {"item": "QCAC25569", "models": ["No such model"]}]
    assert problems(import_codes(client, alice, "PB", lines)) == ["CATEGORY_CONFLICT", "ITEM_UNKNOWN"]
    assert problems(import_codes(client, alice, "PB", lines[3:])) == ["UNKNOWN_MODEL"]
    assert problems(import_codes(client, alice, "PB", [{"item": "QCAB92953", "group": "Belt"},
                                                       {"item": "QCAB92953", "group": "Chain"}])) == ["DUPLICATE"]
    assert not read(client, alice, "PB")["codes"]


def test_import_adds_one_code_per_substitute_family(client: TestClient, people: dict[str, H]) -> None:
    res = ok(import_codes(client, people["alice"], "PB", [{"item": "QCAD20056"}, {"item": "QDAC77617"}]))
    assert [w["code"] for w in res["warnings"]] == ["ALREADY_COVERED"]
    assert [c["item"] for c in read(client, people["alice"], "PB")["codes"]] == ["QCAD20056"]


def test_import_needs_the_process_scope(client: TestClient, people: dict[str, H]) -> None:
    assert import_codes(client, people["bob"], "PB", LINES).json()["code"] == "EBOM_OUT_OF_SCOPE"
    assert import_codes(client, people["dave"], "PB", LINES).status_code == 403
    assert import_codes(client, people["boss"], "ZZ", LINES).json()["code"] == "EBOM_PROCESS_NOT_FOUND"
