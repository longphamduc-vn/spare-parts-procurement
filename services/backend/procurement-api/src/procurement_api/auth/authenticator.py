"""Login through SSO. Blocking: the API runs it in a worker thread, one at a time."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import requests
from ems_auth.config import agent_in_browser
from ems_auth.ems import EmsUser, ems_login
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient, StepTrace

from procurement_api import call_log
from procurement_api.settings import AuthSettings

EmsLogin = Callable[[requests.Session, AuthSettings, str], EmsUser]


class Authenticator:
    def __init__(
        self,
        settings: AuthSettings,
        sso: SsoClient | None = None,
        ems: EmsLogin = ems_login,
    ) -> None:
        self.settings = settings
        self.sso = sso or SsoClient(settings)
        self.ems = ems

    mode = "sso"

    @property
    def token_from_browser(self) -> bool:
        """The real agent answers on the user's machine only: asking the one beside this service
        would log every user in as whoever is logged in to SSO here."""
        return agent_in_browser(self.settings)

    def login(self, sso_token: str | None = None) -> EmsUser:
        """ssoId from SSO (the real one, or the simulated SSO of ems-simulation), then EMS.
        ``sso_token``: what the agent on the user's machine gave the browser."""
        if self.token_from_browser and not sso_token:
            raise LoginError(
                "SSO_TOKEN_REQUIRED",
                "Log in from procurement-web: the SSO token comes from the SSO agent on the "
                "user's computer.",
                status_code=400,
                step="sso_agent",
            )
        with call_log.purpose("user_login"):
            result = self.sso.login(token=sso_token if self.token_from_browser else None)
            return self.ems(result.session, self.settings, result.sso_id)

    def diagnose(self) -> dict[str, Any]:
        """Run the SSO steps and the EMS login, reporting each step (no secrets)."""
        with call_log.purpose("diagnose"):
            return self._diagnose()

    def _diagnose(self) -> dict[str, Any]:
        trace: list[StepTrace] = []
        report: dict[str, Any] = {
            "mode": self.mode,
            "start_url": self.sso.start_url(),
            "ssoid_source": self.settings.ssoid_source,
            "sso_agent_url": self.settings.sso_agent_url,
            "agent_request": self.sso.agent_target(),
            "agent_origin": self.sso.agent_origin(),
        }
        try:
            result = self.sso.login(trace)
            report["sso_id"] = result.sso_id
            try:
                user = self.ems(result.session, self.settings, result.sso_id)
                trace.append(StepTrace("ems_login", True, f"user {user.employee_name}"))
                report["ok"] = True
            except LoginError as exc:
                trace.append(StepTrace("ems_login", False, exc.detail))
                report.update(ok=False, code=exc.code, detail=exc.detail)
        except LoginError as exc:
            report.update(ok=False, code=exc.code, detail=exc.detail)
        report["steps"] = [t.__dict__ for t in trace]
        return report
