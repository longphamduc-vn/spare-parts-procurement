"""The plant of an EMS login, registered in the organisation tree (kept apart from ``org_save``,
which the session module cannot import)."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.models.org import PLANT, Org


async def register_plant(db: AsyncSession, plant: str, ems_code: str, ems_name: str, user: str) -> None:
    """The plant of an EMS login (defaultOrgId, -Code, -Name) joins the tree the first time it is
    seen; a stored plant only gets the EMS code and name it lacks. The caller commits."""
    plant = plant.strip().upper()
    if not plant:
        return
    obj = await db.get(Org, plant)
    if obj is None:
        db.add(Org(code=plant, level=PLANT, ems_code=ems_code or None, ems_name=ems_name, updated_by=user))
    elif obj.level == PLANT:
        obj.ems_code = obj.ems_code or ems_code or None
        obj.ems_name = obj.ems_name or ems_name
