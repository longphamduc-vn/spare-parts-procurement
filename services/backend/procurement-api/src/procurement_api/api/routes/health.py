"""Liveness and readiness probes (no API key)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from procurement_api import __version__
from procurement_api.schema_migrations import current_revision, head_revision

router = APIRouter(tags=["Health"])


@router.get("/health", summary="Liveness probe")
async def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}


@router.get("/ready", summary="Readiness probe: database reachable and fully migrated")
async def ready(request: Request) -> Any:
    engine: AsyncEngine = request.app.state.engine
    checks: dict[str, Any] = {}
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
            current = await conn.run_sync(current_revision)
        checks["database"] = "ok"
    except Exception as exc:  # any driver error means "not ready"
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "unavailable", "checks": {"database": f"error: {exc}"}},
        )

    head = head_revision()
    checks["migrations"] = {"current": current, "head": head}
    if current != head:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "unavailable",
                "checks": checks,
                "hint": "Run `procurement-api migrate`.",
            },
        )
    return {"status": "ready", "checks": checks}
