"""Startup guard: one database holds the data of one EMS.

The first ``serve`` on a database records its EMS_BASE_URL (table ``ems_binding``); later starts
with another EMS_BASE_URL are refused, so ems-simulation data and real EMS data never mix.
"""

from __future__ import annotations

import logging

from procurement_api.db import create_engine, create_sessionmaker
from procurement_api.models.ems_binding import BINDING_ID, EmsBinding

logger = logging.getLogger(__name__)


class EmsBindingError(RuntimeError):
    """EMS_BASE_URL is not the EMS this database was set up with."""


def _same(a: str, b: str) -> bool:
    return a.rstrip("/").lower() == b.rstrip("/").lower()


async def check_ems_binding(database_url: str, ems_base_url: str) -> None:
    """Record ``ems_base_url`` on a database that has none; refuse a different one.
    The database must be migrated (table ``ems_binding``)."""
    engine = create_engine(database_url)
    try:
        async with create_sessionmaker(engine)() as session:
            row = await session.get(EmsBinding, BINDING_ID)
            if row is None:
                session.add(EmsBinding(id=BINDING_ID, ems_base_url=ems_base_url))
                await session.commit()
                logger.info("Database recorded as belonging to EMS %s", ems_base_url)
                return
            if not _same(row.ems_base_url, ems_base_url):
                raise EmsBindingError(
                    f"This database belongs to EMS_BASE_URL={row.ems_base_url} (recorded "
                    f"{row.recorded_at:%Y-%m-%d}), but EMS_BASE_URL is now {ems_base_url}. "
                    "Data of ems-simulation and of the real EMS must not mix in one database: "
                    "set PROCUREMENT_API_DATABASE_URL to the database of this EMS (or a new one), "
                    "or set EMS_BASE_URL back."
                )
    finally:
        await engine.dispose()
