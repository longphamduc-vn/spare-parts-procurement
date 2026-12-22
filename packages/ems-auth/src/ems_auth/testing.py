"""Test helpers: fake HTTP for SSO / EMS login (a requests adapter answering from a route table),
sample hosts, configuration and EMS profile. For the tests of ems-auth and of the services."""

from __future__ import annotations

from collections.abc import Callable, Mapping

import requests
from requests.adapters import BaseAdapter

from ems_auth.config import EmsAuthConfig
from ems_auth.ems import EmsUser

# (status, body, cookies to set on the session); a redirect status takes the target URL as body.
Answer = tuple[int, str, dict[str, str]]
Route = Callable[[requests.PreparedRequest], Answer]
REDIRECT_STATUSES = (301, 302, 303, 307)

EDMS = "http://edms.test"
SSO = "http://im.test"
EMS = "http://ems.test"

AUTH = EmsAuthConfig(
    ems_base_url=EMS,
    edms_host=EDMS,
    sso_host=SSO,
    sso_agent_url="ws://agent.test/",
    ssoid_source="cookie:SSO_ID",
    timeout_seconds=2,
)


class FakeAdapter(BaseAdapter):
    def __init__(self, session: requests.Session, routes: dict[str, Route]) -> None:
        super().__init__()
        self.session = session
        self.routes = routes
        self.calls: list[str] = []

    def send(
        self,
        request: requests.PreparedRequest,
        stream: bool = False,
        timeout: float | tuple[float, float] | tuple[float, None] | None = None,
        verify: bool | str = True,
        cert: bytes | str | tuple[bytes | str, bytes | str] | None = None,
        proxies: Mapping[str, str] | None = None,
    ) -> requests.Response:
        url = (request.url or "").split("?")[0]
        self.calls.append(url)
        route = self.routes.get(url)
        if route is None:
            raise requests.ConnectionError(f"no route to {url}")
        status, body, cookies = route(request)
        for name, value in cookies.items():
            self.session.cookies.set(name, value)
        resp = requests.Response()
        resp.status_code = status
        resp._content = body.encode("utf-8")
        resp.encoding = "utf-8"
        resp.url = request.url or ""
        resp.request = request
        if status in REDIRECT_STATUSES:
            resp.headers["Location"] = body
        return resp

    def close(self) -> None:
        pass


def fake_session(routes: dict[str, Route]) -> requests.Session:
    session = requests.Session()
    adapter = FakeAdapter(session, routes)
    session.mount("http://", adapter)
    return session


def answer(status: int = 200, body: str = "", cookies: dict[str, str] | None = None) -> Route:
    return lambda _req: (status, body, cookies or {})


def redirect(url: str, cookies: dict[str, str] | None = None) -> Route:
    return answer(302, url, cookies)


USER_INFO_XML = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="errorCode" type="string">1</Parameter>
    <Parameter id="errorMsg" type="string"></Parameter>
  </Parameters>
  <Dataset id="ds_UserInfo">
    <ColumnInfo>
      <Column id="userId" type="STRING" size="256"/>
      <Column id="ssoId" type="STRING" size="256"/>
      <Column id="employeeNumber" type="STRING" size="256"/>
      <Column id="employeeName" type="STRING" size="256"/>
      <Column id="departmentCode" type="STRING" size="256"/>
      <Column id="departmentName" type="STRING" size="256"/>
      <Column id="organizationId" type="STRING" size="256"/>
      <Column id="responsibilityId" type="STRING" size="256"/>
    </ColumnInfo>
    <Rows>
      <Row>
        <Col id="userId">600001</Col><Col id="ssoId">alice01</Col>
        <Col id="employeeNumber">VH000001</Col><Col id="employeeName">Alice Nguyen</Col>
        <Col id="departmentCode">D1</Col><Col id="departmentName">Maintenance</Col>
        <Col id="organizationId">20001</Col><Col id="responsibilityId">69966</Col>
      </Row>
    </Rows>
  </Dataset>
</Root>"""

ALICE = EmsUser(
    sso_id="alice01",
    user_id="600001",
    employee_number="VH000001",
    employee_name="Alice Nguyen",
    department_code="D1",
    department_name="Maintenance",
    organization_id="20001",
    responsibility_id="69966",
)
