"""Capture real EMS answers through ops-workflow and keep them as simulator scenarios (YAML).

Two steps (``ems-sim samples --help``):

1. ``ems-sim samples workflow`` writes ``ops-workflow/workflows/ems-sample-capture.yml`` from the
   API catalog: one ``call`` step per *read* API of ``catalog/apis``, chosen by the run input
   ``api``. ops-workflow keeps its rules: the EMS login, the allow-list of operations, the rate
   limits. APIs that write or have side effects (``WRITE_APIS``) are never part of it.
2. ``ems-sim samples collect plan.yaml`` runs that workflow on ops-workflow once per request of
   the plan, anonymizes the datasets EMS answered and writes one scenario per request to
   ``catalog/scenarios/<api_id>.sample.<name>.yaml``. The simulator answers the same request
   (``match``: the first row of the request dataset) with that data.

Anonymization (``anonymize``) runs before anything is written: people's names, e-mails, phone
numbers, employee and login ids become stable placeholders ("Person 0001", "user0001@example.com");
URLs lose their host, IP addresses become 0.0.0.0. A plan can name more columns to hide
(``anonymize_columns``) or columns to keep (``keep_columns``). ``check_clean`` reports what still
looks like an e-mail, IP or URL host, and ``collect`` refuses to write a scenario that fails it.
"""

from __future__ import annotations

import hashlib
import re
import time
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import yaml

WORKFLOW_NAME = "ems-sample-capture"
SESSION = {"_ems_userId": "@session.user_id", "_ems_organizationId": "@session.organization_id"}
# Default values of other request parameters: the logged-in user's.
PARAM_DEFAULTS = {"organizationId": "@session.organization_id", "userId": "@session.user_id"}
# APIs that change EMS or count something (log, sequence, RFQ, save): never captured.
WRITE_APIS = frozenset({
    "common.login.login",
    "common.seq.ret_request_master_id",
    "spare_parts.rfq.create_insert",
    "spare_parts.review.save",
    "work_orders.materials.save_init",
})

# Column names (lower case, contained) that hold people's data, by placeholder kind.
_PERSON_COLUMNS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("email", ("email", "mail")),
    ("phone", ("phone", "tel", "mobile", "fax")),
    ("id", ("employeeno", "employeenumber", "empno", "empid", "userid", "ssoid", "loginid", "personid")),
    ("name", ("employeename", "username", "empname", "personname", "requestor", "requester", "createdby",
              "lastupdatedby", "updatedby", "approver", "creator", "inspector", "manager", "buyername",
              "chargename", "ownername", "korname", "engname")),
)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")
_IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_URL = re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s\"'<>]+", re.IGNORECASE)
SAFE_HOST = "example.invalid"


# ------------------------------------------------------------------ catalog

@dataclass(frozen=True)
class ApiDef:
    id: str
    path: str
    params: tuple[str, ...]
    request_datasets: tuple[str, ...]
    #: response dataset name -> schema id
    response_datasets: dict[str, str]


def load_apis(catalog_dir: Path) -> dict[str, ApiDef]:
    apis: dict[str, ApiDef] = {}
    for path in sorted((catalog_dir / "apis").glob("*.yaml")):
        d = yaml.safe_load(path.read_text(encoding="utf-8"))
        req, res = d.get("request") or {}, d.get("response") or {}
        apis[d["id"]] = ApiDef(
            id=d["id"],
            path=d["endpoint"]["path"],
            params=tuple(req.get("params") or ()),
            request_datasets=tuple(x["name"] for x in req.get("datasets") or ()),
            response_datasets={x["name"]: x.get("schema", "") for x in res.get("datasets") or ()},
        )
    return apis


def load_schema_columns(catalog_dir: Path) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for path in (catalog_dir / "datasets").glob("*.yaml"):
        d = yaml.safe_load(path.read_text(encoding="utf-8"))
        out[d["id"]] = [c["name"] for c in d.get("columns") or ()]
    return out


def readable(apis: dict[str, ApiDef]) -> list[ApiDef]:
    return [a for a in apis.values() if a.id not in WRITE_APIS]


def step_id(api_id: str) -> str:
    return "call_" + re.sub(r"[^a-z0-9]+", "_", api_id.lower()).strip("_")


