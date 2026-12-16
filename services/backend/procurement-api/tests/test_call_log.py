"""Call log: one JSON line per call to the SSO agent, the SSO server and EMS; never a secret."""

import json
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient

from procurement_api import call_log
from procurement_api.auth.authenticator import Authenticator
from tests.fakes import AUTH, EDMS, EMS, SSO, USER_INFO_XML, Route, answer, fake_session

TOKEN = "secret-sso-token-value"


@pytest.fixture
def log_file(tmp_path: Path) -> Iterator[Path]:
    path = call_log.configure(tmp_path)
    assert path is not None
    yield path
    call_log.configure(None)


def lines(path: Path) -> list[dict[str, object]]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


def routes(login_xml: str = USER_INFO_XML) -> dict[str, Route]:
    return {
        f"{EDMS}/edms/main": answer(200, "<html>EDMS</html>", {"JSESSIONID": "e1"}),
        f"{SSO}/sso/exchange": answer(200, "ok", {"PD-ID": "pd-secret", "SSO_ID": "alice01"}),
        f"{EMS}/ems/common/login/login.do": answer(200, login_xml),
    }


def authenticator(token: str = TOKEN, login_xml: str = USER_INFO_XML) -> Authenticator:
    table = routes(login_xml)
    # The simulated agent: this service asks it, so its call is logged too.
    auth = replace(AUTH, sso_agent_url="ws://127.0.0.1:28084/")
    sso = SsoClient(auth, token_fetcher=lambda: token,
                    session_factory=lambda: fake_session(table))
    return Authenticator(auth, sso=sso)


def test_sso_login_logs_each_call_without_secrets(log_file: Path) -> None:
    authenticator().login()
    got = lines(log_file)
    assert [(x["system"], x["step"], x["ok"]) for x in got] == [
        ("edms", "open_start", True),
        ("sso_agent", "sso_token", True),
        ("sso_server", "exchange_token", True),
        ("ems", "common.login.login", True),
    ]
    assert {x["purpose"] for x in got} == {"user_login"}
    assert {x["service"] for x in got} == {"procurement-api"}
    assert all(isinstance(x["ms"], int) and x["http_requests"] == 1 for x in got)
    text = log_file.read_text(encoding="utf-8")
    for secret in (TOKEN, "pd-secret", "alice01", "e1"):
        assert secret not in text


def test_failures_are_logged_with_their_code(log_file: Path) -> None:
    with pytest.raises(LoginError):
        authenticator(token="LOGOUT").login()
    rejected = USER_INFO_XML.replace(">1</Parameter>", ">-1</Parameter>", 1)
    with pytest.raises(LoginError):
        authenticator(login_xml=rejected).login()
    got = lines(log_file)
    agent = [x for x in got if x["step"] == "sso_token"]
    assert (agent[0]["ok"], agent[0]["error"]) == (False, "LOGOUT")
    login = [x for x in got if x["step"] == "common.login.login"]
    assert (login[-1]["ok"], login[-1]["error"]) == (False, "EMS_LOGIN_REJECTED")


def test_diagnose_purpose_and_log_off(log_file: Path) -> None:
    authenticator().diagnose()
    assert {x["purpose"] for x in lines(log_file)} == {"diagnose"}
    call_log.configure(None)
    authenticator().login()  # no handler: nothing written, no error
    assert {x["purpose"] for x in lines(log_file)} == {"diagnose"}
