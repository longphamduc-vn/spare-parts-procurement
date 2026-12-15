"""Names of the company systems' pages, services and form fields (EMS, SSO, FDM, webmail).

They are kept out of the code: a local YAML file named by ``EMS_ENDPOINTS_FILE``, never committed
(``ems-endpoints.example.yaml`` shows its shape). Without it the neutral names below apply: those
are what ems-simulation serves, so tests and the simulation need no file.

EMS services are called by a logical name, the ems-simulation API id (``common.popup.retrieve_item``).
With no file, or a name the file does not list, the path is ``/ems/<name with dots as slashes>.do``.
"""

from __future__ import annotations

import copy
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

ENV = "EMS_ENDPOINTS_FILE"
# The repository root when ems-auth is installed from the checkout (`pip install -e`, as run.ps1 does).
REPO_ROOT = Path(__file__).resolve().parents[4]

# The neutral names, as ems-simulation serves them.
DEFAULTS: dict[str, Any] = {
    "ems": {
        "start_page": "/ems/start",
        "login_id_field": "ssoId",
        # Where the start page hands the (encrypted) login id to the Nexacro app.
        "login_id_source": r'page:/ems/start|addVariable\(\s*"gv_SsoId"\s*,\s*"([0-9A-Fa-f]{16,})"',
        "login_service": "common.login.login",
        # The company's sites (price-by-site columns are usd<site>), the user's own one, and the
        # organization id the EMS screens send.
        "sites": ["S01", "S02", "S03", "S04", "S05", "S06"],
        "own_site": "S05",
        "organization_id": "20001",
        "services": {},
        # Services of the EMS app's own start-up, skipped when importing a browser trace.
        "trace_skip": [],
    },
    "sso": {
        "exchange_path": "/sso/exchange",
        "login_page_mark": "sso-login.form",
        "edms_start_page": "/edms/main",
        # What the local SSO agent is asked for ({sso_host}: EDMS_SSO_HOST without its scheme).
        "agent_target": "sso://{sso_host}/GETTOKEN",
        "agent_query": "?apiroot=/sso&protocol=http",
    },
    "fdm": {
        "detail_path": "/fdm/drawing/detail",
        "site": "S1",
        "fab": "10001",
        # The drawing search form ({site} {fab} {qcode} are filled in), the list in its JSON answer,
        # the keys of a row, and the query of the detail page.
        "search_form": {"site": "{site}", "fab": "{fab}", "qcode": "{qcode}", "version": "latest"},
        "result_list": "drawings",
        "result_keys": {"number": "no", "id": "id", "fab": "fab", "folder": "folder", "file": "file", "type": "type"},
        "detail_params": {"id": "id", "fab": "fab", "folder": "folder"},
        "detail_extra": {},
    },
    "mail": {
        "gate_marks": ["mail-gate", "frm-mail-logon"],
        "gate_form_id": "frm-mail-logon",
        "portal_user_field": "userId",
        "write_upload_folder_field": "uploadFolder",
        "write_upload_path_field": "uploadPath",
        "send_form": {
            "to": "{recipients}",
            "subject": "{subject}",
            "body": "{html}",
            "uploadFolder": "{upload_folder}",
            "uploadPath": "{upload_path}",
        },
        "recipient_list": "<Recipients>{users}</Recipients>",
        "recipient": "<Recipient kind=\"{kind}\" seq=\"{seq}\"><Id>{user_id}</Id><Name>{name}</Name>"
                     "<Email>{email}</Email></Recipient>",
        "recipient_kinds": {"to": "to", "cc": "cc"},
        # The send's answer: group 1 of the pattern is the result, a sent mail's starts with ok_prefix.
        "result_pattern": r"<result>(.*?)</result>",
        "ok_prefix": "OK",
    },
}


class EndpointMapError(RuntimeError):
    """The endpoint map file is missing or not a mapping."""


def _merge(base: dict[str, Any], over: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(base)
    for key, value in over.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict) and key not in ("send_form", "services"):
            out[key] = _merge(out[key], value)
        else:
            out[key] = value
    return out


def resolve_file(path: str) -> Path:
    """A relative path is read from the repository root, so the same env file works on every machine."""
    file = Path(path)
    if file.is_absolute():
        return file
    from_root = REPO_ROOT / file
    return from_root if from_root.is_file() else file


@lru_cache(maxsize=1)
def endpoint_map() -> dict[str, Any]:
    """The neutral names, overridden by the file of ``EMS_ENDPOINTS_FILE`` when it is set."""
    path = (os.getenv(ENV) or "").strip()
    if not path:
        return copy.deepcopy(DEFAULTS)
    file = resolve_file(path)
    if not file.is_file():
        raise EndpointMapError(f"{ENV} points at {path}, which is not a file.")
    data = yaml.safe_load(file.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise EndpointMapError(f"{path} must hold a mapping (ems, sso, fdm, mail).")
    return _merge(DEFAULTS, data)


def reload() -> None:
    """Read the file again (tests that change ``EMS_ENDPOINTS_FILE``)."""
    endpoint_map.cache_clear()


def section(name: str) -> dict[str, Any]:
    """One part of the map: ``ems``, ``sso``, ``fdm`` or ``mail``."""
    part: dict[str, Any] = endpoint_map()[name]
    return part


def default_service_path(name: str) -> str:
    """The neutral path of a logical EMS service name."""
    return f"/ems/{name.replace('.', '/')}.do"


def ems_service_path(name: str) -> str:
    """Path of an EMS service: a logical name through the map; a path or a URL as it is."""
    if name.startswith("/") or "://" in name:
        return name
    return str(section("ems")["services"].get(name) or default_service_path(name))