# ------------------------------------------------------------------ workflow

def build_workflow(apis: dict[str, ApiDef]) -> dict[str, Any]:
    """The capture workflow: one call step per read API, run when ``inputs.api`` names it."""
    chosen = readable(apis)
    steps: list[dict[str, Any]] = []
    for api in chosen:
        params: dict[str, Any] = {}
        for p in api.params:
            if p in SESSION:
                params[p] = SESSION[p]
            elif p == "_ems_language":
                params[p] = "${inputs.language}"
            else:
                params[p] = f"${{inputs.params.{p}}}"
        call: dict[str, Any] = {"connector": "ems", "operation": api.id, "params": params}
        if api.request_datasets:
            call["in_datasets"] = "${inputs.in_datasets}"
        if api.response_datasets:
            call["out_datasets"] = list(api.response_datasets)
        steps.append({"id": step_id(api.id), "type": "call", "if": f"inputs['api'] == '{api.id}'", "with": call})
    return {
        "version": "1.0",
        "name": WORKFLOW_NAME,
        "description": (
            "Capture one EMS answer for the simulator's sample scenarios (ems-sim samples collect). "
            "Generated by `ems-sim samples workflow` from ems-simulation/catalog/apis: read APIs only. "
            "Do not edit by hand."
        ),
        "connectors": {
            "ems": {
                "type": "nexacro",
                "base_url": "${EMS_BASE_URL:-http://127.0.0.1:9000}",
                "format": "xml",
                "follow_redirects": True,
                "auth": {"type": "ems"},
                "allowed_services": [a.id for a in chosen],
                "limits": {"max_concurrent": 1, "min_interval": "1s"},
            }
        },
        "trigger": {"type": "manual"},
        "inputs": {
            "api": {"type": "string", "required": True, "description": "API id of ems-simulation/catalog/apis"},
            "in_datasets": {"type": "object", "default": {}, "description": "Request datasets: name -> rows"},
            "params": {"type": "object", "default": {}, "description": "Other request parameters"},
            "language": {"type": "string", "default": "EN"},
        },
        "defaults": {"timeout": "60s", "retry": {"max_attempts": 2, "backoff": "exponential", "delay": "2s",
                                                 "on": ["timeout", "network"]}},
        "steps": steps,
    }


def workflow_yaml(apis: dict[str, ApiDef]) -> str:
    header = "# Generated by `ems-sim samples workflow` (ems-simulation/src/ems_sim/sample_capture.py).\n"
    return header + yaml.safe_dump(build_workflow(apis), sort_keys=False, allow_unicode=True, width=110)


# ------------------------------------------------------------------ plan

@dataclass
class SampleRequest:
    name: str
    api: str
    in_datasets: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    params: dict[str, Any] = field(default_factory=dict)
    language: str = "EN"
    #: Request columns the scenario matches on; default: every non-session, non-empty value of the
    #: first row of the first request dataset.
    match: list[str] | None = None
    priority: int = 50


@dataclass
class Plan:
    requests: list[SampleRequest]
    anonymize_columns: list[str] = field(default_factory=list)
    keep_columns: list[str] = field(default_factory=list)


def load_plan(path: Path) -> Plan:
    d = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    reqs = []
    for r in d.get("requests") or []:
        if not re.fullmatch(r"[A-Za-z0-9_-]+", str(r.get("name", ""))):
            raise ValueError(f"Request name '{r.get('name')}': letters, digits, _ and - only.")
        reqs.append(SampleRequest(
            name=r["name"], api=r["api"], in_datasets=r.get("in_datasets") or {}, params=r.get("params") or {},
            language=r.get("language", "EN"), match=r.get("match"), priority=int(r.get("priority", 50)),
        ))
    return Plan(reqs, list(d.get("anonymize_columns") or []), list(d.get("keep_columns") or []))


def run_inputs(req: SampleRequest, api: ApiDef) -> dict[str, Any]:
    """Inputs of one capture run: every declared parameter gets a value (default: the user's)."""
    params = {p: req.params.get(p, PARAM_DEFAULTS.get(p, "")) for p in api.params
              if p not in SESSION and p != "_ems_language"}
    return {"api": api.id, "in_datasets": req.in_datasets, "params": params, "language": req.language}


