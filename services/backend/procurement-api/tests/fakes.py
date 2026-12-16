"""Fake HTTP for the SSO / EMS login tests (from ems_auth.testing) and procurement-api's config."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

import requests
from ems_auth import LoginError, testing
from ems_auth.sso import SsoClient, SsoResult
from ems_auth.testing import (
    ALICE,
    EDMS,
    EMS,
    SSO,
    USER_INFO_XML,
    Answer,
    FakeAdapter,
    Route,
    answer,
    fake_session,
)
from fastapi.testclient import TestClient
from httpx import Response

from procurement_api.settings import AuthSettings

# The ems-auth sample config, as procurement-api settings.
AUTH = AuthSettings(**asdict(testing.AUTH))

__all__ = [
    "ALICE", "AUTH", "EDMS", "EMS", "SSO", "USER_INFO_XML", "Answer", "FakeAdapter",
    "FakeItemDirectory", "Route", "SimSso", "answer", "fake_session", "sso_login",
]


class SimSso(SsoClient):
    """SSO with a chosen user logged in on "this PC", as ems-simulation's /admin/sso/ui does.
    ``user=None``: nobody is logged in to SSO."""

    def __init__(self, user: str | None = None) -> None:
        super().__init__(AUTH)
        self.user = user
        #: The token each login was given (the browser's), None when the agent was asked.
        self.tokens: list[str | None] = []

    def login(  # type: ignore[override]
        self, trace: list | None = None, token: str | None = None,  # type: ignore[type-arg]
    ) -> SsoResult:
        self.tokens.append(token)
        if not self.user:
            raise LoginError("SSO_NOT_LOGGED_IN", "nobody logged in to SSO", status_code=401,
                             step="sso_agent")
        return SsoResult(session=requests.Session(), sso_id=self.user)


def sso_login(client: TestClient, sso_id: str) -> Response:
    """Log ``sso_id`` in to the (fake) SSO of the app's authenticator, then to procurement-api
    with the token the browser got from the agent."""
    client.app.state.authenticator.sso.user = sso_id  # type: ignore[attr-defined]
    return client.post("/api/v1/auth/login", json={"sso_token": f"agent-token-{sso_id}"})


class FakeItemDirectory:
    """In-memory fake of OpsflowDirectory item methods for unit & API tests."""

    def __init__(
        self,
        *,
        catalog: dict[str, dict[str, Any]] | None = None,
        interlocks: dict[str, dict[str, Any]] | None = None,
        prices: dict[str, dict[str, Any]] | None = None,
        targets: dict[str, dict[str, Any]] | None = None,
        details: dict[str, dict[str, Any]] | None = None,
    ) -> None:
        self.catalog = catalog or {}
        self.interlocks = interlocks or {}
        self.prices = prices or {}
        self.targets = targets or {}
        self.details = details or {}
        self.calls: list[tuple[str, Any]] = []
        self.fail_prices = False
        self.fail_targets = False
        self.fail_detail = False

    async def lookup_items(self, item_codes: list[str]) -> list[dict[str, Any]]:
        self.calls.append(("lookup_items", list(item_codes)))
        return [self.catalog[c] for c in item_codes if c in self.catalog]

    async def fetch_item_interlocks(self, inventory_item_ids: list[str]) -> list[dict[str, Any]]:
        self.calls.append(("fetch_item_interlocks", list(inventory_item_ids)))
        return [
            row
            for inv_id in inventory_item_ids
            if (row := self.interlocks.get(inv_id)) is not None
        ]

    async def fetch_item_po_prices(self, item_codes: list[str]) -> list[dict[str, Any]]:
        self.calls.append(("fetch_item_po_prices", list(item_codes)))
        if self.fail_prices:
            raise RuntimeError("price-by-site error")
        return [self.prices[c] for c in item_codes if c in self.prices]

    async def fetch_item_targets(
        self, item_codes: list[str], org_code: str = "S05"
    ) -> list[dict[str, Any]]:
        self.calls.append(("fetch_item_targets", list(item_codes)))
        if self.fail_targets:
            raise RuntimeError("target-stock detail error")
        return [self.targets[c] for c in item_codes if c in self.targets]

    async def fetch_item_detail(self, inventory_item_id: str) -> dict[str, Any] | None:
        self.calls.append(("fetch_item_detail", inventory_item_id))
        if self.fail_detail:
            raise RuntimeError("item-detail error")
        return self.details.get(inventory_item_id)
