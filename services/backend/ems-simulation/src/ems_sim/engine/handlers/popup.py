"""Popup search handlers for items, employees, departments and purchase status."""

import json

from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.engine.handlers.inventory import _answer, _facts
from ems_sim.engine.handlers.item_view import POPUP_ITEM_COLS, fixture_cols
from ems_sim.models.definition import ApiDefinition
from ems_sim.models.protocol import Dataset, NexacroRequest, NexacroResponse


async def retrieve_item(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Item popup (purchasing.item.popup_retrieve): item, buyer, cost and category of matching items."""
    search_row = request.get_first_row("ds_Search")
    org_id = search_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")
    pattern = (search_row.get("item") or "").strip("% ")
    desc = (search_row.get("itemDescription") or "").strip("% ")
    maker = (search_row.get("maker") or "").strip("% ")
    if pattern and "%" not in (search_row.get("item") or ""):
        items = await repo.get_items([pattern], org_id)  # an exact code, as the screens send it
    else:
        items = await repo.search_items(
            organization_id=org_id, item_id=pattern or None, item_desc=desc or None,
            maker=maker or None, limit=500,
        )
    facts = await _facts(repo, items)
    return _answer({
        "ds_List": (POPUP_ITEM_COLS, [f.popup_row(i + 1) for i, f in enumerate(facts)]),
        "ds_Search": ([], []),
    })


async def retrieve_item_po_status(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Purchase interlocks (purchasing.item_po_status.list) of the inventory item ids in invItemList."""
    search_row = request.get_first_row("ds_Search")
    org_id = search_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")
    ids = [i.strip() for i in str(search_row.get("invItemList") or "").split(",") if i.strip()]
    if search_row.get("inventoryItemId"):
        ids.append(str(search_row["inventoryItemId"]))
    facts = await _facts(repo, await repo.get_items_by_inventory_id(ids, org_id))
    cols = fixture_cols(api_def.id, "ds_Rtn")
    return _answer({"ds_Rtn": (cols, [f.po_status_row(cols) for f in facts])})


EMPLOYEE_COLS = [
    "personId", "userId", "employeeName", "employeeNo", "department", "emailAddress",
    "phoneNo", "enabledFlag", "userDetail", "titleName", "departmentCode", "chkFlag",
]


def _fixture_rows(api_id: str) -> list[dict[str, str]]:
    """The ``ds_List`` rows of ``catalog/fixtures/<api_id>.json``: the simulator's directory data."""
    fixture_path = settings.catalog_dir / "fixtures" / f"{api_id}.json"
    if not fixture_path.exists():
        return []
    with open(fixture_path, encoding="utf-8-sig") as f:
        data = json.load(f)
    ds_list = data.get("response", {}).get("datasets", {}).get("ds_List", {})
    cols = ds_list.get("cols") or []
    return [dict(zip(cols, row, strict=False)) for row in ds_list.get("rows") or []]


def _contains(value: str, pattern: object) -> bool:
    text = str(pattern or "").strip().strip("%").lower()
    return not text or text in value.lower()


async def retrieve_employee(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Employee directory (common.popup.retrieve_employee): the rows of the employee fixture, filtered by
    the ``ds_Search`` row (employeeNo, employeeName, emailAddress, departmentDesc, departmentCode).

    The e-mail's local part is the login name, as on the real EMS: ``ops_user`` is VH900039.
    """
    search = request.get_first_row("ds_Search")
    records = [
        r for r in _fixture_rows("common.popup.retrieve_employee")
        if _contains(r.get("employeeNo", ""), search.get("employeeNo"))
        and _contains(r.get("employeeName", ""), search.get("employeeName"))
        and _contains(r.get("emailAddress", ""), search.get("emailAddress"))
        and _contains(r.get("department", ""), search.get("departmentDesc"))
        and _contains(r.get("departmentCode", ""), search.get("departmentCode"))
    ]
    return NexacroResponse.success(
        datasets={"ds_List": Dataset.from_dict_list(EMPLOYEE_COLS, records)}
    )


OWING_DEPARTMENT_COLS = [
    "organizationId", "departmentId", "departmentCode", "description",
    "enabledFlag", "hrDeptEnableFlag", "budgetDeptCode", "budgetDeptDesc", "chkFlag",
]


async def retrieve_owing_department(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Owning department directory (common.popup.retrieve_owing_department): filter fixture rows by
    ``ds_Search`` (owningDepartment, owningDepartmentDesc, organizationId, enabledFlag).
    """
    search = request.get_first_row("ds_Search")
    org_id = str(search.get("organizationId") or request.get_param("_ems_organizationId") or "").strip()
    enabled_flag = str(search.get("enabledFlag") or "").strip()
    dept_code = search.get("owningDepartment")
    dept_desc = search.get("owningDepartmentDesc")

    records = []
    for record in _fixture_rows("common.popup.retrieve_owing_department"):
        if org_id and record.get("organizationId", "") != org_id:
            continue
        if enabled_flag and record.get("enabledFlag", "") != enabled_flag:
            continue
        if (
            _contains(record.get("departmentCode", ""), dept_code)
            and _contains(record.get("description", ""), dept_desc)
        ):
            records.append(record)
    return NexacroResponse.success(
        datasets={"ds_List": Dataset.from_dict_list(OWING_DEPARTMENT_COLS, records)}
    )


CATEGORY_CODE_COLS = ["uniqueNo", "code", "description", "catalogGroupId", "chkFlag"]


async def retrieve_category_code(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Category code popup (common.popup.retrieve_category_code): filter fixture rows by ``ds_Search``."""
    search = request.get_first_row("ds_Search")
    code = search.get("itemCategory")
    desc = search.get("itemCategoryDesc")
    group_id = str(search.get("catalogGroupId") or "").strip()

    records = [
        r
        for r in _fixture_rows("common.popup.retrieve_category_code")
        if _contains(r.get("code", ""), code)
        and _contains(r.get("description", ""), desc)
        and (not group_id or r.get("catalogGroupId", "") == group_id)
    ]
    return NexacroResponse.success(
        datasets={"ds_List": Dataset.from_dict_list(CATEGORY_CODE_COLS, records)}
    )
