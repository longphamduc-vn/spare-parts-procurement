"""Demo control page (``/ui``) and the API behind it (``/admin/demo/*``).

For a manual demo: change what the simulated EMS holds (items and stock, work orders, purchase
requests, users), make an API slow or failing, call an API by hand, and start over from the seed.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, or_, select

from ems_sim.builder.response_builder import NexacroResponseBuilder
from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.fdm.routes import count_overrides
from ems_sim.models.entities import (
    Inventory,
    Item,
    PurchaseRequest,
    User,
    WorkOrder,
    WorkOrderHistory,
)
from ems_sim.models.protocol import Dataset, NexacroRequest
from ems_sim.registry.api_registry import ApiRegistry
from ems_sim.registry.scenario_registry import ScenarioRegistry
from ems_sim.server.faults import ALL_APIS, Fault, faults
from ems_sim.sso.state import sso_state

demo_router = APIRouter(tags=["Demo"])
UI_FILE = Path(__file__).parent / "ui.html"
DEFAULT_ORG = "20001"


@demo_router.get("/", include_in_schema=False)
async def root() -> RedirectResponse:
    return RedirectResponse("/ui")


@demo_router.get("/ui", include_in_schema=False)
async def ui() -> HTMLResponse:
    return HTMLResponse(UI_FILE.read_text(encoding="utf-8"))


def _session(request: Request):
    return request.app.state.session_factory()


# --- Overview -------------------------------------------------------------------------------


@demo_router.get("/admin/demo/status")
async def status(request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        counts = {
            name: len((await s.execute(select(model))).scalars().all())
            for name, model in (
                ("items", Item),
                ("work_orders", WorkOrder),
                ("purchase_requests", PurchaseRequest),
                ("users", User),
            )
        }
    scenarios = request.app.state.scenario_registry.list_all()
    return {
        "sso_user": sso_state.user,
        "sso_agent_port": settings.sso_agent_port,
        "apis": len(request.app.state.api_registry.list_all()),
        "apis_in_use": len({a.endpoint.path for a in request.app.state.api_registry.list_all()} & set(workflow_callers())),
        "scenarios": len(scenarios),
        "scenarios_enabled": sum(1 for sc in scenarios if sc.enabled),
        "faults": len(faults),
        "counts": counts,
    }


# --- APIs in use -----------------------------------------------------------------------------

# Workflows that are not callers: the recorded screen trace and the sample capture (every API).
NOT_CALLERS = {"ems-sample-capture.yml"}
# A workflow names an EMS service logically (the API id) or, rarely, by its path.
_OPERATION = re.compile(r"^\s*operation:\s*['\"]?([A-Za-z0-9_./]+)", re.M)


def _as_path(operation: str) -> str:
    """The simulator's path of an operation: an API id becomes ``/ems/<id as folders>.do``."""
    return operation if operation.startswith("/") else f"/ems/{operation.replace('.', '/')}.do"
# Called outside ops-workflow: ems-auth signs people in with common.login.login.
OTHER_CALLERS = {"/ems/common/login/login.do": ["ems-auth (sign-in)"]}


def workflow_callers() -> dict[str, list[str]]:
    """EMS path -> names of the ops-workflow workflows that call it."""
    callers: dict[str, list[str]] = {k: list(v) for k, v in OTHER_CALLERS.items()}
    folder = settings.opsflow_workflows_dir
    if not folder.is_dir():
        return callers
    for f in sorted([*folder.glob("*.yml"), *folder.glob("*.yaml")]):
        if f.name in NOT_CALLERS or f.name.startswith(("_", ".")):
            continue
        text = f.read_text(encoding="utf-8", errors="replace")
        for path in {_as_path(op) for op in _OPERATION.findall(text)}:
            callers.setdefault(path, []).append(f.stem)
    return callers


