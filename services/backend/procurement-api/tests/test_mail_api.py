"""Mail goes only to the company's domains (MAIL_ALLOWED_DOMAINS)."""

from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
import requests
from ems_auth import EmsUser
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USER = EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001")
MAIL = {"to": [{"email": "buyer@example.corp", "name": "Buyer"}], "cc": [{"email": "boss@Example.Corp"}], "subject": "S", "text": "T"}


def app_with(settings: Settings, domains: tuple[str, ...]) -> TestClient:
    def fake_ems(_s: requests.Session, _a: AuthSettings, _sso_id: str) -> EmsUser:
        return USER

    return TestClient(create_app(replace(settings, mail_domains=domains), Authenticator(settings.auth, sso=SimSso(), ems=fake_ems)))


def signed_in(c: TestClient) -> dict[str, str]:
    return {"Authorization": f"Bearer {sso_login(c, 'boss01').json()['token']}"}


@pytest.fixture
def company(settings: Settings, migrated: str) -> Iterator[tuple[TestClient, list[Any]]]:
    with app_with(settings, ("example.corp",)) as c:
        sent: list[Any] = []

        async def send(body: dict[str, Any]) -> dict[str, Any]:
            sent.append(body)
            return {"sent": True}

        c.app.state.mailer.send = send  # type: ignore[attr-defined]
        yield c, sent


def test_sends_inside_the_company_and_refuses_outside(company: tuple[TestClient, list[Any]]) -> None:
    client, sent = company
    h = signed_in(client)
    assert client.get("/api/v1/mail/domains", headers=h).json() == {"domains": ["example.corp"]}
    assert client.post("/api/v1/mail/send", json=MAIL, headers=h).status_code == 200
    rich = {**MAIL, "html": '<p style="font-family: Segoe UI; position: fixed">Dear <b>Pat</b><script>x()</script></p><img src="http://x/y.png">'}
    assert client.post("/api/v1/mail/send", json=rich, headers=h).status_code == 200
    res = client.post("/api/v1/mail/send", json={**MAIL, "cc": [{"email": "friend@gmail.com"}]}, headers=h)
    assert (res.status_code, res.json()["code"]) == (422, "MAIL_OUTSIDE_COMPANY")
    assert len(sent) == 2
    assert sent[1]["html"] == '<p style="font-family:Segoe UI">Dear <b>Pat</b></p>'


def test_no_domain_set_sends_nothing(settings: Settings, migrated: str) -> None:
    with app_with(settings, ()) as c:
        res = c.post("/api/v1/mail/send", json=MAIL, headers=signed_in(c))
    assert (res.status_code, res.json()["code"]) == (503, "MAIL_DOMAINS_NOT_SET")
