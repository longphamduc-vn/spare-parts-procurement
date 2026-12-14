"""The sites of price-by-site come from the endpoint map, never from the code."""

from pathlib import Path

import pytest
from ems_auth import endpoints

from procurement_api.api.routes.items import _own_site
from procurement_api.item_status import price_sites


@pytest.fixture(autouse=True)
def _fresh(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(endpoints.ENV, raising=False)
    endpoints.reload()
    yield
    endpoints.reload()


def test_neutral_sites_without_a_map() -> None:
    assert price_sites() == ["S01", "S02", "S03", "S04", "S05", "S06"]
    assert _own_site() == "S05"


def test_the_map_names_the_sites(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    file = tmp_path / "map.yaml"
    file.write_text("ems:\n  sites: [X1, X2]\n  own_site: X2\n", encoding="utf-8")
    monkeypatch.setenv(endpoints.ENV, str(file))
    endpoints.reload()
    assert price_sites() == ["X1", "X2"]
    assert _own_site() == "X2"
