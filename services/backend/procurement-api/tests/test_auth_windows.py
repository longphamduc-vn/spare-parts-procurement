"""Windows login (PROCUREMENT_API_AUTH_MODE=windows): Negotiate handshake, then the EMS directory."""

import base64
from collections.abc import Iterator
from dataclasses import dataclass, replace

import pytest
from fastapi.testclient import TestClient
from spnego.exceptions import InvalidTokenError

from procurement_api.api.main import create_app
from procurement_api.auth.windows import WindowsAuthenticator
from procurement_api.directory import DirectorySnapshot, EmployeeSearch, EmsEmployee
from procurement_api.settings import Settings, load_settings

ALICE = EmsEmployee(employee_no="EMP-S001", name="Alice Nguyen", email="alice01@example.com",
                    department="Maintenance", department_code="D1", ems_user_id="600001",
                    sso_id="alice01")
BOB = EmsEmployee(employee_no="EMP-S002", name="Bob Tran", email="bob02@example.com",
                  department="Purchasing", department_code="D2", ems_user_id="600002", sso_id="bob02")


class FakeContext:
    """A Negotiate server context: NTLM ("ntlm-1" then "ntlm-3") or Kerberos (one round)."""

    def __init__(self, accounts: dict[bytes, str]) -> None:
        self.accounts = accounts
        self.complete = False
        self.client_principal: str | None = None

    def step(self, in_token: bytes | None = None) -> bytes | None:
        if in_token == b"bad":
            raise InvalidTokenError(context_msg="wrong password")
        if in_token == b"ntlm-1":
            return b"ntlm-2"
        self.complete = True
        self.client_principal = self.accounts[in_token or b""]
        return b"done"


@dataclass
class FakeDirectory:
    """The ems_employees dataset holds Alice; an EMS search also finds Bob."""

    searches: list[EmployeeSearch]

    async def dataset(self) -> DirectorySnapshot:
        return DirectorySnapshot(employees=[ALICE], synced_at=None)

    async def search(self, criteria: EmployeeSearch) -> list[EmsEmployee]:
        self.searches.append(criteria)
        return [e for e in (ALICE, BOB) if criteria.email in e.email]


ACCOUNTS = {
    b"ntlm-3": "CORP\\Alice01",
    b"krb-bob": "bob02@CORP.EXAMPLE",
    b"krb-local": "PC-01\\Administrator",
    b"krb-ghost": "CORP\\ghost9",
}


def negotiate(token: bytes) -> dict[str, str]:
    return {"Authorization": f"Negotiate {base64.b64encode(token).decode()}"}


@pytest.fixture
def directory() -> FakeDirectory:
    return FakeDirectory(searches=[])


@pytest.fixture
def client(settings: Settings, migrated: str, directory: FakeDirectory) -> Iterator[TestClient]:
    windows = replace(settings, auth=replace(settings.auth, mode="windows", windows_domains=("corp",)))
    app = create_app(windows)
    app.state.windows_auth = WindowsAuthenticator(("corp",), context_factory=lambda: FakeContext(ACCOUNTS))
    app.state.directory = directory
    with TestClient(app) as c:
        yield c


URL = "/api/v1/auth/windows"


def test_ntlm_rounds_are_tied_by_the_handshake_id_not_the_connection() -> None:
    created: list[FakeContext] = []

    def factory() -> FakeContext:
        created.append(FakeContext(ACCOUNTS))
        return created[-1]

    windows = WindowsAuthenticator(("corp",), context_factory=factory)
    assert windows.step("h:first-handshake-id", b"ntlm-1").account is None
    assert windows.step("h:other-handshake-id", b"ntlm-1").account is None
    assert windows.step("h:first-handshake-id", b"ntlm-3").account == "alice01"
    assert len(created) == 2  # the first handshake went on with its own context


def test_ntlm_login_with_the_web_handshake_id(client: TestClient) -> None:
    url = f"{URL}?h=abcdefghijklmnop0123"
    assert client.get(url, headers=negotiate(b"ntlm-1")).status_code == 401
    res = client.get(url, headers=negotiate(b"ntlm-3"))
    assert res.status_code == 200, res.text
    assert res.json()["user"]["sso_id"] == "alice01"


def test_without_a_token_the_browser_is_challenged(client: TestClient) -> None:
    res = client.get(URL)
    assert res.status_code == 401
    assert res.headers["www-authenticate"] == "Negotiate"