@demo_router.get("/admin/demo/apis")
async def list_apis(request: Request) -> dict[str, Any]:
    """Every API of the catalog: who calls it, how it answers, and its calls since start."""
    callers = workflow_callers()
    stats = request.app.state.execution_logger.stats
    scenarios = request.app.state.scenario_registry.list_all()
    fixtures = request.app.state.fixture_registry
    apis = []
    for a in sorted(request.app.state.api_registry.list_all(), key=lambda a: a.id):
        sc = [x for x in scenarios if x.api_id == a.id]
        fault = faults.get(a.id) or faults.get(ALL_APIS)
        apis.append({
            "id": a.id,
            "name": a.name,
            "domain": a.domain,
            "method": a.endpoint.method,
            "path": a.endpoint.path,
            "enabled": a.enabled,
            "execution": a.execution.type,
            "handler": a.execution.handler,
            "fixtures": fixtures.count_for(a.id),
            "scenarios": len(sc),
            "scenarios_enabled": sum(1 for x in sc if x.enabled),
            "used_by": callers.get(a.endpoint.path, []),
            "fault": fault.mode if fault else None,
            **stats.get(a.id, {"calls": 0, "failed": 0, "last_at": None, "last_result": None}),
        })
    known = {a["path"] for a in apis}
    missing = [{"path": p, "used_by": c} for p, c in sorted(callers.items()) if p not in known]
    return {
        "count": len(apis),
        "in_use": sum(1 for a in apis if a["used_by"]),
        "workflows_dir_found": settings.opsflow_workflows_dir.is_dir(),
        "apis": apis,
        "missing": missing,
    }


class EnabledIn(BaseModel):
    enabled: bool


@demo_router.put("/admin/demo/apis/{api_id}/enabled")
async def set_api_enabled(api_id: str, body: EnabledIn, request: Request) -> dict[str, Any]:
    """Turn an API off (it answers HTTP 503 'disabled') or back on, until restart."""
    api_def = request.app.state.api_registry.get_by_id(api_id)
    if api_def is None:
        raise HTTPException(404, f"No API '{api_id}'")
    api_def.enabled = body.enabled
    return {"id": api_id, "enabled": api_def.enabled}


# --- Items and stock ------------------------------------------------------------------------

ITEM_FIELDS = ("inventory_item_id", "description", "maker", "model", "uom", "status", "item_type")
STOCK_FIELDS = ("onhand_qty", "available_qty", "target_qty", "safety_qty")


class ItemIn(BaseModel):
    id: str | None = None
    organization_id: str = DEFAULT_ORG
    inventory_item_id: str | None = None
    description: str | None = None
    maker: str | None = None
    model: str | None = None
    uom: str = "EA"
    status: str = "Active"
    item_type: str | None = None
    onhand_qty: float = 0
    available_qty: float = 0
    target_qty: float = 0
    safety_qty: float = 0


def _item_out(it: Item, inv: Inventory | None) -> dict[str, Any]:
    out: dict[str, Any] = {"id": it.id, "organization_id": it.organization_id}
    out.update({f: getattr(it, f) for f in ITEM_FIELDS})
    out.update({f: (getattr(inv, f) if inv else 0) for f in STOCK_FIELDS})
    return out


async def _inventory(s, item_id: str, org: str) -> Inventory | None:
    return (
        await s.execute(
            select(Inventory).where(Inventory.item_id == item_id, Inventory.organization_id == org)
        )
    ).scalars().first()


@demo_router.get("/admin/demo/items")
async def list_items(request: Request, q: str = "") -> dict[str, Any]:
    query = select(Item).order_by(Item.id)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.where(
            or_(Item.id.ilike(like), Item.description.ilike(like), Item.maker.ilike(like))
        )
    async with _session(request) as s:
        items = (await s.execute(query)).scalars().all()
        rows = [_item_out(it, await _inventory(s, it.id, it.organization_id)) for it in items]
    return {"count": len(rows), "items": rows}


