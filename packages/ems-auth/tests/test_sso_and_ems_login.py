from dataclasses import replace

import pytest
import requests

from ems_auth.config import agent_in_browser, default_ssoid_source
from ems_auth.ems import ems_login
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient, parse_ssoid_source
from ems_auth.testing import (
    AUTH,
    EDMS,
    EMS,
    SSO,
    USER_INFO_XML,
    Route,
    answer,
    fake_session,
    redirect,
)

LOGIN_URL = f"{EMS}/ems/common/login/login.do"
TOKEN = "secret-sso-token-value"


def sso_routes(**overrides: Route) -> dict[str, Route]:
    routes: dict[str, Route] = {
        f"{EDMS}/edms/main": answer(200, "<html>EDMS</html>", {"JSESSIONID": "e1"}),
        f"{SSO}/sso/exchange": answer(200, "ok", {"PD-ID": "pd-secret", "SSO_ID": "alice01"}),
    }
    routes.update(overrides)
    return routes


def client(routes: dict[str, Route], token: str = TOKEN, **auth: str) -> SsoClient:
    return SsoClient(
        replace(AUTH, **auth),  # type: ignore[arg-type]
        token_fetcher=lambda: token,
        session_factory=lambda: fake_session(routes),
    )


def test_sso_reads_sso_id_from_cookie() -> None:
    result = client(sso_routes()).login()
    assert result.sso_id == "alice01"
    assert result.session.cookies.get("PD-ID") == "pd-secret"


def test_sso_reads_sso_id_from_page() -> None:
    routes = sso_routes(**{f"{EMS}/main.do": answer(200, "var ssoId = 'bob02';")})
    result = client(routes, ssoid_source=f"page:{EMS}/main.do|ssoId = '([^']+)'").login()
    assert result.sso_id == "bob02"


# Shape of EMS's /ems/start (made-up value): the page hands ssoId to the Nexacro app.
EMS_INDEX = (
    '<script>application.load("ems", "app.xadl.js");\n'
    'application.addVariable("gv_SsoId",     "0123456789ABCDEF0123456789ABCDEF");\n'
    'application.addVariable("gv_UserNo", "");</script>'
)
SSO_LOGIN_PAGE = '<form name="login" action="/sso-login.form" method="POST"></form>'


def test_default_source_reads_ems_start_page() -> None:
    seen: list[str] = []

    def eai(req: requests.PreparedRequest) -> tuple[int, str, dict[str, str]]:
        seen.append(req.url or "")
        return 200, "ok", {"PD-ID": "pd-secret"}

    routes = {
        f"{EMS}/ems/start": answer(200, EMS_INDEX),
        f"{SSO}/sso/exchange": eai,
    }
    result = client(routes, ssoid_source=default_ssoid_source()).login()
    assert result.sso_id == "0123456789ABCDEF0123456789ABCDEF"
    # The exchange returns to the EMS start page, as the browser does.
    assert "url=http%3A%2F%2Fems.test%2Fems%2Fstart" in seen[0]


def test_session_not_accepted_is_reported() -> None:
    routes = {
        f"{EMS}/ems/start": answer(200, SSO_LOGIN_PAGE),
        f"{SSO}/sso/exchange": answer(200, "ok"),
    }
    report = client(routes, ssoid_source=default_ssoid_source()).diagnose()
    assert report["code"] == "SSOID_NOT_FOUND"
    assert report["steps"][0]["detail"] == "SSO login page (no session yet)"
    assert "not accepted" in report["steps"][-1]["detail"]


def test_token_from_the_browser_skips_the_agent_of_this_machine() -> None:
    def agent() -> str:
        raise AssertionError("the agent of this machine must not be asked")

    sso = SsoClient(AUTH, token_fetcher=agent, session_factory=lambda: fake_session(sso_routes()))
    assert sso.login(token=TOKEN).sso_id == "alice01"


def test_agent_in_browser_unless_simulated() -> None:
    assert agent_in_browser(replace(AUTH, sso_agent_url="ws://127.0.0.1:28083/"))
    assert not agent_in_browser(replace(AUTH, sso_agent_url="ws://ems-simulation:28084/"))


def test_agent_down_asks_for_sso_login() -> None:
    def boom() -> str:
        raise ConnectionRefusedError("refused")

    sso = SsoClient(AUTH, token_fetcher=boom, session_factory=lambda: fake_session(sso_routes()))
    with pytest.raises(LoginError) as err:
        sso.login()
    assert err.value.code == "SSO_AGENT_UNAVAILABLE"
    assert err.value.status_code == 503


@pytest.mark.parametrize("token", ["", "LOGOUT"])
def test_no_token_means_not_logged_in(token: str) -> None:
    with pytest.raises(LoginError) as err:
        client(sso_routes(), token=token).login()
    assert err.value.code == "SSO_NOT_LOGGED_IN"


def test_logout_reports_what_was_asked() -> None:
    report = client(sso_routes(), token="LOGOUT").diagnose()
    agent = report["steps"][-1]
    assert agent["step"] == "sso_agent"
    assert "sso://im.test/GETTOKEN" in agent["detail"]
    assert "Origin http://edms.test" in agent["detail"]


def test_logout_with_example_hosts_points_at_env() -> None:
    routes = {
        f"{EMS}/ems/start": answer(200, SSO_LOGIN_PAGE),
        "http://im.example.corp:8088/sso/exchange": answer(200, "ok"),
    }
    sso = client(routes, token="LOGOUT", ssoid_source=default_ssoid_source(),
                 sso_host="http://im.example.corp:8088")
    with pytest.raises(LoginError) as err:
        sso.login()
    assert err.value.code == "SSO_CONFIG_PLACEHOLDER"
    assert "EDMS_SSO_HOST" in err.value.detail
    # Origin follows the start page (EMS), as in the browser.
    assert sso.agent_origin() == EMS


