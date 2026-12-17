"""ORM models. Import every model module here so Alembic autogenerate sees its tables."""

from procurement_api.db import Base
from procurement_api.models.app_config import AppConfig
from procurement_api.models.app_user import AppUser, RoleChange
from procurement_api.models.contact import Contact
from procurement_api.models.drawing import DrawingImage
from procurement_api.models.ems_binding import EmsBinding
from procurement_api.models.ems_po import (
    EmsIssue,
    EmsPoChange,
    EmsPoCorrection,
    EmsPoLine,
    EmsSyncBlock,
    EmsSyncRun,
)
from procurement_api.models.item import (
    Item,
    ItemCategory,
    ItemStatus,
    ItemStatusHistory,
    ItemTeamStock,
    ItemWatch,
)
from procurement_api.models.login_event import LoginEvent
from procurement_api.models.master_data import Department, EmNo, Line, Part, Process, Team, Unit
from procurement_api.models.personnel import Personnel
from procurement_api.models.replenishment import CommonItem, ItemNote, ReplenishmentDoc
from procurement_api.models.requisition import Requisition, RequisitionCounter, RequisitionEvent
from procurement_api.models.user_session import UserSession

__all__ = [
    "AppConfig",
    "AppUser",
    "Base",
    "CommonItem",
    "Contact",
    "Department",
    "DrawingImage",
    "EmsBinding",
    "EmsIssue",
    "LoginEvent",
    "EmsPoChange",
    "EmsPoCorrection",
    "EmsPoLine",
    "EmsSyncBlock",
    "EmsSyncRun",
    "EmNo",
    "Item",
    "ItemCategory",
    "ItemNote",
    "ItemStatus",
    "ItemStatusHistory",
    "ItemTeamStock",
    "ItemWatch",
    "Line",
    "Part",
    "Personnel",
    "Process",
    "ReplenishmentDoc",
    "RoleChange",
    "Requisition",
    "RequisitionCounter",
    "RequisitionEvent",
    "Team",
    "Unit",
    "UserSession",
]
