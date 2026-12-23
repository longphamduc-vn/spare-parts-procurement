"""EMS employee directory, through ops-workflow (docs/ems-access-plan.md, section 1).

procurement-api never calls the directory (``common.popup.retrieve_employee``) itself:

* ``search``: runs the workflow ``employee-directory-search`` and waits for it (``?wait=``). The
  engine logs in to EMS with its own session; the people found also land in the dataset.
* ``dataset``: reads the dataset ``ems_employees`` that the searches and the
  ``employee-directory-sync`` workflow keep up to date. No EMS call.

Each call to ops-workflow is one line of the call log (system ``ops_workflow``).
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from typing import Any

import httpx
from ems_auth import calls

from procurement_api import run_context
from procurement_api.errors import AppError

SEARCH_WORKFLOW = "employee-directory-search"
DATASET = "ems_employees"
DEPARTMENT_WORKFLOW = "department-directory-search"
DEPARTMENT_DATASET = "ems_departments"
ITEM_WORKFLOW = "item-catalog-lookup"
ITEM_DATASET = "ems_items"
ITEM_CATEGORIES_WORKFLOW = "item-category-list"
ITEM_CATEGORIES_DATASET = "ems_item_categories"
ITEM_CATEGORY_ITEMS_WORKFLOW = "item-category-items"
ITEM_CATEGORY_ITEMS_DATASET = "ems_category_items"
ITEM_STOCK_SEARCH_WORKFLOW = "item-stock-search"
ITEM_STOCK_SEARCH_DATASET = "ems_stock_search"
ITEM_INTERLOCKS_WORKFLOW = "item-interlocks"
ITEM_INTERLOCKS_DATASET = "ems_item_interlocks"
ITEM_DETAIL_WORKFLOW = "item-detail"
ITEM_DETAIL_DATASET = "ems_item_detail"
ITEM_PO_PRICE_WORKFLOW = "item-po-price"
ITEM_PO_PRICE_DATASET = "ems_item_po_price"
ITEM_TARGET_WORKFLOW = "item-target"
ITEM_TARGET_DATASET = "ems_item_target"
ITEM_BUYER_WORKFLOW = "item-buyer"
ITEM_BUYER_DATASET = "ems_item_buyer"
#: EMS PO tracking: source -> (month workflow, its dataset) (docs/plans/ems-po-tracking-plan.md).
MONTH_WORKFLOWS = {
    "po": ("ems-po-month", "ems_po_lines"),
    "emergency": ("ems-emergency-po-month", "ems_emergency_po_lines"),
    "issue": ("ems-issue-month", "ems_issue_history"),
}
SEARCH_WAIT_SECONDS = 60
LONG_RUN_POLL_SECONDS = 5.0
LONG_RUN_MAX_SECONDS = 700.0


@dataclass(frozen=True)
class EmployeeSearch:
    employee_no: str = ""
    employee_name: str = ""
    email: str = ""
    department: str = ""
    department_code: str = ""

    @property
    def is_empty(self) -> bool:
        return not any((self.employee_no, self.employee_name, self.email, self.department,
                        self.department_code))

    def inputs(self) -> dict[str, str]:
        return {k: v.strip() for k, v in self.__dict__.items() if v and v.strip()}


@dataclass(frozen=True)
class EmsEmployee:
    employee_no: str
    name: str
    email: str = ""
    phone: str = ""
    title: str = ""
    department: str = ""
    department_code: str = ""
    ems_user_id: str = ""
    ems_person_id: str = ""
    enabled_flag: str = ""
    #: Login name guessed from the e-mail (its local part); EMS does not list the ssoId here.
    sso_id: str = ""


def sso_id_from_email(email: str) -> str:
    if "@" not in email:
        return ""
    return email.strip().split("@", 1)[0].strip().lower()


def employee_from_row(row: dict[str, Any]) -> EmsEmployee | None:
    """A row of the ems_employees dataset (or of a search result)."""

    def text(name: str) -> str:
        value = row.get(name)
        return "" if value is None else str(value).strip()

    employee_no = text("employee_no").upper()
    if not employee_no:
        return None
    email = text("email")
    return EmsEmployee(
        employee_no=employee_no,
        name=text("name"),
        email=email,
        phone=text("phone"),
        title=text("title"),
        department=text("department"),
        department_code=text("department_code"),
        ems_user_id=text("ems_user_id"),
        ems_person_id=text("ems_person_id"),
        enabled_flag=text("enabled_flag"),
        sso_id=sso_id_from_email(email),
    )


def _employees(rows: Any) -> list[EmsEmployee]:
    found: dict[str, EmsEmployee] = {}
    for row in rows if isinstance(rows, list) else []:
        emp = employee_from_row(row) if isinstance(row, dict) else None
        if emp and emp.employee_no not in found:
            found[emp.employee_no] = emp
    return list(found.values())


@dataclass(frozen=True)
class EmsDepartment:
    """A department of the EMS list (Settings > Organisation): a part or a unit."""

    department_code: str
    name: str
    department_id: str = ""
    #: Budget department: for a unit, usually the part it belongs to.
    budget_code: str = ""
    budget_name: str = ""
    enabled_flag: str = ""
    hr_enabled_flag: str = ""


def _departments(rows: Any) -> list[EmsDepartment]:
    found: dict[str, EmsDepartment] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue

        def text(name: str, r: dict[str, Any] = row) -> str:
            value = r.get(name)
            return "" if value is None else str(value).strip()

        code = text("department_code")
        if code and code not in found:
            found[code] = EmsDepartment(
                department_code=code, name=text("name"), department_id=text("department_id"),
                budget_code=text("budget_code"), budget_name=text("budget_name"),
                enabled_flag=text("enabled_flag"), hr_enabled_flag=text("hr_enabled_flag"),
            )
    return list(found.values())


@dataclass(frozen=True)
class DirectorySnapshot:
    employees: list[EmsEmployee]
    #: Newest ``_synced_at`` of the dataset rows (ISO), None when the dataset is empty.
    synced_at: str | None



def _run_body(inputs: dict[str, Any]) -> dict[str, Any]:
    """Body of a run request: the inputs, and who asked for it by doing what (run_context)."""
    body: dict[str, Any] = {"inputs": inputs}
    context = run_context.payload()
    if context:
        body["context"] = context
    return body

class OpsflowDirectory:
    def __init__(
        self,
        base_url: str,
        api_key: str,
        *,
        timeout_seconds: float = 15.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout = timeout_seconds
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._http_loop: asyncio.AbstractEventLoop | None = None

    async def _shared_client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self._http is None or self._http.is_closed or self._http_loop is not loop:
            if self._http is not None and not self._http.is_closed and self._http_loop is loop:
                await self._http.aclose()
            self._http = httpx.AsyncClient(
                base_url=self.base_url,
                headers={"X-API-Key": self._api_key},
                timeout=SEARCH_WAIT_SECONDS + self._timeout,
                transport=self._transport,
            )
            self._http_loop = loop
        return self._http

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()
        self._http = None
        self._http_loop = None

    async def _get(self, client: httpx.AsyncClient, url: str, step: str,
                   **kwargs: Any) -> httpx.Response:
        return await self._send(client, "GET", url, step, **kwargs)

    async def _send(self, client: httpx.AsyncClient, method: str, url: str, step: str,
                    **kwargs: Any) -> httpx.Response:
        since = calls.started()
        try:
            resp = await client.request(method, url, **kwargs)
        except httpx.HTTPError as exc:
            calls.record("ops_workflow", step, ok=False, since=since, error=type(exc).__name__)
            raise AppError(
                f"ops-workflow is not reachable at {self.base_url} ({type(exc).__name__}). "
                "Start the engine (run.ps1 / run.sh start it).",
                code="OPSFLOW_UNAVAILABLE", status_code=503,
            ) from exc
        calls.record("ops_workflow", step, ok=resp.status_code < 400, since=since,
                     status=resp.status_code)
        if resp.status_code in (401, 403):
            raise AppError(
                "ops-workflow refused procurement-api's key (PROCUREMENT_API_OPSFLOW_KEY needs "
                "the scopes runs:trigger, runs:read, datasets:read).",
                code="OPSFLOW_FORBIDDEN", status_code=502,
            )
        return resp

    async def search(self, criteria: EmployeeSearch) -> list[EmsEmployee]:
        """Run employee-directory-search and wait for its result."""
        return _employees(await self._run(SEARCH_WORKFLOW, criteria.inputs(), DATASET))

    async def search_departments(self, department: str = "",
                                 department_code: str = "") -> list[EmsDepartment]:
        """Run department-directory-search (filtered by name and/or department code)."""
        inputs: dict[str, str] = {}
        if department.strip():
            inputs["department"] = department.strip()
        if department_code.strip():
            inputs["department_code"] = department_code.strip()
        rows = await self._run(DEPARTMENT_WORKFLOW, inputs, DEPARTMENT_DATASET)
        return _departments(rows)

    async def lookup_items(self, codes: list[str]) -> list[dict[str, Any]]:
        """Run item-catalog-lookup: the EMS item master of these Q-codes (one EMS call)."""
        rows = await self._run(ITEM_WORKFLOW, {"item_codes": codes}, ITEM_DATASET)
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def list_item_categories(self) -> list[dict[str, Any]]:
        """Run item-category-list: every EMS item category."""
        rows = await self._run(ITEM_CATEGORIES_WORKFLOW, {}, ITEM_CATEGORIES_DATASET)
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def fetch_category_items(
        self,
        category_code: str,
        *,
        poll_seconds: float = LONG_RUN_POLL_SECONDS,
        max_seconds: float = LONG_RUN_MAX_SECONDS,
    ) -> list[dict[str, Any]]:
        """Run item-category-items and poll until finished (large categories can exceed 60 s)."""
        rows = await self._run_long(
            ITEM_CATEGORY_ITEMS_WORKFLOW,
            {"category_code": category_code},
            ITEM_CATEGORY_ITEMS_DATASET,
            poll_seconds=poll_seconds,
            max_seconds=max_seconds,
        )
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def search_stock_items(
        self,
        *,
        category_code: str = "",
        category_desc: str = "",
        model: str = "",
        stock_only: bool = False,
        poll_seconds: float = LONG_RUN_POLL_SECONDS,
        max_seconds: float = LONG_RUN_MAX_SECONDS,
    ) -> list[dict[str, Any]]:
        """Run item-stock-search by category and/or maker part model."""
        inputs = {
            "category_code": category_code.strip(),
            "category_desc": category_desc.strip(),
            "model": model.strip(),
            "stock_flag": "Y" if stock_only else "",
        }
        rows = await self._run_long(
            ITEM_STOCK_SEARCH_WORKFLOW,
            inputs,
            ITEM_STOCK_SEARCH_DATASET,
            poll_seconds=poll_seconds,
            max_seconds=max_seconds,
        )
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def fetch_item_interlocks(self, inventory_item_ids: list[str]) -> list[dict[str, Any]]:
        """Run item-interlocks for up to 100 EMS inventoryItemIds in one call."""
        rows = await self._run(
            ITEM_INTERLOCKS_WORKFLOW,
            {"inventory_item_ids": inventory_item_ids},
            ITEM_INTERLOCKS_DATASET,
        )
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def fetch_item_detail(self, inventory_item_id: str) -> dict[str, Any] | None:
        """Run item-detail (item-detail) for a single EMS inventoryItemId."""
        rows = await self._run(
            ITEM_DETAIL_WORKFLOW,
            {"inventory_item_id": inventory_item_id},
            ITEM_DETAIL_DATASET,
        )
        if isinstance(rows, list):
            for row in rows:
                if isinstance(row, dict):
                    return row
        return None

    async def fetch_item_po_prices(self, item_codes: list[str]) -> list[dict[str, Any]]:
        """Run item-po-price (price-by-site) for up to 100 Q-codes in one call."""
        rows = await self._run(
            ITEM_PO_PRICE_WORKFLOW,
            {"item_codes": item_codes},
            ITEM_PO_PRICE_DATASET,
        )
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def fetch_item_targets(
        self, item_codes: list[str], org_code: str | None = None
    ) -> list[dict[str, Any]]:
        """Run item-target (target-stock detail) for up to 100 Q-codes in one call (default: own site)."""
        if org_code is None:
            from ems_auth.endpoints import section

            org_code = str(section("ems")["own_site"])
        rows = await self._run(
            ITEM_TARGET_WORKFLOW,
            {"item_codes": item_codes, "org_code": org_code},
            ITEM_TARGET_DATASET,
        )
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def fetch_item_buyers(self, item_codes: list[str]) -> list[dict[str, Any]]:
        """Run item-buyer (item-popup, one EMS call per code) for up to 50 Q-codes."""
        rows = await self._run(ITEM_BUYER_WORKFLOW, {"item_codes": item_codes}, ITEM_BUYER_DATASET)
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def fetch_month_block(self, source: str, date_from: str, date_to: str) -> list[dict[str, Any]]:
        """Run the month workflow of ``source`` for request/issue dates ``yyyyMMdd`` to ``yyyyMMdd``."""
        workflow, dataset = MONTH_WORKFLOWS[source]
        rows = await self._run_long(workflow, {"date_from": date_from, "date_to": date_to}, dataset)
        return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []

    async def _run_long(
        self,
        workflow: str,
        inputs: dict[str, Any],
        dataset: str,
        *,
        poll_seconds: float = LONG_RUN_POLL_SECONDS,
        max_seconds: float = LONG_RUN_MAX_SECONDS,
    ) -> Any:
        """Run a workflow; if not done after ``?wait=60``, poll ``GET /api/v1/runs/{run_id}``."""
        started = time.monotonic()
        client = await self._shared_client()
        run_id, status = await self._start_run(client, workflow, inputs)
        while True:
            if status == "success":
                result = await self._get(client, f"/api/v1/runs/{run_id}/result", "run_result")
                return result.json().get(dataset) if result.status_code == 200 else []
            if status in ("failed", "cancelled"):
                raise await self._run_error(client, run_id)
            if time.monotonic() - started >= max_seconds:
                raise await self._give_up(client, workflow, run_id, max_seconds)
            if poll_seconds > 0:
                await asyncio.sleep(poll_seconds)
            poll = await self._get(client, f"/api/v1/runs/{run_id}", "run_status")
            if poll.status_code >= 400:
                raise AppError(f"ops-workflow answered HTTP {poll.status_code}.",
                               code="OPSFLOW_ERROR", status_code=502)
            status = str(poll.json().get("status", ""))

    async def _start_run(self, client: httpx.AsyncClient, workflow: str,
                         inputs: dict[str, Any]) -> tuple[str, str]:
        """Start a run, waiting up to ``SEARCH_WAIT_SECONDS``; its id and status."""
        resp = await self._send(
            client, "POST", f"/api/v1/workflows/{workflow}/runs", workflow,
            params={"wait": SEARCH_WAIT_SECONDS}, json=_run_body(inputs),
            timeout=SEARCH_WAIT_SECONDS + self._timeout,
        )
        if resp.status_code == 404:
            raise AppError(
                f"ops-workflow has no workflow '{workflow}' (pull and restart it).",
                code="OPSFLOW_WORKFLOW_MISSING", status_code=502,
            )
        if resp.status_code >= 400:
            raise AppError(f"ops-workflow answered HTTP {resp.status_code}.",
                           code="OPSFLOW_ERROR", status_code=502)
        run = resp.json()
        return str(run.get("run_id", "")), str(run.get("status", ""))

    async def _give_up(self, client: httpx.AsyncClient, workflow: str, run_id: str,
                       max_seconds: float) -> AppError:
        """Cancel a run that took too long; the timeout error to raise."""
        try:
            await self._send(client, "POST", f"/api/v1/runs/{run_id}/cancel", "run_cancel")
        except AppError:
            pass  # the run may have ended meanwhile; the timeout below is what to report
        return AppError(
            f"The EMS workflow '{workflow}' did not finish within "
            f"{int(max_seconds)} s (run {run_id}).",
            code="DIRECTORY_SEARCH_TIMEOUT", status_code=504,
        )

    async def _run(self, workflow: str, inputs: dict[str, Any], dataset: str) -> Any:
        """Run a workflow, wait for it, and give the rows it published to ``dataset``."""
        client = await self._shared_client()
        if True:
            resp = await self._send(
                client, "POST", f"/api/v1/workflows/{workflow}/runs", workflow,
                params={"wait": SEARCH_WAIT_SECONDS}, json=_run_body(inputs),
                timeout=SEARCH_WAIT_SECONDS + self._timeout,
            )
            if resp.status_code == 404:
                raise AppError(
                    f"ops-workflow has no workflow '{workflow}' (pull and restart it).",
                    code="OPSFLOW_WORKFLOW_MISSING", status_code=502,
                )
            if resp.status_code >= 400:
                raise AppError(f"ops-workflow answered HTTP {resp.status_code}.",
                               code="OPSFLOW_ERROR", status_code=502)
            run = resp.json()
            run_id, status = str(run.get("run_id", "")), str(run.get("status", ""))
            if status == "success":
                result = await self._get(client, f"/api/v1/runs/{run_id}/result", "run_result")
                return result.json().get(dataset) if result.status_code == 200 else []
            if status in ("failed", "cancelled"):
                raise await self._run_error(client, run_id)
            raise AppError(
                f"The EMS search did not finish within {SEARCH_WAIT_SECONDS} s (run {run_id}). "
                "Its result will be in the list after a refresh.",
                code="DIRECTORY_SEARCH_TIMEOUT", status_code=504,
            )

    async def _run_error(self, client: httpx.AsyncClient, run_id: str) -> AppError:
        """The error of the run's failed step, keeping its code (SSO_*, EMS_*, ...)."""
        resp = await self._get(client, f"/api/v1/runs/{run_id}/steps", "run_steps")
        steps = resp.json() if resp.status_code == 200 else []
        error: dict[str, Any] = next(
            (s["error"] for s in steps if isinstance(s, dict) and s.get("status") == "failed"
             and isinstance(s.get("error"), dict)), {},
        )
        code = str(error.get("code") or "DIRECTORY_SEARCH_FAILED")
        message = str(error.get("message") or f"The EMS search failed (run {run_id}).")
        if code == "ASSERTION_FAILED":
            return AppError(message, code="SEARCH_CRITERIA_REQUIRED", status_code=422)
        return AppError(message, code=code, status_code=502)

    async def dataset(self) -> DirectorySnapshot:
        """Every row of the ems_employees dataset (no EMS call)."""
        rows: list[dict[str, Any]] = []
        cursor: str | None = None
        client = await self._shared_client()
        if True:
            while True:
                params: dict[str, Any] = {"limit": 1000}
                if cursor:
                    params["cursor"] = cursor
                resp = await self._get(client, f"/api/v1/datasets/{DATASET}", "dataset",
                                       params=params, timeout=self._timeout)
                if resp.status_code >= 400:
                    raise AppError(f"ops-workflow answered HTTP {resp.status_code} for the "
                                   f"dataset {DATASET}.", code="OPSFLOW_ERROR", status_code=502)
                page = resp.json()
                rows.extend(r for r in page.get("items") or [] if isinstance(r, dict))
                cursor = page.get("next_cursor")
                if not cursor:
                    break
        synced = [str(r["_synced_at"]) for r in rows if r.get("_synced_at")]
        return DirectorySnapshot(employees=_employees(rows), synced_at=max(synced, default=None))
