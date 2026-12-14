"""The permission table (auth/permissions.py) follows docs/plans/permissions-plan.md."""

import pytest

from procurement_api.auth import permissions as p
from procurement_api.settings import ROLES


def test_every_scope_and_role_is_known() -> None:
    for perm, row in p.MATRIX.items():
        assert set(row) <= set(ROLES), perm
        assert set(row.values()) <= set(p.SCOPES), perm


def test_roles() -> None:
    assert p.permissions_for(p.VIEWER) == {}
    lead = p.permissions_for(p.LEAD)
    assert lead == {"requisition.read": p.PART, "replenishment.read": p.PART, "drawings.upload": p.ALL}
    assert "drawings.manage" not in lead and p.scope_of(p.LEC, "drawings.manage") == p.ALL
    admin = p.permissions_for(p.ADMIN)
    # ADMIN sets up, does not register or review.
    assert "requisition.create" not in admin and "requisition.review" not in admin
    assert admin["users.role.grant"] == p.ALL
    assert p.scope_of(p.ENGINEER, "requisition.create") == p.PROCESS
    assert p.scope_of(p.LEC, "requisition.review") == p.DEPT
    assert p.permissions_for(p.VIEWER, super_admin=True) == dict.fromkeys(p.MATRIX, p.ALL)


def test_unknown_permission() -> None:
    with pytest.raises(KeyError):
        p.scope_of(p.ADMIN, "nope")
