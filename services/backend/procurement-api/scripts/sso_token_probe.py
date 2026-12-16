"""TEMPORARY: why does the SSO server refuse (403) a token the browser got from the agent?

Run on the machine of procurement-api, from services/backend/procurement-api:
    .venv/Scripts/python scripts/sso_token_probe.py http://<server>:5173
(the argument: the address users open procurement-web with; it is the Origin the browser sends).
Prints status codes only, never a token or a cookie value.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import websocket
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient

ROOT = Path(__file__).resolve().parents[4]


def load_env() -> None:
    for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip() and not key.startswith("#"):
            os.environ.setdefault(key.strip(), value.strip())


def agent_token(sso: SsoClient, origin: str) -> str:
    ws = websocket.create_connection(sso.s.sso_agent_url, header={"Origin": origin}, timeout=10)
    try:
        ws.send(sso.agent_request())
        return str(ws.recv() or "").strip()
    finally:
        ws.close()


def attempt(label: str, sso: SsoClient, token: str | None) -> None:
    if token is not None and (not token or token.upper() == "LOGOUT"):
        print(f"{label}: agent gave no token ({token or 'empty'})")
        return
    try:
        result = sso.login(token=token)
        print(f"{label}: OK (ssoId {len(result.sso_id)} chars)")
    except LoginError as exc:
        print(f"{label}: {exc.code} - {exc.detail}")


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    web_origin = sys.argv[1].rstrip("/")
    load_env()
    os.chdir(ROOT)  # EMS_ENDPOINTS_FILE is relative to the repository
    from procurement_api.settings import load_settings

    sso = SsoClient(load_settings().auth)
    print(f"agent {sso.s.sso_agent_url}; EMS origin {sso.agent_origin()}; web origin {web_origin}\n")
    attempt("1. agent asked after the start page, EMS origin (diagnose)", sso, None)
    attempt("2. token first, EMS origin", sso, agent_token(sso, sso.agent_origin()))
    attempt("3. token first, web origin (what the browser does)", sso, agent_token(sso, web_origin))


if __name__ == "__main__":
    main()