def match_of(req: SampleRequest, api: ApiDef) -> dict[str, Any]:
    if not api.request_datasets:
        return {}
    ds = api.request_datasets[0]
    row = (req.in_datasets.get(ds) or [{}])[0]
    fields = req.match if req.match is not None else [
        k for k, v in row.items() if v not in (None, "") and not str(v).startswith("@session.")
    ]
    wanted = {k: str(row.get(k, "")) for k in fields}
    return {"datasets": {ds: wanted}} if wanted else {}


# ------------------------------------------------------------------ anonymization

def _kind(column: str, extra: set[str], keep: set[str]) -> str | None:
    low = column.lower()
    if low in keep:
        return None
    if low in extra:
        return "name"
    for kind, needles in _PERSON_COLUMNS:
        if any(n in low for n in needles):
            return kind
    return None


class Anonymizer:
    """Stable placeholders: the same real value gets the same placeholder in every scenario."""

    def __init__(self, anonymize_columns: list[str] | None = None, keep_columns: list[str] | None = None) -> None:
        self.extra = {c.lower() for c in anonymize_columns or ()}
        self.keep = {c.lower() for c in keep_columns or ()}
        self._seen: dict[tuple[str, str], str] = {}
        self._counts: dict[str, int] = {}

    def _placeholder(self, kind: str, value: str) -> str:
        key = (kind, hashlib.sha256(value.encode("utf-8")).hexdigest())
        if key not in self._seen:
            n = self._counts.get(kind, 0) + 1
            self._counts[kind] = n
            self._seen[key] = {
                "email": f"user{n:04d}@example.com",
                "phone": f"000-0000-{n:04d}",
                "id": f"SAMPLE{n:04d}",
                "name": f"Person {n:04d}",
            }[kind]
        return self._seen[key]

    def value(self, column: str, value: Any) -> Any:
        if value in (None, "") or not isinstance(value, str):
            return value
        kind = _kind(column, self.extra, self.keep)
        if kind:
            return self._placeholder(kind, value)
        if self.keep and column.lower() in self.keep:
            return value
        return scrub_text(value, self)

    def rows(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [{k: self.value(k, v) for k, v in row.items()} for row in rows]


def _safe_url(m: re.Match[str]) -> str:
    try:
        parts = urlsplit(m.group(0))
        return urlunsplit((parts.scheme, SAFE_HOST, parts.path, "", ""))
    except ValueError:
        return f"http://{SAFE_HOST}/"


def scrub_text(text: str, anon: Anonymizer | None = None) -> str:
    text = _URL.sub(_safe_url, text)
    text = _EMAIL.sub(lambda m: anon._placeholder("email", m.group(0)) if anon else "user@example.com", text)
    return _IPV4.sub("0.0.0.0", text)


def _strings_of(v: Any) -> Iterator[str]:
    """Every string inside nested dicts and lists."""
    if isinstance(v, dict):
        for x in v.values():
            yield from _strings_of(x)
    elif isinstance(v, list):
        for x in v:
            yield from _strings_of(x)
    elif isinstance(v, str):
        yield v


def _leaks_in(text: str) -> list[str]:
    found = [m.group(0) for m in _EMAIL.finditer(text) if not m.group(0).endswith("@example.com")]
    found.extend(m.group(0) for m in _IPV4.finditer(text) if m.group(0) != "0.0.0.0")
    for m in _URL.finditer(text):
        host = urlsplit(m.group(0)).hostname or ""
        if host and host != SAFE_HOST:
            found.append(m.group(0))
    return found


def check_clean(obj: Any) -> list[str]:
    """What still looks like an e-mail, an IP address or a URL host other than the safe one."""
    return [leak for text in _strings_of(obj) for leak in _leaks_in(text)]


# ------------------------------------------------------------------ scenario

def build_scenario(
    req: SampleRequest, api: ApiDef, datasets: dict[str, list[dict[str, Any]]],
    schema_columns: dict[str, list[str]], anon: Anonymizer, captured_at: str,
) -> dict[str, Any]:
    out_ds: dict[str, Any] = {}
    for name in api.response_datasets or datasets:
        rows = anon.rows([r for r in datasets.get(name) or [] if isinstance(r, dict)])
        cols = list(schema_columns.get(api.response_datasets.get(name, ""), []))
        for r in rows:
            cols += [k for k in r if k not in cols]
        out_ds[name] = {"cols": cols, "count": len(rows), "rows": [[r.get(c, "") for c in cols] for r in rows]}
    match = match_of(req, api)
    return {
        "id": f"{api.id}.sample.{req.name}",
        "api_id": api.id,
        "enabled": True,
        "priority": req.priority,
        "source": f"EMS via ops-workflow {WORKFLOW_NAME}, captured {captured_at}, anonymized",
        "match": {"datasets": {k: {f: anon.value(f, v) for f, v in m.items()} for k, m in match["datasets"].items()}}
        if match else {"params": {"_scenario": f"sample.{req.name}"}},
        "response": {"params": {"errorCode": "1", "errorMsg": ""}, "datasets": out_ds},
    }


def scenario_yaml(scenario: dict[str, Any]) -> str:
    return yaml.safe_dump(scenario, sort_keys=False, allow_unicode=True, width=120)


# ------------------------------------------------------------------ collect

class CaptureError(RuntimeError):
    pass


def datasets_of_run(steps: list[dict[str, Any]], api_id: str) -> dict[str, list[dict[str, Any]]]:
    sid = step_id(api_id)
    for s in steps:
        if s.get("step_id") == sid:
            if s.get("status") != "success":
                raise CaptureError(f"{api_id}: step {sid} {s.get('status')}: {s.get('error')}")
            out = s.get("outputs")
            if not isinstance(out, dict):
                raise CaptureError(f"{api_id}: step {sid} returned no datasets.")
            return out
    raise CaptureError(f"{api_id}: step {sid} not in the run (is the workflow up to date?).")


def capture(client: Any, req: SampleRequest, api: ApiDef, timeout_s: float = 180) -> dict[str, list[dict[str, Any]]]:
    """Run the capture workflow for one request (``client``: an httpx.Client on ops-workflow)."""
    res = client.post(f"/api/v1/workflows/{WORKFLOW_NAME}/runs", json={"inputs": run_inputs(req, api)},
                      params={"wait": "60"})
    res.raise_for_status()
    run_id = res.json().get("run_id") or res.json().get("id")
    deadline = time.monotonic() + timeout_s
    while True:
        run = client.get(f"/api/v1/runs/{run_id}")
        run.raise_for_status()
        status = run.json().get("status")
        if status in ("success", "failed", "cancelled", "partial"):
            break
        if time.monotonic() > deadline:
            raise CaptureError(f"{req.name}: run {run_id} still {status} after {timeout_s:.0f}s.")
        time.sleep(1.0)
    steps = client.get(f"/api/v1/runs/{run_id}/steps")
    steps.raise_for_status()
    return datasets_of_run(steps.json(), api.id)


def collect(
    plan: Plan, catalog_dir: Path, client: Any, out_dir: Path | None = None, dry_run: bool = False,
) -> list[tuple[str, str]]:
    """Capture every request of the plan; (request name, written path or error) per request."""
    apis, columns = load_apis(catalog_dir), load_schema_columns(catalog_dir)
    out_dir = out_dir or catalog_dir / "scenarios"
    anon = Anonymizer(plan.anonymize_columns, plan.keep_columns)
    stamp = datetime.now(UTC).strftime("%Y-%m-%d")
    results: list[tuple[str, str]] = []
    for req in plan.requests:
        api = apis.get(req.api)
        if api is None or api.id in WRITE_APIS:
            results.append((req.name, f"skipped: '{req.api}' is not a read API of the catalog"))
            continue
        try:
            scenario = build_scenario(req, api, capture(client, req, api), columns, anon, stamp)
        except Exception as exc:  # one failed request does not stop the others
            results.append((req.name, f"failed: {exc}"))
            continue
        leftovers = check_clean(scenario)
        if leftovers:
            results.append((req.name, f"not written: still holds {', '.join(sorted(set(leftovers))[:5])}"))
            continue
        path = out_dir / f"{scenario['id']}.yaml"
        if not dry_run:
            path.write_text(scenario_yaml(scenario), encoding="utf-8")
        results.append((req.name, str(path)))
    return results
