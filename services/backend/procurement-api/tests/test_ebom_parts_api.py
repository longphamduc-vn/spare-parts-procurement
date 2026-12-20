"""Shared parts data of the EBOM: part groups, item models and substitute groups, the rows a group
change moves, and the old substitute-group API on the new tables (docs/plans/ebom-plan.md, sections
4.2, 5 and 10, scenarios D, E and G). Sample groups: grp-s-1 QCAD20056 (primary) + QDAC77617;
grp-s-2 QCAF97636 (primary) + QCAB22783; grp-s-3 QCAD91015 (primary) + QCAD50267 + QCAD28923."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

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

SUB = "/api/v1/replenishment/substitute-groups"


def part_groups(c: TestClient, h: H) -> dict[str, dict[str, Any]]:
    return {g["name"]: g for g in ok(c.get(f"{E}/part-groups", headers=h))["items"]}


def group(c: TestClient, h: H, gid: str) -> dict[str, Any]:
    return next(g for g in ok(c.get(f"{E}/parts", headers=h))["substitute_groups"] if g["id"] == gid)  # type: ignore[no-any-return]


def test_parts_of_a_process(client: TestClient, people: dict[str, H]) -> None:
    view = ok(client.get(f"{E}/parts", params={"process": "pa"}, headers=people["dave"]))
    codes = {c["item"]: c for c in view["codes"]}
    pad = codes["QCAD91015"]
    assert (pad["targets"], pad["processes"], pad["process_code"]) == (7, ["PA"], True)
    assert pad["part_group_id"] == part_groups(client, people["dave"])["Vacuum Pad"]["id"]
    assert pad["part_updated_at"] and pad["substitute_group_id"] == "grp-s-3"
    assert codes["QDAE31556"]["models"] == ["Model E1"]
    assert "QCAD04224" not in codes  # a guide roller with a part group, used by no process
    everything = {c["item"] for c in ok(client.get(f"{E}/parts", headers=people["dave"]))["codes"]}
    assert {"QCAD04224", "QCAD91015"} <= everything
    models = {m["model_code"]: m for m in view["models"]}
    assert "#201" in models["Model E1"]["idle_lines"] and "#201" not in models["Model E1"]["lines"]
    assert {g["id"]: g["version"] for g in view["substitute_groups"]} == {"grp-s-1": 1, "grp-s-2": 1, "grp-s-3": 1}
    stats = part_groups(client, people["dave"])["Vacuum Pad"]
    assert ([m["item"] for m in stats["codes"]], stats["targets"], stats["required_types"]) == (["QCAD91015"], 7, 1)


def test_part_groups_create_rename_merge_delete(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    res = ok(save_parts(client, alice, part_groups=[{"name": "Belt"}], item_parts=[{"item": "QCAB92953", "group": "belt"}]))
    assert res["effects"]["processes"] == ["PA"]  # the processes using the codes changed
    groups = part_groups(client, alice)
    assert [m["item"] for m in groups["Belt"]["codes"]] == ["QCAB92953"]
    roller = groups["Guide Roller"]
    rename = {"id": roller["id"], "name": "vacuum PAD", "updated_at": roller["updated_at"]}
    assert problems(save_parts(client, alice, part_groups=[rename])) == ["DUPLICATE_NAME"]
    assert problems(save_parts(client, alice, part_group_deletes=[roller["id"]])) == ["IN_USE"]
    assert problems(save_parts(client, alice, part_group_deletes=[groups["Vacuum Pad"]["id"]])) == ["IN_USE"]
    # A code that has a group is changed from what was read; an unknown code is refused.
    assert problems(save_parts(client, alice, item_parts=[{"item": "QCAD04224", "group": "Belt"},
                                                          {"item": "QZZZ00001", "group": "Belt"}])) == [
        "CONFLICT", "ITEM_UNKNOWN"]
    merge = [{"item": m["item"], "group": "Vacuum Pad", "updated_at": m["updated_at"]} for m in roller["codes"]]
    sid = ok(save_parts(client, alice, "CORRECTION", item_parts=merge, part_group_deletes=[roller["id"]]))["save_id"]
    groups = part_groups(client, alice)
    assert "Guide Roller" not in groups
    assert [m["item"] for m in groups["Vacuum Pad"]["codes"]] == ["QCAD04224", "QCAD09272", "QCAD91015"]
    ok(client.post(f"{E}/saves/{sid}/undo", json={}, headers=alice))  # the group comes back with its id
    back = part_groups(client, alice)["Guide Roller"]
    assert (back["id"], [m["item"] for m in back["codes"]]) == (roller["id"], ["QCAD04224", "QCAD09272"])


def test_item_models(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    adds = [{"item": "QDAE31556", "model_code": "Model Z9"}, {"item": "QDAE31556", "model_code": "Model E1"}]
    assert problems(save_parts(client, alice, "MODEL_CHANGE", model_adds=adds)) == ["EXISTS", "UNKNOWN_MODEL"]
    gone = [{"item": "QDAE31556", "model_code": "Model A1"}]
    assert problems(save_parts(client, alice, "MODEL_CHANGE", model_removes=gone)) == ["NOT_FOUND"]
    ok(save_parts(client, alice, "MODEL_CHANGE", model_removes=[adds[1]]))
    # Without a model the row counts on every line.
    assert rows(read(client, alice, "PA"))[("FABMTL21101101", "QDAE31556")]["effective"] is True


def test_a_new_primary_shows_on_the_rows_of_its_group(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]  # scenario E: QCAD04933 bought instead of QCAF97636
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAB22783", 3)]))
    g = group(client, alice, "grp-s-2")
    change = {"id": "grp-s-2", "name": g["name"], "primary": "QCAD04933", "version": g["version"],
              "codes": ["QCAF97636", "QCAB22783", "QCAD04933"]}
    ok(save_parts(client, alice, "REPLACEMENT", substitute_groups=[change]))
    view = read(client, alice, "PB")
    assert list(rows(view)) == [("FABMTL22T10101", "QCAB22783")]
    assert [(s["id"], s["primary"], len(s["codes"])) for s in view["substitute_groups"]] == [("grp-s-2", "QCAD04933", 3)]
    assert group(client, alice, "grp-s-2")["version"] == g["version"] + 1
    assert problems(save_parts(client, alice, "REPLACEMENT", substitute_groups=[change])) == ["CONFLICT"]


def test_a_code_leaving_its_group_moves_or_keeps_its_rows(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]  # scenario G: QCAB22783 used up, its rows go to the primary QCAF97636
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAB22783", 3), row("FABMTL23T10101", "QCAB22783", 1)]))
    g = group(client, alice, "grp-s-2")
    change = {"id": "grp-s-2", "name": g["name"], "primary": "QCAF97636", "codes": ["QCAF97636"], "version": g["version"]}
    assert problems(save_parts(client, alice, "REPLACEMENT", substitute_groups=[change])) == [
        "ROW_CHOICE_NEEDED", "ROW_CHOICE_NEEDED"]
    choices = [{"process_code": "PB", "target_code": "FABMTL22T10101", "item": "QCAB22783", "action": "MOVE_TO_PRIMARY"},
               {"process_code": "PB", "target_code": "FABMTL23T10101", "item": "QCAB22783", "action": "KEEP"}]
    sid = ok(save_parts(client, alice, "REPLACEMENT", substitute_groups=[change], row_choices=choices))["save_id"]
    assert {k: r["qty"] for k, r in rows(read(client, alice, "PB")).items()} == {
        ("FABMTL22T10101", "QCAF97636"): 3, ("FABMTL23T10101", "QCAB22783"): 1}
    ok(client.post(f"{E}/saves/{sid}/undo", json={}, headers=alice))
    assert {k: r["qty"] for k, r in rows(read(client, alice, "PB")).items()} == {
        ("FABMTL22T10101", "QCAB22783"): 3, ("FABMTL23T10101", "QCAB22783"): 1}
    assert group(client, alice, "grp-s-2")["codes"] == ["QCAF97636", "QCAB22783"]


def test_joining_codes_that_have_separate_rows_needs_a_merge(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QCAD04224"), row("FABMTL22T10101", "QCAD09272")]))
    rollers = {"name": "Rollers", "primary": "QCAD09272", "codes": ["QCAD04224", "QCAD09272"]}
    res = save_parts(client, alice, "REPLACEMENT", substitute_groups=[rollers])
    assert problems(res) == ["SUBSTITUTE_MERGE_NEEDED"]
    taken = {"name": "Taken", "primary": "QCAD20056", "codes": ["QCAD20056"]}
    assert problems(save_parts(client, alice, "REPLACEMENT", substitute_groups=[taken])) == ["SUBSTITUTE_CODE_TAKEN"]


def test_the_old_substitute_api_reads_and_writes_the_new_tables(client: TestClient, people: dict[str, H]) -> None:
    alice = people["alice"]
    docs = {d["document"]["id"]: d for d in ok(client.get(SUB, headers=alice))["items"]}
    assert set(docs) == {"grp-s-1", "grp-s-2", "grp-s-3"}
    one = docs["grp-s-1"]
    assert (one["version"], one["document"]["primaryCode"], one["document"]["codes"]) == (1, "QCAD20056",
                                                                                        ["QCAD20056", "QDAC77617"])
    created = ok(client.put(f"{SUB}/grp-new", json={"document": {"name": "Belts", "primaryCode": "QCAB92953",
                                                                  "codes": ["QCAB92953"]}}, headers=alice))
    assert (created["version"], created["document"]["direction"]) == (1, "TWO_WAY")
    history = ok(client.get(f"{E}/history", params={"item": "QCAB92953"}, headers=alice))["items"]
    assert history[0]["reason"] == "REPLACEMENT"
    # A code leaving its group while rows hold it is decided on EBOM › Parts.
    ok(save(client, alice, "PB", rows=[row("FABMTL22T10101", "QDAC77617")]))
    doc = {**one["document"], "codes": ["QCAD20056"]}
    res = client.put(f"{SUB}/grp-s-1", json={"version": 1, "document": doc}, headers=alice)
    assert (res.status_code, res.json()["code"]) == (409, "ROW_CHOICE_NEEDED")
    assert client.delete(f"{SUB}/grp-s-1", params={"version": 1}, headers=alice).json()["code"] == "ROW_CHOICE_NEEDED"
    assert client.delete(f"{SUB}/grp-new", params={"version": 1}, headers=alice).status_code == 204
