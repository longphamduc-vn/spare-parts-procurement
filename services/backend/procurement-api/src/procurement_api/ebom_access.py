"""Who may change the EBOM and the parts data (docs/plans/ebom-plan.md, section 6).

One permission per action (``auth/permissions.py``): ``ebom.edit`` for the codes, rows and required
types of a process (a requestor: their current process only, without the common-item exception of
``scopes.check_process``); ``parts.edit`` for part groups and item models; the unchanged
``replenishment.substitute.edit`` for substitute groups and the rows a group change moves.
"""

from __future__ import annotations

from procurement_api.auth import permissions as perms
from procurement_api.errors import ForbiddenError
from procurement_api.requisitions import Actor

EBOM_EDIT = "ebom.edit"
PARTS_EDIT = "parts.edit"
SUBSTITUTE_EDIT = "replenishment.substitute.edit"

_WHAT = {
    EBOM_EDIT: "the EBOM",
    PARTS_EDIT: "part groups or item models",
    SUBSTITUTE_EDIT: "substitute groups",
}


def check_can(actor: Actor, permission: str) -> None:
    if not actor.can(permission):
        raise ForbiddenError(f"Your role ({actor.role}) does not change {_WHAT[permission]}.",
                             code="EBOM_FORBIDDEN")


def check_process(actor: Actor, process_code: str) -> None:
    """``ebom.edit`` over ``process_code``."""
    check_can(actor, EBOM_EDIT)
    if not actor.scoped or actor.scope(EBOM_EDIT) != perms.PROCESS:
        return
    if actor.process and actor.process.upper() == process_code.upper():
        return
    raise ForbiddenError(f"You work on process '{actor.process or '-'}': the EBOM of {process_code} "
                         "is changed by its own requestors.", code="EBOM_OUT_OF_SCOPE")
