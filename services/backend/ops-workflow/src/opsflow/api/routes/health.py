"""Health and readiness probes."""

from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from opsflow.api.routes import workflows

router = APIRouter(tags=["Health"])


@router.get("/health", summary="Liveness probe")
async def health_check() -> dict[str, str]:
    """Check service liveness (unauthenticated)."""
    return {"status": "ok"}


@router.get("/ready", summary="Readiness probe", response_model=None)
async def readiness_check() -> dict[str, Any] | JSONResponse:
    """Check that the database is reachable (unauthenticated)."""
    repo = workflows.APP_REPO
    if repo is None:
        return JSONResponse(status_code=503, content={"status": "starting"})
    try:
        async with repo.engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:
        return JSONResponse(
            status_code=503, content={"status": "unavailable", "reason": exc.__class__.__name__}
        )
    return {"status": "ready"}
