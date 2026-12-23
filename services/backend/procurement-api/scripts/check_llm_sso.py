"""Check the company LLM sign-in step by step: SSO login, auth page, one question.

With --substitute "MAKER|MODEL|DESCRIPTION" the question is the substitute models one: its answer
text, link count and the models read from it are printed (the answer holds model names only).

Run on the PC that runs procurement-api (its SSO agent signs in), from services/backend/procurement-api:

    .venv\\Scripts\\python.exe scripts\\check_llm_sso.py --env-file .env.real --user <login name>

Reads the repository's .env, then the --env-file on top (as run.ps1 does), and uses
PROCUREMENT_API_LLM_URL / _MODEL / _SSO_LOGIN_URL / _SSO_CHECK_URL and the SSO settings
(EDMS_SSO_HOST, EDMS_WS_AGENT_URL). Prints statuses, cookie names and JSON keys: never cookie
values, tokens or the answer's text.
"""

from __future__ import annotations

import argparse
import os
import re
from dataclasses import replace
from pathlib import Path
from typing import Any

import requests
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient, StepTrace

from procurement_api import substitute_models
from procurement_api.llm_sso import wants_login
from procurement_api.settings import load_settings

ROOT = Path(__file__).resolve().parents[4]
_LINE = re.compile(r"^(?P<key>[A-Za-z_][A-Za-z0-9_]*)=(?P<val>.*)$")
#: Cookie of the company's SSO proxy in front of the service: the browser's session has it.
PROXY_COOKIE = "PD-ID"


def load_env(name: str) -> None:
    path = Path(name) if Path(name).is_absolute() else ROOT / name
    if not path.exists():
        raise SystemExit(f"Env file not found: {path}")
    for raw in path.read_text(encoding="utf-8").splitlines():
        match = _LINE.match(raw.strip())
        if match:
            os.environ[match["key"]] = match["val"].strip().strip('"').strip("'")


def shape(resp: requests.Response) -> str:
    """Status, content type and JSON keys (``operation`` with its value: a control field)."""
    try:
        body: Any = resp.json()
    except ValueError:
        return f"HTTP {resp.status_code}, {resp.headers.get('content-type', '-')}, {len(resp.content)} bytes"
    if not isinstance(body, dict):
        return f"HTTP {resp.status_code}, JSON {type(body).__name__}"
    extra = f", operation={body.get('operation')!r}" if "operation" in body else ""
    return f"HTTP {resp.status_code}, keys {sorted(body)}{extra}, asks to log in: {wants_login(body)}"


def print_trace(trace: list[StepTrace]) -> None:
    for t in trace:
        print(f"  {'OK  ' if t.ok else 'FAIL'} {t.step}: HTTP {t.status_code or '-'} {t.detail}".rstrip())
        if t.cookie_names:
            print(f"       cookies: {sorted(t.cookie_names)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--env-file", default=".env.real", help="read on top of .env (default .env.real)")
    parser.add_argument("--user", default="", help="login name sent as user_id in the test question")
    parser.add_argument("--no-question", action="store_true", help="stop after the auth page")
    parser.add_argument("--substitute", default="", help='ask for substitutes of "MAKER|MODEL|DESCRIPTION"')
    args = parser.parse_args()

    load_env(".env")
    load_env(args.env_file)
    llm = load_settings().llm
    print(f"LLM url set: {bool(llm.url)}, model set: {bool(llm.model)}")
    print(f"SSO login page: {llm.sso_login_url or '(not set: PROCUREMENT_API_LLM_SSO_LOGIN_URL)'}")
    print(f"Auth page: {llm.sso_check_url or '(not set: PROCUREMENT_API_LLM_SSO_CHECK_URL)'}")
    if not llm.sso_login_url or llm.sso is None:
        raise SystemExit("Set PROCUREMENT_API_LLM_SSO_LOGIN_URL first.")

    print("\n1. SSO login")
    trace: list[StepTrace] = []
    try:
        session = SsoClient(replace(llm.sso, ssoid_source="")).open_session(llm.sso_login_url, trace)
    except LoginError as exc:
        print_trace(trace)
        raise SystemExit(f"SSO login failed at {exc.step}: {exc.code} {exc.detail}") from None
    print_trace(trace)
    names = sorted(c.name for c in session.cookies)
    print(f"  session cookies: {names}")
    print(f"  {PROXY_COOKIE} present: {PROXY_COOKIE in names}")

    print("\n2. Service page after the login")
    print(f"  GET {llm.sso_login_url}: {shape(session.get(llm.sso_login_url, timeout=llm.timeout_seconds))}")
    if llm.sso_check_url:
        resp = session.get(llm.sso_check_url, headers={"Accept": "application/json"}, timeout=llm.timeout_seconds)
        print(f"  GET {llm.sso_check_url}: {shape(resp)}")

    if args.no_question or not llm.url:
        return
    print("\n3. One question")
    if not args.user:
        print("  (no --user: user_id is empty; pass your login name)")
    message = substitute_question(args.substitute) if args.substitute else "Reply with the word OK."
    payload = {"user_id": args.user, "message": message, "model": llm.model}
    resp = session.post(llm.url, json=payload, timeout=llm.timeout_seconds)
    print(f"  POST {llm.url}: {shape(resp)}")
    if args.substitute:
        print_substitutes(resp)


def substitute_question(spec: str) -> str:
    maker, model, description = ([*spec.split("|", 2), "", ""])[:3]
    part = substitute_models.PartFacts(item_code="CHECK", description=description.strip(),
                                       maker=maker.strip(), model=model.strip())
    return substitute_models.prompt(part)


def print_substitutes(resp: requests.Response) -> None:
    try:
        body: Any = resp.json()
    except ValueError:
        return
    if not isinstance(body, dict) or not isinstance(body.get("answer"), str):
        return
    links = body.get("links")
    print(f"  links: {len(links) if isinstance(links, list) else 0}")
    print("  answer:")
    for line in body["answer"].splitlines():
        print(f"    {line}")
    found = substitute_models.parse_candidates(body["answer"])
    print(f"  models read: {[(c.maker, c.model, c.kind) for c in found] or 'none'}")


if __name__ == "__main__":
    main()
