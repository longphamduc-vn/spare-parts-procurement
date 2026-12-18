"""Common data handlers."""

from ems_sim.database.repository import SimulationRepository
from ems_sim.engine.handlers.popup import _fixture_rows
from ems_sim.models.definition import ApiDefinition
from ems_sim.models.protocol import Dataset, NexacroRequest, NexacroResponse
from ems_sim.sso.state import decode_sso_id

# Columns of ds_UserInfo the login screen reads (subset of the real EMS dataset).
USER_INFO_COLS = [
    "userId",
    "ssoId",
    "employeeNumber",
    "employeeName",
    "userName",
    "departmentCode",
    "departmentName",
    "organizationId",
    "defaultOrgId",
    "defaultOrgCode",
    "defaultOrgName",
    "language",
    "responsibilityId",
]


async def com_code_list(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse:
    """Common codes dropdown retrieval handler."""
    return NexacroResponse.success()


async def login(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse:
    """EMS login (common.login.login): the user profile of a ssoId (or userId).

    The simulated ssoId is the seed user's ``username`` (e.g. ``ops_user``), or its encoded form
    from the simulated SSO's start page (``ems_sim.sso.state.encode_sso_id``). Employee number
    and department come from the employee directory fixture (same ``userId``), so the login
    and the directory describe the same person; a user not in it gets SIM<id> / SIM-DEPT.
    """
    sso_id = str(request.get_param("ssoId", "") or "").strip()
    user_id = str(request.get_param("userId", "") or "").strip()
    user = None
    if sso_id:
        # From the simulated SSO the ssoId is encoded as on the real EMS start page.
        user = await repo.get_user_by_username(decode_sso_id(sso_id) or sso_id)
    elif user_id:
        user = await repo.get_user(user_id)
    if user is None:
        return NexacroResponse.error(
            f"User '{sso_id or user_id}' not found", error_code="-1",
            datasets={"ds_UserInfo": Dataset.empty(USER_INFO_COLS)},
        )
    person = next(
        (r for r in _fixture_rows("common.popup.retrieve_employee") if r.get("userId") == user.id),
        {},
    )
    org = await repo.get_organization(user.organization_id)
    row = {
        "userId": user.id,
        "ssoId": user.username,
        "employeeNumber": person.get("employeeNo") or f"SIM{user.id}",
        "employeeName": person.get("employeeName") or user.name,
        "userName": person.get("employeeName") or user.name,
        "departmentCode": person.get("departmentCode") or "SIM-DEPT",
        "departmentName": person.get("department") or "Simulated Department",
        "organizationId": user.organization_id,
        "defaultOrgId": user.organization_id,
        "defaultOrgCode": org.code if org else "",
        "defaultOrgName": org.name if org else "",
        "language": user.language,
        # The real EMS returns the user's responsibility; price-by-site (price by site) sends it back.
        "responsibilityId": "69966",
    }
    return NexacroResponse.success(
        datasets={"ds_UserInfo": Dataset.from_dict_list(USER_INFO_COLS, [row])}
    )
