"""The EMS a database belongs to: the EMS base URL procurement-api first ran with on it.

One row (id 1). ``serve`` refuses to start when EMS_BASE_URL differs from it, so data loaded from
ems-simulation and from the real EMS never mix in one database (``ems_binding.check_ems_binding``).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, utcnow

BINDING_ID = 1


class EmsBinding(Base):
    __tablename__ = "ems_binding"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ems_base_url: Mapped[str] = mapped_column(String(500), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