def test_start_page_unreachable() -> None:
    routes = sso_routes()
    del routes[f"{EDMS}/edms/main"]
    with pytest.raises(LoginError) as err:
        client(routes).login()
    assert err.value.code == "SSO_START_UNREACHABLE"


def test_exchange_rejected() -> None:
    with pytest.raises(LoginError) as err:
        client(sso_routes(**{f"{SSO}/sso/exchange": answer(500)})).login()
    assert err.value.code == "SSO_EXCHANGE_FAILED"
    assert "to the token exchange" in err.value.detail


def test_exchange_names_the_missing_page_it_redirected_to() -> None:
    routes = sso_routes(**{
        f"{SSO}/sso/exchange": redirect(f"{EDMS}/wrong/path", {"PD-ID": "pd-secret"}),
        f"{EDMS}/wrong/path": answer(404),
    })
    with pytest.raises(LoginError) as err:
        client(routes).login()
    assert err.value.code == "SSO_EXCHANGE_FAILED"
    assert f"redirected to {EDMS}/wrong/path, which answered HTTP 404" in err.value.detail


def test_unconfigured_source_and_diagnostic_hides_secrets() -> None:
    sso = client(sso_routes(), ssoid_source="")
    with pytest.raises(LoginError) as err:
        sso.login()
    assert err.value.code == "SSOID_SOURCE_NOT_CONFIGURED"

    report = sso.diagnose()
    assert report["ok"] is False
    exchange = next(s for s in report["steps"] if s["step"] == "exchange_token")
    assert exchange["cookie_names"] == ["JSESSIONID", "PD-ID", "SSO_ID"]
    text = repr(report)
    for secret in (TOKEN, "pd-secret", "alice01", "e1"):
        assert secret not in text


def test_missing_cookie() -> None:
    with pytest.raises(LoginError) as err:
        client(sso_routes(), ssoid_source="cookie:NOPE").login()
    assert err.value.code == "SSOID_NOT_FOUND"


def test_invalid_source() -> None:
    with pytest.raises(ValueError):
        parse_ssoid_source("header:X")
    with pytest.raises(LoginError) as err:
        client(sso_routes(), ssoid_source="page:http://x").login()
    assert err.value.code == "SSOID_SOURCE_INVALID"


def ems(route: Route) -> requests.Session:
    return fake_session({LOGIN_URL: route})


def test_ems_login_profile() -> None:
    seen: list[bytes] = []

    def route(req: requests.PreparedRequest) -> tuple[int, str, dict[str, str]]:
        seen.append(req.body if isinstance(req.body, bytes) else str(req.body).encode())
        return 200, USER_INFO_XML, {}

    user = ems_login(ems(route), AUTH, "alice01")
    assert user.employee_name == "Alice Nguyen"
    assert user.user_id == "600001"
    assert user.responsibility_id == "69966"
    # Same body as the EMS app: untyped parameters, getDefUser=Y, getBrowser=Chrome.
    assert b'<Parameter id="ssoId">alice01</Parameter>' in seen[0]
    assert b'<Parameter id="getDefUser">Y</Parameter>' in seen[0]
    assert b'<Parameter id="getBrowser">Chrome</Parameter>' in seen[0]
    assert b'<Parameter id="userId" />' in seen[0]
    assert b'type="string"' not in seen[0]


@pytest.mark.parametrize(
    ("route", "code"),
    [
        (answer(200, "<!DOCTYPE html><html>login</html>"), "EMS_NOT_AUTHENTICATED"),
        (answer(500, "oops"), "EMS_LOGIN_FAILED"),
        (answer(200, "not xml"), "EMS_BAD_RESPONSE"),
        (
            answer(200, '<Root><Parameters><Parameter id="ErrorCode">-1</Parameter>'
                        '<Parameter id="ErrorMsg">bad user</Parameter></Parameters></Root>'),
            "EMS_LOGIN_REJECTED",
        ),
        (answer(200, '<Root><Parameters><Parameter id="errorCode">1</Parameter></Parameters>'
                     '<Dataset id="ds_UserInfo"><Rows/></Dataset></Root>'), "EMS_USER_NOT_FOUND"),
    ],
)
def test_ems_login_failures(route: Route, code: str) -> None:
    with pytest.raises(LoginError) as err:
        ems_login(ems(route), AUTH, "alice01")
    assert err.value.code == code


def test_ems_unreachable() -> None:
    with pytest.raises(LoginError) as err:
        ems_login(fake_session({}), AUTH, "alice01")
    assert err.value.code == "EMS_UNREACHABLE"


def test_simulator_hosts() -> None:
    from ems_auth import EmsAuthConfig, simulator_hosts

    sim = EmsAuthConfig(ems_base_url="http://127.0.0.1:9000", sso_host="http://ems-simulation:9000",
                        sso_agent_url="ws://127.0.0.1:28084/")
    assert simulator_hosts(sim) == ["EMS_BASE_URL", "EDMS_SSO_HOST", "EDMS_WS_AGENT_URL"]
    real = EmsAuthConfig(ems_base_url="http://ems.example.corp", sso_host="http://im.example.corp:8088",
                         sso_agent_url="ws://127.0.0.1:28083/")
    assert simulator_hosts(real) == []
