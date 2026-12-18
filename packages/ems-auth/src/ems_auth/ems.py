"""EMS login (its login service, see ``endpoints``): turns a login id into the user's EMS profile.

procurement-api calls it for the user's login (identity, not business data); business EMS data
goes through ops-workflow. Blocking: call it from a worker thread.
"""

from __future__ import annotations

from dataclasses import dataclass

import requests

from ems_auth import calls, nexacro
from ems_auth.config import EmsAuthConfig
from ems_auth.endpoints import section
from ems_auth.errors import LoginError


@dataclass(frozen=True)
class EmsUser:
    sso_id: str
    user_id: str
    employee_number: str
    employee_name: str
    department_code: str
    department_name: str
    organization_id: str
    # The plant of the login as EMS names it (defaultOrgCode, e.g. A13; defaultOrgName).
    organization_code: str = ""
    organization_name: str = ""
    # EMS responsibility (role) of the session; some screens send it (e.g. price-by-site price by site).
    responsibility_id: str = ""


# The step name in the call log: the logical name of the EMS login service.
_LOGIN_STEP = "common.login.login"


def _fail(code: str, detail: str, status: int = 502) -> LoginError:
    return LoginError(code, detail, status_code=status, step="ems_login")


def login_params(sso_id: str) -> dict[str, str]:
    """The parameters the EMS app sends to its login service on start.

    ``getDefUser=Y`` makes EMS resolve the user from the login id. Without it EMS fails while
    writing its connection log (a NOT NULL column left empty).
    """
    return {
        section("ems")["login_id_field"]: sso_id,
        "userId": "",
        "employeeNumber": "",
        "organizationId": "",
        "responsibilityId": "",
        "defaultLangMsg": "",
        "defaultLangUi": "",
        "defaultTheme": "",
        "defaultFont": "",
        "getDefUser": "Y",
        "getBrowser": "Chrome",
        "_ems_userId": "",
        "_ems_organizationId": "",
        "_ems_language": "",
    }


def ems_login(session: requests.Session, settings: EmsAuthConfig, sso_id: str) -> EmsUser:
    """Call the EMS login service with ``session`` (carrying the SSO cookies when SSO was used)."""
    url = f"{settings.ems_base_url}{settings.ems_login_path}"
    body = nexacro.build_request(login_params(sso_id), typed=False)
    since = calls.started()
    try:
        resp = session.post(
            url,
            data=body.encode("utf-8"),
            # Same headers as the EMS Nexacro app in a browser.
            headers={
                "Content-Type": "text/xml",
                "Accept": "application/xml, text/xml, */*",
                "Origin": settings.ems_base_url,
                "Referer": f"{settings.ems_base_url}{section('ems')['start_page']}",
                "X-Requested-With": "XMLHttpRequest",
                "Cache-Control": "no-cache, no-store",
                "Pragma": "no-cache",
            },
            timeout=settings.timeout_seconds,
        )
    except requests.RequestException as exc:
        calls.record("ems", _LOGIN_STEP, ok=False, since=since, error=type(exc).__name__)
        raise _fail("EMS_UNREACHABLE", f"Cannot reach EMS ({settings.ems_base_url}): {exc}") from exc

    hops = len(resp.history) + 1
    try:
        user = _profile(resp, sso_id)
    except LoginError as exc:
        calls.record("ems", _LOGIN_STEP, ok=False, since=since, status=resp.status_code,
                        error=exc.code, http_requests=hops)
        raise
    calls.record("ems", _LOGIN_STEP, ok=True, since=since, status=resp.status_code,
                    http_requests=hops)
    return user


def _profile(resp: requests.Response, sso_id: str) -> EmsUser:
    """The user profile in a login answer, or LoginError."""
    if resp.status_code >= 400:
        raise _fail("EMS_LOGIN_FAILED", f"EMS answered HTTP {resp.status_code} to the login.")

    head = resp.text[:1000].lstrip().lower()
    if head.startswith("<!doctype html") or head.startswith("<html"):
        raise _fail(
            "EMS_NOT_AUTHENTICATED",
            "EMS returned a login page instead of the user profile: the SSO session is not "
            "accepted by EMS.",
        )

    try:
        params, datasets = nexacro.parse_response(resp.text)
    except ValueError as exc:
        raise _fail("EMS_BAD_RESPONSE", str(exc)) from exc

    error = nexacro.error_of(params)
    if error:
        raise _fail("EMS_LOGIN_REJECTED", f"EMS refused the login ({error[0]}): {error[1]}", 401)

    rows = datasets.get("ds_UserInfo") or []
    if not rows:
        raise _fail("EMS_USER_NOT_FOUND", f"EMS has no user for login id '{sso_id}'.", 401)
    row = rows[0]
    return EmsUser(
        sso_id=row.get(section("ems")["login_id_field"]) or sso_id,
        user_id=row.get("userId", ""),
        employee_number=row.get("employeeNumber", ""),
        employee_name=row.get("employeeName") or row.get("userName", ""),
        department_code=row.get("departmentCode", ""),
        department_name=row.get("departmentName", ""),
        organization_id=row.get("organizationId") or row.get("defaultOrgId", ""),
        organization_code=row.get("defaultOrgCode", ""),
        organization_name=row.get("defaultOrgName", ""),
        responsibility_id=row.get("responsibilityId", ""),
    )
