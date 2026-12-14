"""Settings of procurement-web shared by everyone (docs/sso-simulation-and-api-data-plan.md, step 6):
demand reasons, general policy (key sla-policy), overdue alert thresholds, SG targets, Master Code and purchaser contacts, mail templates and
LEC reviewers. One JSON value per key, as the web keeps it, with a ``version`` a save must name.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import JSON, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin

CONFIG_KEYS = (
    "demand-reasons", "sla-policy", "sg-targets", "sourcing-contacts", "mail-templates", "lec-reviewers",
    "overdue-alerts",
)


class AppConfig(TimestampMixin, Base):
    __tablename__ = "app_config"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
