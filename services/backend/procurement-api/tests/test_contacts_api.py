"""Master Code and Purchaser contacts: one table, saved with config.sourcing.edit, inside the company."""

from collections.abc import Iterator
from dataclasses import replace

import pytest
import requests
from ems_auth import EmsUser
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.directory import DirectorySnapshot, EmsEmployee, OpsflowDirectory
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
}
C = "/api/v1/contacts"
PAT = {"role": "PURCHASER", "employee_no": "e7", "name": "Pat", "email": "pat@example.corp", "scope": ["Q4"], "ems_person_id": "777"}


SYNCED = "2026-12-05T00:30:00+00:00"


class Directory(OpsflowDirectory):
    """The EMS directory dataset only: a refresh never searches EMS."""

    def __init__(self) -> None:
        super().__init__("http://engine.test", "k")
        self.employees: list[EmsEmployee] = []

    async def dataset(self) -> DirectorySnapshot:
        return DirectorySnapshot(employees=self.employees, synced_at=SYNCED)


@pytest.fixture
def directory() -> Directory:
    return Directory()


@pytest.fixture
def client(settings: Settings, migrated: str, directory: Directory) -> Iterator[TestClient]:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        return USERS[sso_id]

    app = create_app(replace(settings, super_admins=("boss01",), mail_domains=("example.corp",)),
                     Authenticator(settings.auth, sso=SimSso(), ems=fake_ems), directory=directory)
    with TestClient(app) as c:
        yield c


def signed_in(c: TestClient, name: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {sso_login(c, name).json()['token']}"}


def test_add_move_and_remove_a_contact(client: TestClient) -> None:
    boss = signed_in(client, "boss01")
    saved = client.put(C, json=PAT, headers=boss).json()
    assert (saved["employee_no"], saved["updated_by"]) == ("E7", "boss01")
    assert client.put(C, json=PAT, headers=boss).json()["code"] == "CONTACT_EXISTS"
    moved = client.put(C, json={**PAT, "role": "MASTER_CODE", "replacing": "PURCHASER/E7"}, headers=boss)
    assert moved.status_code == 200
    items = client.get(C, headers=signed_in(client, "alice01")).json()["items"]
    assert [(i["role"], i["employee_no"], i["scope"]) for i in items] == [("MASTER_CODE", "E7", ["Q4"])]
    assert client.delete(f"{C}/MASTER_CODE/E7", headers=boss).status_code == 204
    assert client.get(C, headers=boss).json()["items"] == []


def test_refuses_outside_addresses_and_users_without_the_right(client: TestClient) -> None:
    boss = signed_in(client, "boss01")
    res = client.put(C, json={**PAT, "cc": "friend@gmail.com"}, headers=boss)
    assert (res.status_code, res.json()["code"]) == (422, "MAIL_OUTSIDE_COMPANY")
    res = client.put(C, json=PAT, headers=signed_in(client, "alice01"))
    assert (res.status_code, res.json()["code"]) == (403, "CONTACT_FORBIDDEN")


def test_refresh_from_ems_reads_the_directory_dataset(client: TestClient, directory: Directory) -> None:
    boss = signed_in(client, "boss01")
    client.put(C, json=PAT, headers=boss)
    client.put(C, json={**PAT, "role": "MASTER_CODE"}, headers=boss)
    client.put(C, json={**PAT, "employee_no": "E8", "name": "Kim", "email": "kim@example.corp; desk@example.corp"}, headers=boss)
    client.put(C, json={**PAT, "employee_no": "E9", "name": "Gone"}, headers=boss)
    directory.employees = [
        EmsEmployee("E7", "Pat Tran", email="pat.tran@example.corp", ems_person_id="778"),
        EmsEmployee("E8", "Kim", email="kim2@example.corp", ems_person_id="801"),
    ]
    assert client.post(f"{C}/ems-refresh", headers=signed_in(client, "alice01")).json()["code"] == "CONTACT_FORBIDDEN"
    res = client.post(f"{C}/ems-refresh", headers=boss)
    assert res.json() == {"updated": ["E7", "E8"], "not_found": ["E9"], "directory_synced_at": SYNCED}
    items = {(i["role"], i["employee_no"]): i for i in client.get(C, headers=boss).json()["items"]}
    assert {i["name"] for k, i in items.items() if k[1] == "E7"} == {"Pat Tran"}
    assert items[("PURCHASER", "E7")]["email"] == "pat.tran@example.corp"
    # A list of addresses kept by hand stays; the EMS person id follows EMS.
    assert (items[("PURCHASER", "E8")]["email"], items[("PURCHASER", "E8")]["ems_person_id"]) == ("kim@example.corp;desk@example.corp", "801")


def test_says_the_mail_domains_are_not_set(settings: Settings, migrated: str) -> None:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        return USERS[sso_id]

    app = create_app(replace(settings, super_admins=("boss01",), mail_domains=()),
                     Authenticator(settings.auth, sso=SimSso(), ems=fake_ems), directory=Directory())
    with TestClient(app) as c:
        res = c.put(C, json=PAT, headers=signed_in(c, "boss01"))
    assert (res.status_code, res.json()["code"]) == (503, "MAIL_DOMAINS_NOT_SET")
