"""ems-sim samples: capture workflow, anonymization, scenarios the simulator answers with."""

from pathlib import Path
from typing import Any

import yaml

from ems_sim.config import settings
from ems_sim.models.protocol import Dataset, NexacroRequest
from ems_sim.registry.scenario_registry import ScenarioRegistry
from ems_sim.sample_capture import (
    WORKFLOW_NAME,
    WRITE_APIS,
    Anonymizer,
    Plan,
    SampleRequest,
    build_workflow,
    check_clean,
    collect,
    load_apis,
    run_inputs,
    step_id,
)

CATALOG = settings.catalog_dir
DETAIL = "spare_parts.item_detail.retrieve"


def test_workflow_has_read_apis_only_and_matches_the_committed_file() -> None:
    apis = load_apis(CATALOG)
    wf = build_workflow(apis)
    ids = {s["id"] for s in wf["steps"]}
    assert step_id(DETAIL) in ids
    assert not ids & {step_id(a) for a in WRITE_APIS}
    assert len(wf["connectors"]["ems"]["allowed_services"]) == len(wf["steps"])
    committed = CATALOG.parents[1] / "ops-workflow" / "workflows" / f"{WORKFLOW_NAME}.yml"
    assert yaml.safe_load(committed.read_text(encoding="utf-8")) == wf, "run: ems-sim samples workflow"


def test_run_inputs_give_every_parameter_a_value() -> None:
    api = load_apis(CATALOG)["common.popup.retrieve_employee"]
    inputs = run_inputs(SampleRequest(name="x", api=api.id, params={"ssoId": "abc"}), api)
    assert inputs["api"] == api.id
    assert all(v is not None for v in inputs["params"].values())
    assert "_ems_userId" not in inputs["params"]


def test_people_and_hosts_are_hidden_with_stable_placeholders() -> None:
    anon = Anonymizer(anonymize_columns=["ownerText"], keep_columns=["vendorName"])
    rows = anon.rows([
        {"employeeName": "Real Person", "email": "real.person@corp.test", "telNo": "012-345",
         "vendorName": "ACME", "fdmUrl": "http://10.1.2.3:8080/doc/1?x=1", "ownerText": "Someone",
         "note": "call real.person@corp.test at 10.1.2.3"},
        {"employeeName": "Real Person", "requestorName": "Other One"},
    ])
    assert rows[0]["employeeName"] == rows[1]["employeeName"] == "Person 0001"
    assert rows[1]["requestorName"].startswith("Person ") and rows[1]["requestorName"] != "Person 0001"
    assert rows[0]["email"] == "user0001@example.com" and rows[0]["telNo"] == "000-0000-0001"
    assert rows[0]["vendorName"] == "ACME" and rows[0]["ownerText"].startswith("Person ")
    assert rows[0]["fdmUrl"] == "http://example.invalid/doc/1"
    assert rows[0]["note"] == "call user0001@example.com at 0.0.0.0"
    assert check_clean(rows) == []
    assert check_clean({"x": "mail me: a@corp.test", "y": "https://intranet.corp/x"}) != []


class FakeOpsflow:
    """Answers like ops-workflow: start the run, report success, list step outputs."""

    def __init__(self, datasets: dict[str, list[dict[str, Any]]]) -> None:
        self.datasets = datasets
        self.started: list[dict[str, Any]] = []

    class _Res:
        def __init__(self, body: Any) -> None:
            self._body = body

        def raise_for_status(self) -> None:
            pass

        def json(self) -> Any:
            return self._body

    def post(self, url: str, json: dict[str, Any], params: dict[str, str]) -> "_Res":
        assert url == f"/api/v1/workflows/{WORKFLOW_NAME}/runs"
        self.started.append(json["inputs"])
        return self._Res({"run_id": "r1", "status": "running"})

    def get(self, url: str) -> "_Res":
        if url.endswith("/steps"):
            api = self.started[-1]["api"]
            return self._Res([{"step_id": step_id("common.code.list"), "status": "skipped", "outputs": None},
                              {"step_id": step_id(api), "status": "success", "outputs": self.datasets}])
        return self._Res({"run_id": "r1", "status": "success"})


def test_collect_writes_a_scenario_the_simulator_answers_with(tmp_path: Path) -> None:
    client = FakeOpsflow({"ds_Item": [{"item": "QTEST0001", "vendorName": "ACME", "stopPoRequestor": "Real Person"}],
                          "ds_Inv": [{"requestQty": "4"}], "ds_Summary": []})
    plan = Plan(requests=[
        SampleRequest(name="qtest0001", api=DETAIL,
                      in_datasets={"ds_Input": [{"organizationId": "@session.organization_id",
                                                 "inventoryItemId": "1001"}]}),
        SampleRequest(name="nope", api="spare_parts.review.save"),
    ])
    results = dict(collect(plan, CATALOG, client, out_dir=tmp_path))
    assert results["nope"].startswith("skipped")
    path = Path(results["qtest0001"])
    scenario = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert scenario["id"] == f"{DETAIL}.sample.qtest0001"
    assert scenario["match"] == {"datasets": {"ds_Input": {"inventoryItemId": "1001"}}}
    item = scenario["response"]["datasets"]["ds_Item"]
    assert item["cols"][0] == "item" and item["count"] == 1
    assert dict(zip(item["cols"], item["rows"][0], strict=True))["stopPoRequestor"] == "Person 0001"
    assert len(client.started) == 1

    registry = ScenarioRegistry()
    assert registry.load_from_directory(tmp_path) == 1
    asked = NexacroRequest(datasets={"ds_Input": Dataset(cols=["organizationId", "inventoryItemId"], count=1,
                                                         rows=[["999", "1001"]])})
    other = NexacroRequest(datasets={"ds_Input": Dataset(cols=["inventoryItemId"], count=1, rows=[["2002"]])})
    assert registry.match(DETAIL, asked).id == scenario["id"]
    assert registry.match(DETAIL, other) is None


def test_collect_refuses_what_is_still_not_clean(tmp_path: Path) -> None:
    client = FakeOpsflow({"ds_Item": [{"item": "Q1", "description": "see https://intranet.corp.test/a"}]})
    anon_keep = Plan(requests=[SampleRequest(name="raw", api=DETAIL)], keep_columns=["description"])
    results = dict(collect(anon_keep, CATALOG, client, out_dir=tmp_path))
    assert results["raw"].startswith("not written") and not list(tmp_path.iterdir())
