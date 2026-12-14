"""Only a registered price (EMS UP001) counts as a price; every other status is NO_PRICE (a warning)."""

from types import SimpleNamespace

import pytest

from procurement_api.api.routes.items import _compute_block_fields


def _status(code: str, flag: str = "N") -> SimpleNamespace:
    return SimpleNamespace(
        unit_price_status_code=code, unit_price_flag=flag, stop_po=False, stop_po_reason="", disuse=False
    )


def test_registered_price_has_no_reason() -> None:
    assert _compute_block_fields(_status("UP001", flag="Y")) == (True, [])  # type: ignore[arg-type]


@pytest.mark.parametrize("code", ["UP002", "UP003", "UP004", "UP005", "UP006", ""])
def test_every_other_status_is_no_price_but_not_blocked(code: str) -> None:
    assert _compute_block_fields(_status(code)) == (True, ["NO_PRICE"])  # type: ignore[arg-type]
