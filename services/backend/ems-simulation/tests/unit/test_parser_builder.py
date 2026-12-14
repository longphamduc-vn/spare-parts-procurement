"""Unit tests for NexacroParser and NexacroResponseBuilder."""

import json

from ems_sim.builder.response_builder import NexacroResponseBuilder
from ems_sim.models.protocol import Dataset, NexacroResponse
from ems_sim.parser.request_parser import NexacroParser


def test_parser_with_standard_json():
    raw_payload = json.dumps(
        {
            "params": {
                "_ems_userId": "600001",
                "_ems_organizationId": "20001",
                "_ems_language": "EN",
            },
            "datasets": {
                "ds_search": {
                    "cols": ["organizationId", "item"],
                    "count": 1,
                    "rows": [["20001", "QDAB76216"]],
                }
            },
        }
    )

    req = NexacroParser.parse_json(raw_payload)
    assert req.params["_ems_userId"] == "600001"
    assert "ds_search" in req.datasets
    assert req.datasets["ds_search"].count == 1
    assert req.datasets["ds_search"].rows[0] == ["20001", "QDAB76216"]


def test_parser_with_empty_and_corrupt_data():
    empty_req = NexacroParser.parse_json("")
    assert empty_req.params == {}
    assert empty_req.datasets == {}

    req_with_empty_ds = NexacroParser.parse_dict({"params": {}, "datasets": {}})
    assert req_with_empty_ds.datasets == {}


def test_response_builder_preserves_column_order():
    cols = ["colZ", "colA", "colM", "colB"]
    rows = [["z1", "a1", "m1", "b1"]]
    resp = NexacroResponse.success(datasets={"ds_result": Dataset(cols=cols, count=1, rows=rows)})

    wire = NexacroResponseBuilder.build(resp)
    assert wire["params"]["errorCode"] == "1"
    assert wire["datasets"]["ds_result"]["cols"] == cols
    assert wire["datasets"]["ds_result"]["rows"][0] == ["z1", "a1", "m1", "b1"]


def test_response_builder_from_records():
    cols = ["itemId", "itemName", "qty"]
    records = [{"itemId": "1", "itemName": "Motor", "qty": 10}]
    resp = NexacroResponseBuilder.build_from_records("ds_list", records, cols=cols)

    wire = NexacroResponseBuilder.build(resp)
    assert wire["datasets"]["ds_list"]["cols"] == cols
    assert wire["datasets"]["ds_list"]["rows"] == [["1", "Motor", 10]]


def test_parser_reads_xml_parameters_columns_and_rows():
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Root xmlns="http://www.nexacroplatform.com/platform/dataset">'
        '<Parameters><Parameter id="_ems_userId"> 600001 </Parameter><Parameter id="empty"/>'
        "<Parameter>no id</Parameter></Parameters>"
        '<Dataset id="ds_search"><ColumnInfo><Column id="item"/><Column id="qty"/></ColumnInfo>'
        '<Rows><Row><Col id="item">QC-S0001</Col></Row>'
        '<Row><Col id="qty">2</Col><Col id="extra">x</Col></Row></Rows></Dataset>'
        "<Dataset><Rows/></Dataset></Root>"
    )
    req = NexacroParser.parse_xml(xml.encode())
    assert req.params == {"_ems_userId": "600001", "empty": ""}
    ds = req.datasets["ds_search"]
    # A column first seen in a row is added; the rows read before it stay shorter.
    assert ds.cols == ["item", "qty", "extra"]
    assert ds.rows == [["QC-S0001", ""], ["", "2", "x"]]
    assert ds.count == 2
    assert req.datasets["dsDefault"].rows == []
