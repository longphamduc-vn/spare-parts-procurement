"""Windows login: the browser's Windows account (HTTP Negotiate), then the EMS employee directory.

A stand-in for the SSO login while SSO cannot log in users on other PCs (the SSO token only
exchanges from the PC that got it). The browser answers ``WWW-Authenticate: Negotiate`` with
Kerberos (one round) or NTLM (two rounds on the same connection, so the call must not pass
through the web's proxy); Windows (SSPI, through pyspnego) checks it against the domain.
The login name is the local part of the user's e-mail in EMS.
"""

from __future__ import annotations

import base64
import binascii
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

import spnego
from ems_auth.ems import EmsUser
from spnego.exceptions import SpnegoError

from procurement_api.directory import EmployeeSearch, EmsEmployee
from procurement_api.errors import AppError

#: An NTLM handshake left half-way is dropped after this long.
PENDING_TTL_SECONDS = 60.0


class ServerContext(Protocol):
    """What the login uses of a pyspnego server context."""

    complete: bool

    @property
    def client_principal(self) -> str | None: ...

    def step(self, in_token: bytes | None = None) -> bytes | None: ...


class Directory(Protocol):
    async def dataset(self) -> Any: ...

    async def search(self, criteria: EmployeeSearch) -> list[EmsEmployee]: ...


def _negotiate_context() -> ServerContext:
    return spnego.server(protocol="negotiate")  # type: ignore[return-value]


@dataclass
class WindowsStep:
    """One round: the token to send back, and the account once the handshake is complete."""

    out_token: bytes | None
    account: str | None = None


def _fail(code: str, detail: str, status: int = 401) -> AppError:
    return AppError(detail, code=code, status_code=status)


def parse_token(authorization: str) -> bytes | None:
    """The token of ``Authorization: Negotiate <base64>``, or None when there is none."""
    scheme, _, value = authorization.partition(" ")
    if scheme.lower() not in ("negotiate", "ntlm") or not value.strip():
        return None
    try:
        return base64.b64decode(value.strip(), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise _fail("WINDOWS_AUTH_FAILED", "The Windows login token is not valid base64.") from exc


def login_name(principal: str, domains: tuple[str, ...]) -> str:
    """``CORP\\name`` or ``name@corp.example`` -> ``name``, when the domain is allowed."""
    if "\\" in principal:
        domain, name = principal.split("\\", 1)
    elif "@" in principal:
        name, domain = principal.split("@", 1)
        domain = domain.split(".", 1)[0]
    else:
        domain, name = "", principal
    if domain.lower() not in domains:
        raise _fail("WINDOWS_DOMAIN_NOT_ALLOWED",
                    f"The Windows account {principal} is not of an allowed domain.", 403)
    return name.strip().lower()


class WindowsAuthenticator:
    """Negotiate handshakes in progress, one per browser connection. Blocking: SSPI calls."""

    def __init__(
        self,
        domains: tuple[str, ...],
        context_factory: Callable[[], ServerContext] = _negotiate_context,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.domains = domains
        self._new_context = context_factory
        self._clock = clock
        self._pending: dict[str, tuple[ServerContext, float]] = {}

    def step(self, connection: str, token: bytes) -> WindowsStep:
        """Feed the browser's token; a NTLM handshake goes on over the same connection."""
        now = self._clock()
        self._pending = {k: v for k, v in self._pending.items() if now - v[1] < PENDING_TTL_SECONDS}
        context, _ = self._pending.pop(connection, (None, now))
        if context is None:
            context = self._new_context()
        try:
            out = context.step(token)
        except (SpnegoError, OSError) as exc:  # wrong password, unknown account, no domain
            raise _fail("WINDOWS_AUTH_FAILED",
                        f"Windows refused the login: {type(exc).__name__}.") from exc
        if not context.complete:
            self._pending[connection] = (context, now)
            return WindowsStep(out)
        principal = context.client_principal or ""
        if not principal:
            raise _fail("WINDOWS_AUTH_FAILED", "Windows gave no account name.")
        return WindowsStep(out, login_name(principal, self.domains))


def _pick(employees: list[EmsEmployee], login: str) -> EmsEmployee | None:
    found = [e for e in employees if e.sso_id == login]
    active = [e for e in found if e.enabled_flag.upper() != "N"] or found
    return active[0] if len(active) == 1 else None


async def employee_of(directory: Directory, login: str) -> EmsUser:
    """The EMS profile of a login name: the directory dataset first, else an EMS search."""
    employee = _pick((await directory.dataset()).employees, login)
    if employee is None:
        employee = _pick(await directory.search(EmployeeSearch(email=login)), login)
    if employee is None:
        raise _fail("WINDOWS_USER_NOT_IN_EMS",
                    f"No single EMS employee has the e-mail {login}@…: ask an admin to check "
                    "the EMS directory.", 403)
    return EmsUser(
        sso_id=login,
        user_id=employee.ems_user_id,
        employee_number=employee.employee_no,
        employee_name=employee.name,
        department_code=employee.department_code,
        department_name=employee.department,
        organization_id="",
    )
