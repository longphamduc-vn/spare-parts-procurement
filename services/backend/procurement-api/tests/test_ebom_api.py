"""EBOM registration: codes, rows and required types of a process, permissions, history, undo and
progress (docs/plans/ebom-plan.md, sections 5, 6 and 10). The sample data gives the equipment and
the codes; process PB has no EBOM in it, PA has the sample one."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import insert

from procurement_api.db import create_engine
from procurement_api.models import ItemCategory, ItemStatus
from tests.ebom_fixtures import (
    E,
    H,
    client,
    ok,
    people,
    problems,
    read,
    row,
    rows,
    sample_db,
    save,
    save_parts,
)

__all__ = ["client", "people", "sample_db"]  # fixtures

HEADS = ["FABMTL22T10101", "FABMTL23T10101", "FABMTL24T10101"]


def add(database_url: str, model: Any, **values: Any) -> None:
    async def run() -> None:
        engine = create_engine(database_url)
        async with engine.begin() as conn:
            await conn.execute(insert(model), [values])
        await engine.dispose()

    asyncio.run(run())


def undo(c: TestClient, h: H, save_id: str, **body: Any) -> Any:
    return c.post(f"{E}/saves/{save_id}/undo", json=body, headers=h)


def test_codes_of_a_process_then_one_code_on_many_targets(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    res = ok(save(client, alice, "PB", codes=[{"item": "qcad91015 "}, {"item": "QCAB92953", "note": "belts"}]))
    assert res["save_id"] and res["changes"] == 2
    view = read(client, alice, "PB")
    assert [(c["item"], c["placed"]) for c in view["codes"]] == [("QCAB92953", 0), ("QCAD91015", 0)]
    targets = {t["code"]: t for t in view["targets"]}
    assert targets["FABMTL22T1"]["similar_key"] == targets["FABMTL23T1"]["similar_key"] == "bonder a"
    assert targets["FABMTL22T10101"]["similar_key"] == "bonder a › pre bonding › head 1"
    assert (targets["FABMTL22T101"]["level"], targets["FABMTL22T101"]["line_id"]) == ("UNIT", "#202")

    body = {"rows": [row(t, "QCAD91015", 4) for t in HEADS]}
    dry = ok(save(client, alice, "PB", dry_run=True, **body))
    assert dry["save_id"] is None
    assert dry["effects"] == {"targets": 3, "lines": ["#202", "#203", "#204"], "processes": ["PB"]}
    assert read(client, alice, "PB")["rows"] == []
    ok(save(client, alice, "PB", **body))
    view = read(client, alice, "PB")
    assert {k: r["qty"] for k, r in rows(view).items()} == {(t, "QCAD91015"): 4 for t in HEADS}
    assert all(r["effective"] for r in view["rows"])
    assert {c["item"]: c["placed"] for c in view["codes"]} == {"QCAB92953": 0, "QCAD91015": 3}
    # The codes of its substitute group come with the code.
    assert [g["id"] for g in view["substitute_groups"]] == ["grp-s-3"]
    assert {"QCAD91015", "QCAD50267", "QCAD28923"} <= {i["item"] for i in view["items"]}


def test_one_problem_and_nothing_is_saved(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    res = save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAD91015", 2), row("FABMTL99X10101", "QCAD91015"),
                                          row("FABMTL22T10102", "QZZZ00001")])
    assert problems(res) == ["ITEM_UNKNOWN", "TARGET_UNKNOWN"]
    # A target of another process is not a target of this one.
    assert problems(save(client, alice, "PB", rows=[row("FABMTL21101101", "QCAD91015")])) == ["TARGET_UNKNOWN"]
    assert read(client, alice, "PB")["rows"] == []
    assert save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAD91015", 0)]).status_code == 422
    assert client.post(f"{E}/processes/PB/save", json={"rows": []}, headers=alice).status_code == 422
    assert save(client, alice, "PX").status_code == 403  # alice works on PB
    assert save(client, people["boss"], "PX").json()["code"] == "EBOM_PROCESS_NOT_FOUND"


def test_rows_are_new_or_changed_from_what_was_read(client: TestClient, people: dict[str, H]) -> None:
    alice, key = people["alice"], ("FABMTL22T10101", "QCAD91015")
    ok(save(client, alice, "PB", rows=[row(*key, 2)]))
    first = rows(read(client, alice, "PB"))[key]
    assert problems(save(client, alice, "PB", rows=[row(*key, 3)])) == ["EXISTS"]
    ok(save(client, alice, "PB", "IMPROVEMENT", note="IMP-1", rows=[row(*key, 3, updated_at=first["updated_at"])]))
    assert rows(read(client, alice, "PB"))[key]["qty"] == 3
    assert problems(save(client, alice, "PB", rows=[row(*key, 5, updated_at=first["updated_at"])])) == ["CONFLICT"]
    delete = {"target_code": key[0], "item": key[1]}
    ok(save(client, alice, "PB", "REMOVED", row_deletes=[delete]))
    assert problems(save(client, alice, "PB", "REMOVED", row_deletes=[delete])) == ["NOT_FOUND"]


def test_substitute_codes_share_one_row(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]  # QCAD20056 and QDAC77617 are substitutes (grp-s-1)
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAD20056")], codes=[{"item": "QCAD20056"}]))
    assert problems(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QDAC77617")])) == ["SUBSTITUTE_SHARED"]
    assert problems(save(client, alice, "PB", codes=[{"item": "QDAC77617"}])) == ["SUBSTITUTE_SHARED"]
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10102", "QDAC77617")]))
    assert {c["item"]: c["placed"] for c in read(client, alice, "PB")["codes"]} == {"QCAD20056": 2}


def test_warnings_do_not_stop_a_save(client: TestClient, people: dict[str, H], database_url: str) -> None:
    add(database_url, ItemStatus, item="QCAF97636", stop_po=True)
    res = ok(save(client, people["alice"], "PB", rows=[
        row("FABMTL22T1", "QCAD91015"), row("FABMTL22T10101", "QCAD91015", 2),  # the same code above and below
        row("FABMTL22T10102", "QCAD04224"), row("FABMTL22T10102", "QCAD09272"),  # two guide rollers, no model
        row("FABMTL22T10201", "QCAF97636"),  # Stop PO
    ]))
    assert res["save_id"]
    assert {w["code"] for w in res["warnings"]} == {"ALSO_RELATED", "VARIANTS_WITHOUT_MODEL", "ITEM_STOPPED"}


def test_required_types_are_met_at_below_or_above(client: TestClient, people: dict[str, H], database_url: str) -> None:
    alice = people["alice"]
    add(database_url, ItemCategory, code="QCAD0902", description="Q4.Vacuum Pad(except Robot)", catalog_group_id="680")
    assert ok(client.get(f"{E}/categories", headers=alice))["items"] == [
        {"catalog_group_id": "680", "name": "Q4.Vacuum Pad(except Robot)"}]
    groups = {g["name"]: g["id"] for g in ok(client.get(f"{E}/part-groups", headers=alice))["items"]}
    types = [{"name": "Vacuum", "part_groups": [groups["Vacuum Pad"]], "targets": ["FABMTL22T1", "FABMTL23T10101"]},
             {"name": "Pad by category", "categories": ["680"], "targets": ["FABMTL24T1"]}]
    ok(save(client, alice, "PB", req_types=types))

    def status() -> dict[tuple[str, str], bool]:
        view = read(client, alice, "PB")
        return {(t["name"], x["target_code"]): x["met"] for t in view["req_types"] for x in t["targets"]}

    assert not any(status().values())
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAD91015", 2), row("FABMTL23T1", "QCAD91015"),
                                       row("FABMTL24T10201", "QCAD91015")]))
    assert status() == {("Vacuum", "FABMTL22T1"): True, ("Vacuum", "FABMTL23T10101"): True,
                        ("Pad by category", "FABMTL24T1"): True}

    bad = [{"name": "vacuum", "part_groups": [groups["Lighting"]]}, {"name": "No source", "targets": ["FABMTL22T1"]},
           {"name": "Elsewhere", "categories": ["999"], "targets": ["FABMTL2110"]}]
    assert problems(save(client, alice, "PB", req_types=bad)) == [
        "DUPLICATE_NAME", "SOURCE_REQUIRED", "TARGET_UNKNOWN", "UNKNOWN_CATEGORY"]
    vacuum = next(t for t in read(client, alice, "PB")["req_types"] if t["name"] == "Vacuum")
    renamed = {**types[0], "id": vacuum["id"], "name": "Suction", "updated_at": vacuum["updated_at"]}
    ok(save(client, alice, "PB", "CORRECTION", req_types=[renamed]))
    assert problems(save(client, alice, "PB", req_types=[renamed])) == ["CONFLICT"]
    removed = ok(save(client, alice, "PB", "REMOVED", req_type_deletes=[vacuum["id"]]))["save_id"]
    assert [t["name"] for t in read(client, alice, "PB")["req_types"]] == ["Pad by category"]
    ok(undo(client, alice, removed))
    back = {t["name"]: t for t in read(client, alice, "PB")["req_types"]}
    assert [x["target_code"] for x in back["Suction"]["targets"]] == ["FABMTL22T1", "FABMTL23T10101"]


def test_rows_of_codes_with_models_count_when_planned(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]  # #202 plans Model A1 and A2 for PB; QDAE31556 is only for Model E1
    lighting = next(g["id"] for g in ok(client.get(f"{E}/part-groups", headers=alice))["items"] if g["name"] == "Lighting")
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QDAE31556", 2)],
            req_types=[{"name": "Lighting", "part_groups": [lighting], "targets": ["FABMTL22T1"]}]))
    view = read(client, alice, "PB")
    assert [r["effective"] for r in view["rows"]] == [False]
    assert view["req_types"][0]["targets"] == [{"target_code": "FABMTL22T1", "met": False}]
    assert view["planned"]["#202"] == ["Model A1", "Model A2"]
    ok(save_parts(client, alice, "MODEL_CHANGE", model_adds=[{"item": "QDAE31556", "model_code": "Model A2"}]))
    view = read(client, alice, "PB")
    assert [r["effective"] for r in view["rows"]] == [True]
    assert view["req_types"][0]["targets"][0]["met"] is True


def test_who_may_save(client: TestClient, people: dict[str, H]) -> None:
    one = {"rows": [row("FABMTL22T10101", "QCAB92953")]}
    pa = {"rows": [row("FABMTL21101103", "QCAB92953")]}
    group = {"part_groups": [{"name": "Belt"}]}
    substitute = {"substitute_groups": [{"name": "Belts", "primary": "QCAB92953", "codes": ["QCAB92953"]}]}
    dave, lec, carl, alice, bob = (people[n] for n in ("dave", "lec", "carl", "alice", "bob"))
    assert ok(client.get(f"{E}/processes/PA", headers=dave))["process"] == "PA"
    for h in (dave, lec):
        assert save(client, h, "PB", **one).json()["code"] == "EBOM_FORBIDDEN"
        assert save_parts(client, h, **group).json()["code"] == "EBOM_FORBIDDEN"
    assert save(client, alice, "PA", **pa).json()["code"] == "EBOM_OUT_OF_SCOPE"
    ok(save(client, alice, "PB", **one))
    ok(save(client, bob, "PA", **pa))
    ok(save(client, carl, "PA", "REMOVED", row_deletes=[{"target_code": "FABMTL21101103", "item": "QCAB92953"}]))
    ok(save_parts(client, alice, **group))
    # Substitute groups keep their editors: requestors and LEC, not the ADMIN role.
    assert save_parts(client, carl, **substitute).json()["code"] == "EBOM_FORBIDDEN"
    ok(save_parts(client, lec, **substitute))


def test_undo_a_save_as_a_whole(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    sid = ok(save(client, alice, "PB", rows=[row(t, "QCAB92953", 2) for t in HEADS]))["save_id"]
    dry = ok(undo(client, alice, sid, dry_run=True))
    assert (dry["save_id"], dry["effects"]["targets"]) == (None, 3)
    assert len(read(client, alice, "PB")["rows"]) == 3
    assert undo(client, people["dave"], sid).status_code == 403
    assert undo(client, people["bob"], sid).json()["code"] == "EBOM_OUT_OF_SCOPE"
    back = ok(undo(client, alice, sid))["save_id"]
    assert read(client, alice, "PB")["rows"] == []
    entry = ok(client.get(f"{E}/history", params={"save": back}, headers=alice))["items"][0]
    assert (entry["reason"], entry["undo_of"], entry["change_count"]) == ("CORRECTION", sid, 3)
    assert undo(client, alice, sid).json()["code"] == "EBOM_ALREADY_UNDONE"
    ok(undo(client, alice, back))  # undoing the undo brings the rows back
    assert len(read(client, alice, "PB")["rows"]) == 3

    key = ("FABMTL25T10101", "QCAD04933")
    later = ok(save(client, alice, "PB", rows=[row(*key)]))["save_id"]
    stored = rows(read(client, alice, "PB"))[key]
    ok(save(client, alice, "PB", "CORRECTION", rows=[row(*key, 2, updated_at=stored["updated_at"])]))
    res = undo(client, alice, later)
    assert (res.status_code, res.json()["code"]) == (409, "EBOM_UNDO_REFUSED")
    assert [e["code"] for e in res.json()["errors"]] == ["CHANGED_SINCE"]


def test_history_by_process_target_code_and_save(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    first = ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAD91015", 4)]))["save_id"]
    second = ok(save(client, alice, "PB", "IMPROVEMENT", note="IMP-9", rows=[row("FABMTL23T10101", "QCAD04933")]))

    def saves(**params: str) -> list[dict[str, Any]]:
        return ok(client.get(f"{E}/history", params=params, headers=alice))["items"]  # type: ignore[no-any-return]

    assert [s["id"] for s in saves(process="PB")] == [second["save_id"], first]
    assert [s["id"] for s in saves(target="FABMTL22T1")] == [first]
    [entry] = saves(item="qcad04933", process="PB")  # the sample has it in PA too
    assert (entry["reason"], entry["note"], entry["changed_by"]) == ("IMPROVEMENT", "IMP-9", "VH000002")
    change = entry["changes"][0]
    assert (change["entity"], change["entity_key"]) == ("ebom_row", "PB|FABMTL23T10101|QCAD04933")
    assert (change["old_value"], change["new_value"]) == (None, {"qty": 1, "note": ""})
    assert len(saves(save=first)) == 1
    # The sample: substitute groups, parts data and the PA saves.
    assert ok(client.get(f"{E}/history", params={"process": "PA"}, headers=alice))["total"] == 3


def test_progress_of_the_sample(client: TestClient, people: dict[str, H]) -> None:
    view = ok(client.get(f"{E}/progress", params={"process": "PA"}, headers=people["dave"]))
    lines = {line["code"]: line for line in view["lines"]}
    clean = lines["FABMTL2110"]
    assert (clean["assemblies_with_codes"], clean["assemblies"], clean["coarse_rows"]) == (2, 57, 2)
    assert (clean["required_met"], clean["required_attached"], clean["differs"]) == (2, 2, [])
    assert (lines["FABMTL61P2"]["missing_types"], lines["FABMTL61P2"]["differs"]) == (["Vacuum"], ["FABMTL61P20101"])
    assert lines["FABMTL23P2"]["differs"] == ["FABMTL23P20101"]
    assert lines["FABMTL22P2"]["differs"] == []
    assert clean["updated_at"] is not None and lines["FABMTL2120"]["updated_at"] is None
    assert (view["codes"], view["codes_not_placed"]) == (3, 2)
    units = ok(client.get(f"{E}/progress", params={"process": "PA", "level": "UNIT", "line": "#201"},
                          headers=people["dave"]))["lines"]
    assert {u["code"]: u["coarse_rows"] for u in units if u["coarse_rows"]} == {"FABMTL211011": 1}
    assert {u["line_id"] for u in units} == {"#201"}


def test_sample_ebom_reads_back(client: TestClient, people: dict[str, H]) -> None:
    view = read(client, people["dave"], "PA")
    effective = {k: r["effective"] for k, r in rows(view).items()}
    assert len(effective) == 13
    assert effective[("FABMTL21101101", "QDAE31556")] is False  # Model E1 is not planned on #201
    assert effective[("FABMTL21101101", "QDAE38107")] is True
    met = {(t["name"], x["target_code"]): x["met"] for t in view["req_types"] for x in t["targets"]}
    assert met == {("Lighting", "FABMTL2110"): True, ("Vacuum", "FABMTL2110"): True, ("Vacuum", "FABMTL61P2"): False}


def test_equipment_and_processes_keep_their_ebom(client: TestClient, people: dict[str, H]) -> None:
    boss, m = people["boss"], "/api/v1/master"
    stored = {e["em_no"]: e for e in ok(client.get(f"{m}/equipment", headers=boss))["items"]}

    def bulk(kind: str, upserts: list[dict[str, Any]] | None = None, deletes: list[str] | None = None) -> Any:
        return client.post(f"{m}/{kind}/bulk", json={"upserts": upserts or [], "deletes": deletes or []}, headers=boss)

    res = bulk("equipment", deletes=["FABMTL21101101"])
    assert [(e["key"], e["code"]) for e in res.json()["errors"]] == [("FABMTL21101101", "IN_USE")]
    moved = {**stored["FABMTL21101102"], "process_code": "PB"}
    assert [e["code"] for e in bulk("equipment", [moved]).json()["errors"]] == ["IN_USE"]
    assert bulk("equipment", deletes=["FABMTL21101103"]).status_code == 200  # FABMTL2110 keeps other EM Nos
    assert bulk("processes", [{"code": "PZ", "name": "Process Z"}]).status_code == 200
    ok(save(client, boss, "PZ", codes=[{"item": "QCAB92953"}]))
    res = bulk("processes", deletes=["PZ"])
    assert res.json()["errors"][0]["code"] == "IN_USE" and "1 EBOM codes" in res.json()["errors"][0]["message"]
