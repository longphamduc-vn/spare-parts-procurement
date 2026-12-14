"""FDM SSO login returns to a page FDM serves on GET (the search path only takes POST)."""

from opsflow.fdm import FdmClient


def test_login_path_from_setting(monkeypatch):
    monkeypatch.setenv("FDM_SEARCH_PATH", "/x/search.do")
    monkeypatch.setenv("FDM_LOGIN_PATH", "/x/main.do")
    assert FdmClient().login_path == "/x/main.do"


def test_login_path_falls_back_to_search_path(monkeypatch):
    monkeypatch.setenv("FDM_SEARCH_PATH", "/x/search.do")
    monkeypatch.delenv("FDM_LOGIN_PATH", raising=False)
    assert FdmClient().login_path == "/x/search.do"
