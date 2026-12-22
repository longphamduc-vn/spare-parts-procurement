"""ORM models. Import every model module here so Alembic autogenerate sees its tables."""

from procurement_api.db import Base
from procurement_api.models.app_config import AppConfig
from procurement_api.models.drawing import DrawingImage, DrawingMiss
from procurement_api.models.ebom import (
    EbomChange,
    EbomProcessItem,
    EbomReqCategory,
    EbomReqPartGroup,
    EbomReqTarget,
    EbomReqType,
    EbomRow,
    EbomSave,
)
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
from procurement_api.models.master_data import Equipment, Process, ProductionModel
from procurement_api.models.org import Org, OrgProcess
from procurement_api.models.parts import (
    ItemModel,
    ItemPart,
    PartGroup,
    SubstituteGroup,
    SubstituteMember,
)
from procurement_api.models.person import (
    ContactDuty,
    ContactFunction,
    Person,
    PersonDuty,
    PersonProcess,
    PersonRoleLog,
    RoleLevel,
)
from procurement_api.models.replenishment import CommonItem, ItemNote, ReplenishmentDoc
from procurement_api.models.requisition import Requisition, RequisitionCounter, RequisitionEvent
from procurement_api.models.user_session import UserSession

__all__ = [
    "AppConfig",
    "Base",
    "CommonItem",
    "ContactDuty",
    "ContactFunction",
    "DrawingImage",
    "DrawingMiss",
    "EbomChange",
    "EbomProcessItem",
    "EbomReqCategory",
    "EbomReqPartGroup",
    "EbomReqTarget",
    "EbomReqType",
    "EbomRow",
    "EbomSave",
    "EmsBinding",
    "EmsIssue",
    "LoginEvent",
    "Org",
    "OrgProcess",
    "EmsPoChange",
    "EmsPoCorrection",
    "EmsPoLine",
    "EmsSyncBlock",
    "EmsSyncRun",
    "Equipment",
    "Item",
    "ItemCategory",
    "ItemModel",
    "ItemNote",
    "ItemPart",
    "ItemStatus",
    "ItemStatusHistory",
    "ItemTeamStock",
    "ItemWatch",
    "PartGroup",
    "Person",
    "PersonDuty",
    "PersonProcess",
    "PersonRoleLog",
    "Process",
    "ProductionModel",
    "ReplenishmentDoc",
    "RoleLevel",
    "Requisition",
    "RequisitionCounter",
    "RequisitionEvent",
    "SubstituteGroup",
    "SubstituteMember",
    "UserSession",
]