def test_ntlm_two_rounds_then_a_session_from_the_directory(client: TestClient) -> None:
    first = client.get(URL, headers=negotiate(b"ntlm-1"))
    assert first.status_code == 401
    assert first.headers["www-authenticate"] == f"Negotiate {base64.b64encode(b'ntlm-2').decode()}"

    res = client.get(URL, headers=negotiate(b"ntlm-3"))
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["auth_method"] == "windows"
    assert body["user"]["sso_id"] == "alice01"
    assert body["user"]["employee_number"] == "EMP-S001"
    session = client.get("/api/v1/auth/session", headers={"Authorization": f"Bearer {body['token']}"})
    assert session.json()["user"]["employee_name"] == "Alice Nguyen"


def test_someone_not_in_the_dataset_is_searched_in_ems(
    client: TestClient, directory: FakeDirectory
) -> None:
    res = client.get(URL, headers=negotiate(b"krb-bob"))
    assert res.status_code == 200, res.text
    assert res.json()["user"]["employee_name"] == "Bob Tran"
    assert [s.email for s in directory.searches] == ["bob02"]


@pytest.mark.parametrize(
    ("token", "status", "code"),
    [
        (b"krb-local", 403, "WINDOWS_DOMAIN_NOT_ALLOWED"),
        (b"krb-ghost", 403, "WINDOWS_USER_NOT_IN_EMS"),
        (b"bad", 401, "WINDOWS_AUTH_FAILED"),
    ],
)
def test_refusals(client: TestClient, token: bytes, status: int, code: str) -> None:
    res = client.get(URL, headers=negotiate(token))
    assert res.status_code == status
    assert res.json()["code"] == code


def test_config_and_sso_login_in_windows_mode(client: TestClient) -> None:
    config = client.get("/api/v1/auth/config").json()
    assert config["mode"] == "windows"
    assert config["methods"] == ["windows"]
    res = client.post("/api/v1/auth/login", json={"sso_token": "t"})
    assert res.status_code == 400
    assert res.json()["code"] == "SSO_LOGIN_DISABLED"


def test_sso_then_windows_keeps_both_logins(settings: Settings, migrated: str) -> None:
    both = replace(settings, auth=replace(settings.auth, mode="sso,windows", windows_domains=("corp",)))
    app = create_app(both)
    app.state.windows_auth = WindowsAuthenticator(("corp",), context_factory=lambda: FakeContext(ACCOUNTS))
    app.state.directory = FakeDirectory(searches=[])
    with TestClient(app) as c:
        config = c.get("/api/v1/auth/config").json()
        assert (config["mode"], config["methods"]) == ("sso", ["sso", "windows"])
        assert c.post("/api/v1/auth/login", json={}).json().get("code") != "SSO_LOGIN_DISABLED"
        assert c.get(URL, headers=negotiate(b"krb-bob")).status_code == 200


def test_windows_login_is_off_in_sso_mode(settings: Settings, migrated: str) -> None:
    with TestClient(create_app(settings)) as c:
        res = c.get(URL, headers=negotiate(b"ntlm-1"))
    assert res.status_code == 404
    assert res.json()["code"] == "WINDOWS_LOGIN_OFF"


def test_windows_mode_needs_domains_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_AUTH_MODE", "windows")
    monkeypatch.delenv("PROCUREMENT_API_WINDOWS_DOMAINS", raising=False)
    with pytest.raises(ValueError, match="PROCUREMENT_API_WINDOWS_DOMAINS"):
        load_settings()
    monkeypatch.setenv("PROCUREMENT_API_WINDOWS_DOMAINS", "Corp")
    monkeypatch.setenv("PROCUREMENT_API_CORS_ORIGINS", "")  # same origin: through the /papi proxy
    auth = load_settings().auth
    assert (auth.mode, auth.windows_domains) == ("windows", ("corp",))


def test_auth_mode_lists_methods_in_order(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_AUTH_MODE", " SSO , windows,sso ")
    monkeypatch.setenv("PROCUREMENT_API_WINDOWS_DOMAINS", "corp")
    monkeypatch.setenv("PROCUREMENT_API_CORS_ORIGINS", "http://web.example:5173")
    auth = load_settings().auth
    assert (auth.mode, auth.methods, auth.windows_enabled) == ("sso,windows", ("sso", "windows"), True)
    monkeypatch.setenv("PROCUREMENT_API_AUTH_MODE", "sso,ldap")
    with pytest.raises(ValueError, match="sso,windows"):
        load_settings()
