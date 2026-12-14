"""FastAPI application initialization with RFC 7807 error handling."""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from opsflow import call_log
from opsflow.api.routes import (
    database,
    datasets,
    edms,
    ems,
    fdm,
    health,
    mail,
    metrics,
    runs,
    webhooks,
    workflows,
)
from opsflow.core.errors import OpsflowError
from opsflow.read_models.storage import ReadModelStorage
from opsflow.runtime import EngineRuntime
from opsflow.settings import get_settings
from opsflow.store.repository import RunRepository

logger = logging.getLogger("opsflow.api")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Startup and shutdown lifecycle."""
    settings = get_settings()
    call_log.configure_from_env()
    repo = RunRepository(settings.database_url)
    await repo.init_db()

    read_models = ReadModelStorage(repo)
    await read_models.init_tables()

    workflows.APP_REPO = repo
    workflows.APP_READ_MODELS = read_models
    runtime = EngineRuntime(repo, read_models, workflows.WORKFLOW_REGISTRY, settings)
    workflows.APP_RUNTIME = runtime

    try:
        _loaded, errors = runtime.load_workflows()
        for err in errors:
            logger.warning("Failed to load workflow %s: %s", err["file"], err["error"])
    except FileNotFoundError as exc:
        logger.warning("%s - starting with an empty workflow registry", exc)

    await runtime.start()
    try:
        yield
    finally:
        await runtime.shutdown()
        await repo.engine.dispose()


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    settings = get_settings()
    app = FastAPI(
        title="Opsflow Workflow Engine API (Component 1)",
        version="1.1.0",
        description="Public REST API for Component 1 (Core Workflow & Integration Engine) of the Operations Management System.",
        openapi_url="/api/v1/openapi.json",
        docs_url=None,
        redoc_url="/redoc",
        lifespan=lifespan,
    )

    static_dir = Path(__file__).parent / "static"
    if static_dir.exists():
        app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

        @app.get("/docs", include_in_schema=False)
        @app.get("/api/v1/docs", include_in_schema=False)
        async def custom_swagger_ui_html() -> HTMLResponse:
            return get_swagger_ui_html(
                openapi_url=app.openapi_url or "/api/v1/openapi.json",
                title=f"{app.title} - Swagger UI",
                swagger_js_url="/static/swagger-ui-bundle.js",
                swagger_css_url="/static/swagger-ui.css",
            )

    origins = list(settings.cors_origins) or ["*"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        # Credentials cannot be combined with a wildcard origin.
        allow_credentials="*" not in origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    code_map = {
        400: "BAD_REQUEST",
        401: "UNAUTHORIZED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        422: "UNPROCESSABLE_ENTITY",
        503: "SERVICE_UNAVAILABLE",
    }

    # RFC 7807 Error handlers
    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        err_code = code_map.get(exc.status_code, "ERROR")
        return JSONResponse(
            status_code=exc.status_code,
            media_type="application/problem+json",
            headers=getattr(exc, "headers", None),
            content={
                "type": f"https://opsflow.dev/errors/{err_code.lower()}",
                "title": exc.detail if isinstance(exc.detail, str) else "Error",
                "status": exc.status_code,
                "detail": str(exc.detail),
                "code": err_code,
                "instance": str(request.url.path),
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            media_type="application/problem+json",
            content={
                "type": "https://opsflow.dev/errors/unprocessable_entity",
                "title": "Request validation failed",
                "status": 422,
                "detail": "One or more request parameters are invalid",
                "code": "UNPROCESSABLE_ENTITY",
                "instance": str(request.url.path),
                "errors": [
                    {"loc": list(e.get("loc", [])), "msg": e.get("msg"), "type": e.get("type")}
                    for e in exc.errors()
                ],
            },
        )

    @app.exception_handler(OpsflowError)
    async def opsflow_error_handler(request: Request, exc: OpsflowError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            media_type="application/problem+json",
            content={
                "type": "https://opsflow.dev/errors/engine-error",
                "title": "Workflow Engine Error",
                "status": 400,
                "detail": exc.message,
                "code": exc.__class__.__name__,
                "instance": str(request.url.path),
            },
        )

    # Register routers
    app.include_router(health.router)
    app.include_router(workflows.router)
    app.include_router(runs.router)
    app.include_router(datasets.router)
    app.include_router(database.router)
    app.include_router(webhooks.router)
    app.include_router(metrics.router)
    app.include_router(edms.router, prefix="/api/v1")
    app.include_router(ems.router, prefix="/api/v1")
    app.include_router(fdm.router, prefix="/api/v1")
    app.include_router(mail.router, prefix="/api/v1")

    return app


app = create_app()
