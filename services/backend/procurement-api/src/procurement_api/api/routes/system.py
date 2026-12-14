"""Authenticated system endpoints."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from procurement_api.api.auth import Consumer

router = APIRouter(prefix="/api/v1", tags=["System"])


class WhoAmI(BaseModel):
    consumer_id: str
    is_admin: bool


@router.get("/me", response_model=WhoAmI, summary="Check the API key and show who it belongs to")
async def me(consumer: Consumer) -> WhoAmI:
    return WhoAmI(consumer_id=consumer.consumer_id, is_admin=consumer.is_admin)
