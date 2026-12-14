"""Browser capture import: new APIs get a fixture, every request with values a sample scenario."""

from __future__ import annotations

from pathlib import Path

import yaml

from ems_sim.endpoint_map import RealPaths
from ems_sim.trace_import import api_id_for, import_trace

# Shape of a browser capture: QCAC91119 in the item popup, bought through SUPPLYONE.
TRACE = {
    "apis": [
        {"index": 1, "method": "POST", "url": "http://ems.test:9000/ems/app/start_log.do",
         "status": 200, "request": {"params": {}, "datasets": {}}, "response": {"params": {}, "datasets": {}}},
        {"index": 2, "method": "POST", "url": "http://ems.test:9000/ems/purchasing/item/popup_retrieve.do", "status": 200,
         "request": {"params": {"_ems_userId": "658359"},
                     "datasets": {"ds_Search": {"cols": ["item", "itemType", "organizationId"],
                                                "rows": [["QCAC91119", "Q", "20001"]]}}},
         "response": {"params": {"errorCode": "1", "errorMsg": ""},
                      "datasets": {"ds_List": {"cols": ["item", "buyerId", "buyerName", "poOwnership"],
                                               "rows": [["QCAC91119", "7000001", "Employee 104", "SUPPLYONE"]]}}}},
        {"index": 3, "method": "POST", "url": "http://ems.test:9000/ems/app/basicPrice.do",
         "status": 200,
         "request": {"params": {}, "datasets": {"ds_param": {"cols": ["item"], "rows": [["QCAC91119"]]}}},
         "response": {"params": {"errorCode": "1"}, "datasets": {"ds_price": {"cols": ["price"], "rows": [["12.5"]]}}}},
    ]
}


def _catalog(tmp: Path) -> Path:
    apis = tmp / "apis"
    apis.mkdir(parents=True)
    (apis / "purchasing.item.popup_retrieve.yaml").write_text(yaml.safe_dump({
        "id": "purchasing.item.popup_retrieve", "endpoint": {"method": "POST", "path": "/ems/purchasing/item/popup_retrieve.do"},
        "request": {"params": [], "datasets": [{"name": "ds_Search", "schema": "x"}]},
        "response": {"datasets": [{"name": "ds_List", "schema": "y"}]},
    }), encoding="utf-8")
    return tmp


def test_api_id_for() -> None:
    assert api_id_for("/ems/app/listOpenOrders.do") == "imported.list_open_orders"


def test_import_keeps_real_data_and_adds_unknown_apis(tmp_path: Path) -> None:
    catalog = _catalog(tmp_path / "catalog")
    trace = tmp_path / "trace.yaml"
    trace.write_text(yaml.safe_dump(TRACE, allow_unicode=True), encoding="utf-8")
    written = import_trace(trace, catalog, name="t", real=RealPaths(skip=frozenset({"/ems/app/start_log.do"})))
    names = {Path(p).name for p in written}
    assert "purchasing.item.popup_retrieve.sample.t-2.yaml" in names
    assert "imported.basic_price.yaml" in names
    assert "imported.basic_price.json" in names
    assert not any("start_log" in n for n in names)
    sc = yaml.safe_load((catalog / "scenarios" / "purchasing.item.popup_retrieve.sample.t-2.yaml").read_text(encoding="utf-8"))
    assert sc["match"] == {"datasets": {"ds_Search": {"item": "QCAC91119", "itemType": "Q"}}}
    assert sc["response"]["datasets"]["ds_List"]["rows"] == [["QCAC91119", "7000001", "Employee 104", "SUPPLYONE"]]
    api = yaml.safe_load((catalog / "apis" / "imported.basic_price.yaml").read_text(encoding="utf-8"))
    assert api["execution"] == {"type": "fixture", "fixture_id": "fixture.imported.basic_price"}
