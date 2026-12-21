"""FastAPI application factory. Errors are answered as RFC 7807 problem+json, like ops-workflow."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from ems_auth.errors import LoginError
from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from procurement_api import __version__, call_log
from procurement_api.api.routes import (
    app_config,
    assistant,
    auth,
    auth_windows,
    common_items,
    contacts,
    drawings,
    ebom,
    ems_po,
    health,
    items,
    mail,
    master_data,
    ops,
    ops_actions,
    ops_data,
    org,
    personnel,
    replenishment,
    requisitions,
    system,
    users,
)
from procurement_api.auth.authenticator import Authenticator
from procurement_api.auth.windows import WindowsAuthenticator
from procurement_api.db import create_engine, create_sessionmaker
from procurement_api.directory import OpsflowDirectory
from procurement_api.drawings import DrawingStore, OpsflowFdm
from procurement_api.ems_po_sync import EmsPoScheduler, EmsPoSyncManager, resolve_tz
from procurement_api.errors import AppError
from procurement_api.item_daily import DailyItemRefreshScheduler, DailySchedule
from procurement_api.item_status import DailyRefreshInfo, ItemStatusRefreshManager
from procurement_api.item_sync import ItemSyncManager
from procurement_api.mailer import OpsflowMail
from procurement_api.ops_connectors import ConnectorChecker
from procurement_api.ops_console import OpsConsole
from procurement_api.settings import Settings, get_settings

logger = logging.getLogger("procurement_api")

_CODES = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    422: "UNPROCESSABLE_ENTITY",
    500: "INTERNAL_ERROR",
    503: "SERVICE_UNAVAILABLE",
}


def problem(
    request: Request,
    status_code: int,
    detail: str,
    *,
    code: str | None = None,
    headers: dict[str, str] | None = None,
    **extra: Any,
) -> JSONResponse:
    err_code = code or _CODES.get(status_code, "ERROR")
    return JSONResponse(
        status_code=status_code,
        media_type="application/problem+json",
        headers=headers,
        content={
            "type": f"https://procurement-api.dev/errors/{err_code.lower()}",
            "title": detail,
            "status": status_code,
            "detail": detail,
            "code": err_code,
            "instance": request.url.path,
            **extra,
        },
    )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    engine = create_engine(settings.database_url)
    app.state.engine = engine
    app.state.sessionmaker = create_sessionmaker(engine)
    daily_scheduler = DailyItemRefreshScheduler(
        app.state.sessionmaker,
        app.state.directory,
        app.state.item_daily_refresh_info,
        DailySchedule(
            enabled=settings.price_daily_enabled,
            daily_at=settings.price_daily_at,
            tz_name=settings.platform_timezone,
            min_age_seconds=settings.price_min_age_seconds,
            detail_interval_seconds=settings.price_detail_interval_seconds,
            interlock_batch_size=settings.price_interlock_batch_size,
            watch_days=settings.watch_days,
            state_path=Path(settings.drawings_dir).parent / "daily_refresh_state.json",
        ),
    )
    app.state.item_daily_scheduler = daily_scheduler
    daily_scheduler.start()
    # EMS PO tracking: one sync run at a time, started by hand or by its schedule (off by default).
    app.state.ems_po_sync = EmsPoSyncManager(
        app.state.sessionmaker, app.state.directory, resolve_tz(settings.platform_timezone)
    )
    ems_po_scheduler = EmsPoScheduler(app.state.ems_po_sync, app.state.sessionmaker)
    ems_po_scheduler.start()
    try:
        yield
    finally:
        await ems_po_scheduler.shutdown()
        await app.state.ems_po_sync.shutdown()
        await daily_scheduler.shutdown()
        await app.state.item_sync.shutdown()
        await app.state.item_status_refresh.shutdown()
        for svc in (app.state.directory, app.state.fdm, app.state.mailer, app.state.ops_console):
            close_fn = getattr(svc, "aclose", None)
            if callable(close_fn):
                await close_fn()
        await engine.dispose()


def create_app(
    settings: Settings | None = None,
    authenticator: Authenticator | None = None,
    directory: OpsflowDirectory | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(
        title="Procurement API",
        version=__version__,
        description="Backend of procurement-web: requisitions, master data and replenishment.",
        openapi_url="/api/v1/openapi.json",
        docs_url=None,
        redoc_url=None,
        lifespan=lifespan,
    )
    app.state.settings = settings
    call_log.configure(settings.call_log_dir)
    app.state.authenticator = authenticator or Authenticator(settings.auth)
    app.state.login_lock = asyncio.Lock()
    app.state.windows_auth = WindowsAuthenticator(settings.auth.windows_domains)
    # EMS employee directory, through ops-workflow.
    app.state.directory = directory or OpsflowDirectory(
        settings.opsflow.url, settings.opsflow.api_key,
        timeout_seconds=settings.opsflow.timeout_seconds,
    )
    # FDM drawing images, through ops-workflow; stored as WebP files.
    app.state.fdm = OpsflowFdm(settings.opsflow.url, settings.opsflow.api_key)
    app.state.mailer = OpsflowMail(settings.opsflow.url, settings.opsflow.api_key)
    # Operations area of super admins: ops-workflow with its own key (api/routes/ops.py).
    app.state.ops_console = OpsConsole(settings.opsflow.url, settings.opsflow.admin_api_key,
                                       timeout_seconds=settings.opsflow.timeout_seconds)
    app.state.ops_connectors = ConnectorChecker(settings)
    app.state.drawing_store = DrawingStore(settings.drawings_dir)
    app.state.item_sync = ItemSyncManager()
    app.state.item_status_refresh = ItemStatusRefreshManager()
    app.state.item_daily_refresh_info = DailyRefreshInfo(
        enabled=settings.price_daily_enabled,
        daily_at=settings.price_daily_at,
        timezone=settings.platform_timezone,
    )

    # Swagger UI served from local files: the intranet may have no CDN access.
    static_dir = Path(__file__).parent / "static"
    app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

    @app.get("/api/v1/docs", include_in_schema=False)
    async def swagger_ui() -> HTMLResponse:
        return get_swagger_ui_html(
            openapi_url=app.openapi_url or "/api/v1/openapi.json",
            title=f"{app.title} - Swagger UI",
            swagger_js_url="/static/swagger-ui-bundle.js",
            swagger_css_url="/static/swagger-ui.css",
        )

    app.add_middleware(GZipMiddleware, minimum_size=1000)
    origins = list(settings.cors_origins) or ["*"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials="*" not in origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return problem(
            request,
            exc.status_code,
            str(exc.detail),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        return problem(
            request,
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Request validation failed",
            errors=[
                {"loc": list(e.get("loc", [])), "msg": e.get("msg"), "type": e.get("type")}
                for e in exc.errors()
            ],
        )

    @app.exception_handler(AppError)
    async def app_error(request: Request, exc: AppError) -> JSONResponse:
        return problem(request, exc.status_code, exc.detail, code=exc.code, **exc.extra)

    @app.exception_handler(LoginError)
    async def login_error(request: Request, exc: LoginError) -> JSONResponse:
        return problem(request, exc.status_code, exc.detail, code=exc.code)

    @app.exception_handler(Exception)
    async def unhandled_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return problem(request, status.HTTP_500_INTERNAL_SERVER_ERROR, "Internal server error")

    app.include_router(health.router)
    app.include_router(system.router)
    app.include_router(auth.router)
    app.include_router(auth_windows.router)
    app.include_router(users.router)
    app.include_router(personnel.router)
    app.include_router(master_data.router)
    app.include_router(org.router)
    app.include_router(drawings.router)
    app.include_router(mail.router)
    app.include_router(items.router)
    app.include_router(ems_po.router)
    app.include_router(requisitions.router)
    app.include_router(replenishment.router)
    app.include_router(ebom.router)
    app.include_router(common_items.router)
    app.include_router(app_config.router)
    app.include_router(contacts.router)
    app.include_router(assistant.router)
    app.include_router(ops.router)
    app.include_router(ops_actions.router)
    app.include_router(ops_data.router)
    return app


def app_factory() -> FastAPI:
    """Entry point for uvicorn (``--factory``): settings are read at startup."""
    return create_app()
