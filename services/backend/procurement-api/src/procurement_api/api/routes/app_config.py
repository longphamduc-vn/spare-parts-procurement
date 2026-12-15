"""Shared settings of procurement-web (``procurement_api.app_config``): demand reasons, SLA policy,
SG targets, mail templates, LEC reviewers (Master Code and Purchaser contacts: api/routes/contacts.py)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import app_config as svc
from procurement_api.api.auth import CurrentUser
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.models import AppConfig

router = APIRouter(prefix="/api/v1/config", tags=["Settings"])
Db = Annotated[AsyncSession, Depends(get_session)]


class ConfigOut(BaseModel):
    value: Any
    #: Name it when saving.
    version: int
    updated_at: datetime
    updated_by: str


class ConfigList(BaseModel):
    #: Saved settings by key; a key not saved yet is missing (the web uses its default).
    items: dict[str, ConfigOut]


class ConfigIn(BaseModel):
    #: null for a key not saved yet.
    version: int | None = None
    value: Any


def _out(row: AppConfig) -> ConfigOut:
    return ConfigOut(value=row.value, version=row.version, updated_at=row.updated_at, updated_by=row.updated_by)


@router.get("", response_model=ConfigList, summary="Read the settings")
async def list_config(_user: CurrentUser, db: Db) -> ConfigList:
    return ConfigList(items={r.key: _out(r) for r in await svc.list_config(db)})


@router.put("/{key}", response_model=ConfigOut, summary="Save a setting")
async def save_config(key: str, body: ConfigIn, request: Request, user: CurrentUser, db: Db) -> ConfigOut:
    return _out(await svc.save(db, await current_actor(request, db, user), key, body.version, body.value))
