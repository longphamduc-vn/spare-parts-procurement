from pathlib import Path

import pytest

from ems_auth import endpoints
from ems_auth.config import EmsAuthConfig


@pytest.fixture(autouse=True)
def _fresh_map(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(endpoints.ENV, raising=False)
    endpoints.reload()
    yield
    endpoints.reload()


def test_without_a_file_the_neutral_names_apply() -> None:
    assert endpoints.ems_service_path("common.popup.retrieve_item") == "/ems/common/popup/retrieve_item.do"
    assert endpoints.ems_service_path("/already/a/path.do") == "/already/a/path.do"
    assert EmsAuthConfig().ems_login_path == "/ems/common/login/login.do"
    assert endpoints.section("ems")["login_id_field"] == "ssoId"


def test_the_file_overrides_names_and_keeps_the_rest(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    file = tmp_path / "map.yaml"
    file.write_text(
        "ems:\n"
        "  login_id_field: userKey\n"
        "  services:\n"
        "    common.login.login: /app/login.x\n"
        "    common.popup.retrieve_item: /app/items.x\n"
        "sso:\n"
        "  exchange_path: /gate/x\n",
        encoding="utf-8",
    )
    monkeypatch.setenv(endpoints.ENV, str(file))
    endpoints.reload()
    assert endpoints.ems_service_path("common.popup.retrieve_item") == "/app/items.x"
    # A name the file does not list keeps its neutral path.
    assert endpoints.ems_service_path("common.code.list") == "/ems/common/code/list.do"
    assert EmsAuthConfig().ems_login_path == "/app/login.x"
    assert endpoints.section("ems")["login_id_field"] == "userKey"
    assert endpoints.section("sso")["exchange_path"] == "/gate/x"
    assert endpoints.section("sso")["login_page_mark"] == "sso-login.form"


def test_a_missing_file_is_an_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(endpoints.ENV, "/no/such/map.yaml")
    endpoints.reload()
    with pytest.raises(endpoints.EndpointMapError):
        endpoints.endpoint_map()


def test_the_example_file_holds_the_neutral_names(monkeypatch: pytest.MonkeyPatch) -> None:
    example = Path(__file__).resolve().parents[3] / "ems-endpoints.example.yaml"
    monkeypatch.setenv(endpoints.ENV, str(example))
    endpoints.reload()
    loaded = endpoints.endpoint_map()
    for part in ("sso", "fdm", "mail"):
        assert loaded[part] == endpoints.DEFAULTS[part], part
    for name, path in loaded["ems"]["services"].items():
        assert path == endpoints.default_service_path(name), name


def test_a_relative_path_is_read_from_the_repository_root(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # The same env file works on every machine: the path does not depend on where the repo lives.
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv(endpoints.ENV, "ems-endpoints.example.yaml")
    endpoints.reload()
    assert endpoints.resolve_file("ems-endpoints.example.yaml") == endpoints.REPO_ROOT / "ems-endpoints.example.yaml"
    assert endpoints.section("ems")["login_service"]
