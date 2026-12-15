"""Shared settings of procurement-web (``models.app_config``).

Reading: any logged-in user. Saving: the permission of the key (``KEY_PERMISSION``,
docs/plans/permissions-plan.md). A save
names the ``version`` it read (null for a key not saved yet); another value is refused.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import utcnow
from procurement_api.errors import AppError, ConflictError, ForbiddenError
from procurement_api.models import AppConfig
from procurement_api.models.app_config import CONFIG_KEYS
from procurement_api.requisitions import Actor

KEY_PERMISSION = {
    "demand-reasons": "config.reasons.edit",
    "sla-policy": "config.alerts.edit",
    "sg-targets": "config.sg.edit",
    "mail-templates": "config.sourcing.edit",
    # The mail signature: the company part and what each sender typed over People.
    "mail-signature": "config.sourcing.edit",
    "lec-reviewers": "config.lec.assign",
    "overdue-alerts": "config.alerts.edit",
}


async def list_config(db: AsyncSession) -> list[AppConfig]:
    return list(await db.scalars(select(AppConfig).order_by(AppConfig.key)))


async def save(db: AsyncSession, actor: Actor, key: str, version: int | None, value: Any) -> AppConfig:
    if key not in CONFIG_KEYS:
        raise AppError(f"Unknown setting '{key}'.", code="CONFIG_UNKNOWN", status_code=404)
    if not actor.can(KEY_PERMISSION[key]):
        raise ForbiddenError(f"Your role ({actor.role}) does not change the setting '{key}'.",
                             code="CONFIG_FORBIDDEN")
    if value is None:
        raise AppError("A setting needs a value.", code="CONFIG_INVALID", status_code=422)
    row = await db.get(AppConfig, key)
    current = row.version if row else None
    if version != current:
        raise ConflictError(f"Someone saved the setting '{key}' since you read it; read it again.",
                            code="CONFIG_CHANGED", extra={"current_version": current})
    if row is None:
        row = AppConfig(key=key, value=value, version=1, updated_by=actor.sso_id)
        db.add(row)
    else:
        row.value = value
        row.version += 1
        row.updated_by = actor.sso_id
        row.updated_at = utcnow()
    await db.commit()
    return row
