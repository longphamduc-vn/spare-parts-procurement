"""Import a browser capture of EMS (``nexacro_api_*.yaml``) into the simulator catalog.

The capture lists every Nexacro call the browser made: method, url, request params and datasets,
response params and datasets (``cols`` / ``count`` / ``rows``, the catalog's own shape). For each
successful Nexacro call (a path with the suffix of the endpoint map's EMS services):

* an API the catalog does not know yet gets ``catalog/apis/imported.<screen>.<call>.yaml``
  (execution ``fixture``), its dataset schemas and a fixture with the captured answer, so the
  simulator answers it at all;
* every call whose first request row holds a value gets a scenario
  ``catalog/scenarios/<api_id>.sample.<name>.yaml`` that answers the same request (same values in
  the first row of the first request dataset) with the captured response.

Calls that write or log (``WRITE_APIS``, login, start/end logs) are skipped. Data is kept as
captured (owner's choice, 2026-12-12); ``anonymize=True`` runs the samples anonymizer first.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml

from ems_sim.endpoint_map import RealPaths, load_real_paths, neutral_path
from ems_sim.sample_capture import WRITE_APIS, Anonymizer, load_apis, scenario_yaml

# Not imported: login, and the EMS screen's own calls (logs, grid layouts, buttons, menus, board,
# home counters), which carry no business data: ``ems.trace_skip`` of the endpoint map, plus login.
LOGIN_API = "common.login.login"
SESSION_PARAMS = frozenset({"_ems_userId", "_ems_organizationId", "_ems_language"})


@dataclass
class TraceCall:
    index: int
    path: str
    params: dict[str, Any]
    #: dataset name -> {"cols": [...], "rows": [[...]]}
    request: dict[str, dict[str, Any]]
    response_params: dict[str, Any]
    response: dict[str, dict[str, Any]]


def _dataset(raw: Any) -> dict[str, Any]:
    raw = raw if isinstance(raw, dict) else {}
    cols = [str(c) for c in raw.get("cols") or []]
    rows = [["" if v is None else str(v) for v in r] for r in raw.get("rows") or [] if isinstance(r, list)]
    return {"cols": cols, "count": len(rows), "rows": rows}


def load_trace(path: Path, suffix: str = ".do") -> list[TraceCall]:
    """The successful Nexacro calls (paths ending with ``suffix``) of a capture, in order."""
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    out: list[TraceCall] = []
    for i, e in enumerate(data.get("apis") or [], start=1):
        if not isinstance(e, dict) or int(e.get("status") or 0) != 200:
            continue
        p = urlsplit(str(e.get("url", ""))).path
        if not p.endswith(suffix):
            continue
        req, res = e.get("request") or {}, e.get("response") or {}
        out.append(TraceCall(
            index=int(e.get("index") or i),
            path=p,
            params={k: "" if v is None else str(v) for k, v in (req.get("params") or {}).items()},
            request={k: _dataset(v) for k, v in (req.get("datasets") or {}).items()},
            response_params={k: "" if v is None else str(v) for k, v in (res.get("params") or {}).items()},
            response={k: _dataset(v) for k, v in (res.get("datasets") or {}).items()},
        ))
    return out


def api_id_for(path: str) -> str:
    """Id of a captured service the catalog lacks: ``/a/b/listOpenOrders.x`` -> ``imported.list_open_orders``."""
    call = re.sub(r"\.\w+$", "", [p for p in path.split("/") if p][-1])
    snake = re.sub(r"(?<=[a-z0-9])([A-Z])", r"_\1", call).lower()
    return f"imported.{re.sub(r'[^a-z0-9]+', '_', snake)}"


def first_row(ds: dict[str, Any]) -> dict[str, str]:
    rows = ds.get("rows") or []
    return dict(zip(ds.get("cols") or [], rows[0], strict=False)) if rows else {}


def match_of(call: TraceCall) -> dict[str, Any]:
    """Same first-row values of the first request dataset (session ids left out)."""
    for name, ds in call.request.items():
        row = {k: v for k, v in first_row(ds).items() if v != "" and k not in ("userId", "organizationId")}
        if row:
            return {"datasets": {name: row}}
    return {}


def _anon_dataset(ds: dict[str, Any], anon: Anonymizer | None) -> dict[str, Any]:
    if anon is None:
        return ds
    cols = ds["cols"]
    rows = anon.rows([dict(zip(cols, r, strict=False)) for r in ds["rows"]])
    return {"cols": cols, "count": len(rows), "rows": [[r.get(c, "") for c in cols] for r in rows]}


def _new_api(api_id: str, call: TraceCall) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    def ref(ds: str) -> dict[str, str]:
        return {"name": ds, "schema": f"{api_id}.{ds}.schema"}

    api = {
        "id": api_id,
        "name": f"{call.path.rsplit('/', 1)[-1]} (imported from a browser capture)",
        "domain": "imported",
        "version": "1.0.0",
        "enabled": True,
        "endpoint": {"method": "POST", "path": neutral_path(api_id)},
        "request": {"params": sorted(call.params), "datasets": [ref(d) for d in call.request]},
        "execution": {"type": "fixture", "fixture_id": f"fixture.{api_id}"},
        "response": {"params": ["errorCode", "errorMsg"], "datasets": [ref(d) for d in call.response]},
    }
    schemas = [
        {"id": f"{api_id}.{name}.schema", "name": f"{name} Dataset Schema", "version": "1.0.0",
         "columns": [{"name": c, "type": "string"} for c in ds["cols"]]}
        for name, ds in [*call.request.items(), *call.response.items()]
    ]
    return api, schemas


def _put_new_api(
    put: Callable[[Path, str], None], catalog_dir: Path, api_id: str, call: TraceCall, response: dict[str, Any],
) -> None:
    """The API definition, its dataset schemas and its fixture, for a path the catalog lacks."""
    api, schemas = _new_api(api_id, call)
    put(catalog_dir / "apis" / f"{api_id}.yaml", yaml.safe_dump(api, sort_keys=False, allow_unicode=True))
    for s in schemas:
        put(catalog_dir / "datasets" / f"{s['id']}.yaml", yaml.safe_dump(s, sort_keys=False, allow_unicode=True))
    fixture = {"id": f"fixture.{api_id}", "api_id": api_id, "match": {}, "response": response}
    put(catalog_dir / "fixtures" / f"{api_id}.json", json.dumps(fixture, ensure_ascii=False, indent=2))


def import_trace(
    trace: Path, catalog_dir: Path, *, name: str = "trace", anonymize: bool = False, dry_run: bool = False,
    real: RealPaths | None = None,
) -> list[str]:
    """Write the catalog files of a capture; the paths written (or that would be).

    ``real`` (default: the endpoint map file) names the real paths of the capture."""
    real = real if real is not None else load_real_paths()
    if not re.fullmatch(r"[A-Za-z0-9_-]+", name):
        raise ValueError("name: letters, digits, _ and - only")
    anon = Anonymizer() if anonymize else None
    by_path = {a.path: a.id for a in load_apis(catalog_dir).values()} | real.by_path
    written: list[str] = []
    seen: set[str] = set()

    def put(path: Path, text: str) -> None:
        if not dry_run:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        written.append(str(path))

    for call in load_trace(trace, real.suffix):
        if call.path in real.skip:
            continue
        api_id = by_path.get(call.path)
        if api_id in WRITE_APIS or api_id == LOGIN_API:
            continue
        response = {k: _anon_dataset(v, anon) for k, v in call.response.items()}
        res_params = {"errorCode": call.response_params.get("errorCode", "1"),
                      "errorMsg": call.response_params.get("errorMsg", "")}
        if api_id is None:
            api_id = api_id_for(call.path)
            by_path[call.path] = api_id
            _put_new_api(put, catalog_dir, api_id, call, {"params": res_params, "datasets": response})
        match = match_of(call)
        key = api_id + json.dumps(match, sort_keys=True, ensure_ascii=False)
        if not match or key in seen:
            continue
        seen.add(key)
        scenario = {
            "id": f"{api_id}.sample.{name}-{call.index}",
            "api_id": api_id,
            "enabled": True,
            "priority": 50,
            "source": f"browser capture {trace.name}, call {call.index}" + (", anonymized" if anon else ""),
            "match": match,
            "response": {"params": res_params, "datasets": response},
        }
        put(catalog_dir / "scenarios" / f"{scenario['id']}.yaml", scenario_yaml(scenario))
    return written
