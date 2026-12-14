"""SSO / EMS login shared by procurement-api and ops-workflow.

* ``SsoClient``: local SSO agent -> token -> WebSEAL cookies -> ssoId (``sso``).
* ``ems_login``: ssoId -> EMS profile with its login service (``ems``).
* ``endpoints``: the systems' page, service and form names, from the local map file.
* ``EmsSession``: one reused EMS session for a service (single login, backoff) (``session``).
* ``calls.set_recorder``: plug in the service's call log (one record per outside call).

Blocking (requests, websocket-client): call from a worker thread. See
docs/ems-access-plan.md for the rules on how often EMS / SSO may be called.
"""

from ems_auth.config import EmsAuthConfig, default_ssoid_source, simulator_hosts
from ems_auth.ems import EmsUser, ems_login, login_params
from ems_auth.errors import SSO_LOGIN_REQUIRED_CODES, LoginError
from ems_auth.session import EmsSession, EmsSessionState, sso_login
from ems_auth.sso import SsoClient, SsoResult, StepTrace, parse_ssoid_source

__all__ = [
    "SSO_LOGIN_REQUIRED_CODES",
    "EmsAuthConfig",
    "EmsSession",
    "EmsSessionState",
    "EmsUser",
    "LoginError",
    "SsoClient",
    "SsoResult",
    "StepTrace",
    "default_ssoid_source",
    "ems_login",
    "login_params",
    "parse_ssoid_source",
    "simulator_hosts",
    "sso_login",
]
