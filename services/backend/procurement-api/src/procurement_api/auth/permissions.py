"""Who may do what, and over which data (docs/plans/permissions-plan.md, section 3).

One table: permission -> role -> scope. A role missing from a permission's row may not do it.
Super admins may do everything over everything. The API checks the role here; the scope says
which rows the permission covers:

* ``ALL``: every department;
* ``DEPT``: the department the user belongs to (an LEC handles one department);
* ``TEAM`` / ``PART``: the user's team / part (a Lead may widen ``PART`` to the team to read);
* ``PROCESS``: the user's current process, plus items marked common;
* ``OWN``: rows the user created or is named on.

The web gets the user's permissions from ``/api/v1/auth/session`` and shows only what is allowed.
"""

from __future__ import annotations

from typing import Final

ALL: Final = "ALL"
DEPT: Final = "DEPT"
TEAM: Final = "TEAM"
PART: Final = "PART"
PROCESS: Final = "PROCESS"
OWN: Final = "OWN"
SCOPES = (ALL, DEPT, TEAM, PART, PROCESS, OWN)

# Role codes (``role_level``; shown as Admin, LEC, Engineer, Viewer). LEAD is not a role: it is the
# row of a person flagged ``is_lead``, used where their role gives nothing (design v7).
ADMIN, LEC, ENGINEER, VIEWER = "ADMIN", "LEC", "REQUESTOR", "VIEWER"
LEAD = "LEAD"

MATRIX: Final[dict[str, dict[str, str]]] = {
    # Requisitions
    "requisition.read": {ADMIN: ALL, LEC: DEPT, ENGINEER: TEAM, LEAD: PART},
    "requisition.create": {ENGINEER: PROCESS},
    "requisition.edit": {ENGINEER: OWN},
    "requisition.review": {LEC: DEPT},
    "requisition.leader_step": {LEC: DEPT},
    "requisition.delivery": {LEC: DEPT},
    "requisition.price_steps": {LEC: DEPT},
    # Replenishment
    "replenishment.read": {ADMIN: ALL, LEC: DEPT, ENGINEER: TEAM, LEAD: PART},
    "replenishment.rule.edit": {ENGINEER: PROCESS},
    "replenishment.substitute.edit": {LEC: DEPT, ENGINEER: PROCESS},
    "replenishment.item_note.edit": {LEC: DEPT, ENGINEER: PROCESS},
    "replenishment.cart": {ENGINEER: OWN},
    "item.common.mark": {LEC: DEPT},
    # EBOM (docs/plans/ebom-plan.md): the requestors of a process register its EBOM; the parts data
    # (part groups, item models) is shared by every process.
    "ebom.edit": {ADMIN: ALL, ENGINEER: PROCESS},
    "parts.edit": {ADMIN: ALL, ENGINEER: ALL},
    # Shared settings
    "config.reasons.edit": {ADMIN: ALL, LEC: DEPT},
    "config.alerts.edit": {ADMIN: ALL},
    "config.sg.edit": {ADMIN: ALL, LEC: DEPT},
    "config.sourcing.edit": {ADMIN: ALL, LEC: DEPT},
    "config.lec.assign": {ADMIN: ALL},
    # Master data
    "master.process_line.edit": {ADMIN: ALL},
    "master.department.edit": {ADMIN: ALL},
    "master.org.edit": {LEC: DEPT},
    # Budget Team of teams, parts and units (docs/plans/org-structure-plan.md).
    "master.budget.edit": {ADMIN: ALL},
    "master.emno.edit": {LEC: DEPT, ENGINEER: TEAM},
    # People and users
    "personnel.edit": {ADMIN: ALL, LEC: DEPT},
    "users.role.grant": {ADMIN: ALL},
    "users.position.edit": {ADMIN: ALL, LEC: DEPT, ENGINEER: OWN},
    "items.load": {ADMIN: ALL},
    # Drawings: every role but Viewer (it only reads) adds pictures; ADMIN and LEC hide FDM images
    # and remove others' uploads.
    "drawings.upload": {ADMIN: ALL, LEC: ALL, ENGINEER: ALL, LEAD: ALL},
    "drawings.manage": {ADMIN: ALL, LEC: ALL},
    "audit.read": {ADMIN: ALL},
    # EMS PO tracking (docs/plans/ems-po-tracking-plan.md): the sync and corrections are ADMIN's;
    # an LEC sets aside rejected PRVs created by mistake.
    "ems_po.read": {ADMIN: ALL, LEC: ALL},
    "ems_po.sync": {ADMIN: ALL},
    "ems_po.correct": {ADMIN: ALL},
    "ems_po.ignore": {ADMIN: ALL, LEC: ALL},
    # Operations (ops-workflow console): no role, so only super admins. Giving ADMIN read access
    # later is one entry here ("ops.read": {ADMIN: ALL}).
    "ops.read": {},
    "ops.run": {},
    "ops.database": {},
}

PERMISSIONS: Final = tuple(MATRIX)


def scope_of(role: str, permission: str, *, super_admin: bool = False, is_lead: bool = False) -> str | None:
    """The scope ``role`` has for ``permission``, else a lead's (``is_lead``); None when it may not."""
    if permission not in MATRIX:
        raise KeyError(f"Unknown permission '{permission}'")
    if super_admin:
        return ALL
    row = MATRIX[permission]
    return row.get(role) or (row.get(LEAD) if is_lead else None)


def permissions_for(role: str, *, super_admin: bool = False, is_lead: bool = False) -> dict[str, str]:
    """Every permission the role (and the lead flag) gives, with its scope."""
    out: dict[str, str] = {}
    for permission in MATRIX:
        scope = scope_of(role, permission, super_admin=super_admin, is_lead=is_lead)
        if scope:
            out[permission] = scope
    return out


def roles_with(permission: str) -> tuple[str, ...]:
    """Roles that have ``permission`` (super admins always do)."""
    return tuple(MATRIX[permission])
