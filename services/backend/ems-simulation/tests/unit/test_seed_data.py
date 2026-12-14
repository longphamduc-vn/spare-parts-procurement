"""catalog/seed_data.json: every item has its values in the right columns.

Rows were once imported by cutting the description at each comma, which moved a spec into
``maker`` and the maker into ``uom`` (e.g. QDAA76348 maker "Cross Section Diameter:7㎜",
uom "MAKER-42").
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

SEED = Path(__file__).resolve().parents[2] / "catalog" / "seed_data.json"
ITEMS = json.loads(SEED.read_text(encoding="utf-8"))["items"]


@pytest.mark.parametrize("item", ITEMS, ids=[it["item"] for it in ITEMS])
def test_item_columns_are_aligned(item: dict[str, str]) -> None:
    assert item["uom"] == "EA"
    assert item["status"] in ("Active", "StopPO", "Inactive")
    assert str(item["inventoryItemId"]).isdigit(), "inventoryItemId is EMS's number"
    assert ":" not in item["maker"], "a spec (name:value) is in maker"
    assert item["maker"] not in ("LTD", "CO."), "a maker name cut at its comma"
    if item["maker"] and "**" in item["itemDescription"]:
        assert item["maker"] in item["itemDescription"]


def test_inventory_item_ids_are_unique() -> None:
    ids = [it["inventoryItemId"] for it in ITEMS]
    assert len(ids) == len(set(ids))