@demo_router.put("/admin/demo/items/{item_id}")
async def save_item(item_id: str, body: ItemIn, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        it = await s.get(Item, item_id)
        if it is None:
            it = Item(id=item_id, organization_id=body.organization_id or DEFAULT_ORG)
            s.add(it)
        for f in ITEM_FIELDS:
            setattr(it, f, getattr(body, f))
        inv = await _inventory(s, item_id, it.organization_id)
        if inv is None:
            inv = Inventory(item_id=item_id, organization_id=it.organization_id)
            s.add(inv)
        for f in STOCK_FIELDS:
            setattr(inv, f, getattr(body, f))
        await s.commit()
        return _item_out(it, inv)


@demo_router.delete("/admin/demo/items/{item_id}")
async def delete_item(item_id: str, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        await s.execute(delete(Inventory).where(Inventory.item_id == item_id))
        n = (await s.execute(delete(Item).where(Item.id == item_id))).rowcount
        await s.commit()
    if not n:
        raise HTTPException(404, f"No item '{item_id}'")
    return {"deleted": item_id}


# --- Work orders ----------------------------------------------------------------------------


class WorkOrderIn(BaseModel):
    wip_entity_name: str
    organization_id: str = DEFAULT_ORG
    work_order_type: str = "BM"
    work_order_type_desc: str | None = "Breakdown Maintenance"
    description: str | None = None
    status: str = "Released"


@demo_router.get("/admin/demo/work-orders")
async def list_work_orders(request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        rows = (await s.execute(select(WorkOrder).order_by(WorkOrder.wip_entity_id))).scalars().all()
    return {
        "count": len(rows),
        "work_orders": [
            {
                "wip_entity_id": w.wip_entity_id,
                "wip_entity_name": w.wip_entity_name,
                "organization_id": w.organization_id,
                "work_order_type": w.work_order_type,
                "work_order_type_desc": w.work_order_type_desc,
                "description": w.description,
                "status": w.status,
            }
            for w in rows
        ],
    }


@demo_router.put("/admin/demo/work-orders/{wip_entity_id}")
async def save_work_order(wip_entity_id: str, body: WorkOrderIn, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        w = await s.get(WorkOrder, wip_entity_id)
        if w is None:
            w = WorkOrder(wip_entity_id=wip_entity_id, wip_entity_name=body.wip_entity_name)
            s.add(w)
        for f, v in body.model_dump().items():
            setattr(w, f, v)
        await s.commit()
    return {"saved": wip_entity_id}


@demo_router.delete("/admin/demo/work-orders/{wip_entity_id}")
async def delete_work_order(wip_entity_id: str, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        await s.execute(delete(WorkOrderHistory).where(WorkOrderHistory.wip_entity_id == wip_entity_id))
        n = (await s.execute(delete(WorkOrder).where(WorkOrder.wip_entity_id == wip_entity_id))).rowcount
        await s.commit()
    if not n:
        raise HTTPException(404, f"No work order '{wip_entity_id}'")
    return {"deleted": wip_entity_id}


# --- Purchase requests (saved by buy_review save_prv_data) ---------------------------------------


class PurchaseRequestIn(BaseModel):
    prv_status: str
    confirm_flag: str = Field(default="Y", pattern="^[YN]$")
    request_qty: float | None = None
    unit_price: float | None = None


@demo_router.get("/admin/demo/purchase-requests")
async def list_purchase_requests(request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        rows = (
            await s.execute(select(PurchaseRequest).order_by(PurchaseRequest.created_at.desc()))
        ).scalars().all()
    return {
        "count": len(rows),
        "purchase_requests": [
            {
                "prv_no": p.prv_no,
                "item_id": p.item_id,
                "organization_id": p.organization_id,
                "request_qty": p.request_qty,
                "unit_price": p.unit_price,
                "req_amount": p.req_amount,
                "requestor_id": p.requestor_id,
                "requestor_name": p.requestor_name,
                "prv_status": p.prv_status,
                "confirm_flag": p.confirm_flag,
                "created_at": p.created_at.isoformat() if p.created_at else None,
            }
            for p in rows
        ],
    }


@demo_router.put("/admin/demo/purchase-requests/{prv_no}")
async def save_purchase_request(prv_no: str, body: PurchaseRequestIn, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        p = await s.get(PurchaseRequest, prv_no)
        if p is None:
            raise HTTPException(404, f"No purchase request '{prv_no}'")
        p.prv_status = body.prv_status
        p.confirm_flag = body.confirm_flag
        if body.request_qty is not None:
            p.request_qty = body.request_qty
        if body.unit_price is not None:
            p.unit_price = body.unit_price
        p.req_amount = (p.request_qty or 0) * (p.unit_price or 0)
        await s.commit()
    return {"saved": prv_no}


@demo_router.delete("/admin/demo/purchase-requests/{prv_no}")
async def delete_purchase_request(prv_no: str, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        n = (await s.execute(delete(PurchaseRequest).where(PurchaseRequest.prv_no == prv_no))).rowcount
        await s.commit()
    if not n:
        raise HTTPException(404, f"No purchase request '{prv_no}'")
    return {"deleted": prv_no}


# --- Users (who can log in to the simulated SSO) --------------------------------------------


class UserIn(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    language: str = "EN"
    organization_id: str = DEFAULT_ORG


@demo_router.post("/admin/demo/users")
async def add_user(body: UserIn, request: Request) -> dict[str, Any]:
    username = body.username.strip()
    async with _session(request) as s:
        taken = (
            await s.execute(select(User).where(User.username.ilike(username)))
        ).scalars().first()
        if taken:
            raise HTTPException(409, f"User '{username}' already exists")
        s.add(User(id=username, username=username, name=body.name.strip(),
                   language=body.language, organization_id=body.organization_id))
        await s.commit()
    return {"added": username}


@demo_router.delete("/admin/demo/users/{username}")
async def delete_user(username: str, request: Request) -> dict[str, Any]:
    async with _session(request) as s:
        n = (await s.execute(delete(User).where(User.username == username))).rowcount
        await s.commit()
    if not n:
        raise HTTPException(404, f"No user '{username}'")
    if sso_state.user == username:
        sso_state.logout()
    return {"deleted": username}


# --- Faults ---------------------------------------------------------------------------------


@demo_router.get("/admin/demo/faults")
async def list_faults() -> dict[str, Any]:
    return {"faults": {k: v.model_dump() for k, v in faults.items()}}


@demo_router.put("/admin/demo/faults/{api_id}")
async def set_fault(api_id: str, body: Fault, request: Request) -> dict[str, Any]:
    if api_id != ALL_APIS and request.app.state.api_registry.get_by_id(api_id) is None:
        raise HTTPException(404, f"No API '{api_id}'")
    faults[api_id] = body
    return await list_faults()


@demo_router.delete("/admin/demo/faults/{api_id}")
async def clear_fault(api_id: str) -> dict[str, Any]:
    if api_id == "all":
        faults.clear()
    else:
        faults.pop(api_id, None)
    return await list_faults()


# --- Try an API -----------------------------------------------------------------------------


class TryIn(BaseModel):
    api_id: str
    params: dict[str, Any] = Field(default_factory=dict)
    # dataset name -> rows as objects, e.g. {"ds_search": [{"item": "QDAB76216"}]}
    datasets: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)


@demo_router.get("/admin/demo/try/{api_id}")
async def try_template(api_id: str, request: Request) -> dict[str, Any]:
    """Empty request for an API: its parameters and input datasets with their columns."""
    api_def = request.app.state.api_registry.get_by_id(api_id)
    if api_def is None:
        raise HTTPException(404, f"No API '{api_id}'")
    datasets: dict[str, list[dict[str, Any]]] = {}
    for ds in api_def.request.datasets:
        schema = request.app.state.dataset_registry.get(ds.schema_id)
        datasets[ds.name] = [{c: "" for c in (schema.column_names if schema else [])}]
    params = {p: "" for p in api_def.request.params}
    return {
        "api_id": api_id,
        "method": api_def.endpoint.method,
        "path": api_def.endpoint.path,
        "params": params,
        "datasets": datasets,
    }


@demo_router.post("/admin/demo/try")
async def try_api(body: TryIn, request: Request) -> dict[str, Any]:
    """Run an API through the engine (scenarios, handler, fixture) without the wire format,
    validation or faults, and show what it answers."""
    api_def = request.app.state.api_registry.get_by_id(body.api_id)
    if api_def is None:
        raise HTTPException(404, f"No API '{body.api_id}'")
    req = NexacroRequest(
        params=body.params,
        datasets={
            name: Dataset.from_dict_list(list(rows[0].keys()) if rows else [], rows)
            for name, rows in body.datasets.items()
        },
    )
    async with _session(request) as s:
        resp, scenario_id, fixture_id = await request.app.state.simulation_engine.execute(
            api_def=api_def, request=req, repo=SimulationRepository(s)
        )
    return {
        "scenario_id": scenario_id,
        "fixture_id": fixture_id,
        "source": "scenario" if scenario_id else "fixture" if fixture_id else api_def.execution.type,
        "params": resp.params,
        "datasets": {name: ds.to_dict_list() for name, ds in resp.datasets.items()},
        "xml": NexacroResponseBuilder.serialize_xml(resp),
    }


# --- Reset ----------------------------------------------------------------------------------


@demo_router.post("/admin/demo/reset")
async def reset(request: Request) -> dict[str, Any]:
    """Back to the seed: data, APIs and scenarios as their files say, no faults, seed SSO user."""
    async with _session(request) as s:
        for model in (Inventory, Item, WorkOrderHistory, WorkOrder, PurchaseRequest, User):
            await s.execute(delete(model))
        await s.commit()
        seed_file = settings.catalog_dir / "seed_data.json"
        if seed_file.exists():
            seed = json.loads(seed_file.read_text(encoding="utf-8"))
            await SimulationRepository(s).seed_data(seed)

    api_registry = ApiRegistry()
    api_registry.load_from_directory(settings.catalog_dir / "apis")
    request.app.state.api_registry = api_registry

    registry = ScenarioRegistry()
    registry.load_from_directory(settings.catalog_dir / "scenarios")
    request.app.state.scenario_registry = registry
    request.app.state.simulation_engine.scenario_registry = registry

    faults.clear()
    count_overrides.clear()
    sso_state.logout()
    if settings.sso_user:
        sso_state.login(settings.sso_user)
    return await status(request)
