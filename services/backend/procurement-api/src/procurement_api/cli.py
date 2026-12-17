"""Command line: ``procurement-api serve | migrate | seed-sample | downgrade``."""

from __future__ import annotations

import asyncio
import logging
from typing import Annotated

import typer

from procurement_api import schema_migrations
from procurement_api.ems_binding import EmsBindingError, check_ems_binding
from procurement_api.settings import get_settings

app = typer.Typer(help="procurement-api: backend of procurement-web.", no_args_is_help=True)


def _configure_logging() -> None:
    logging.basicConfig(
        level=get_settings().log_level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )


@app.command()
def serve(
    host: Annotated[str, typer.Option(help="Host to bind")] = "0.0.0.0",
    port: Annotated[int, typer.Option(help="Port to listen on")] = 8100,
    reload: Annotated[bool, typer.Option(help="Auto-reload on code changes (development)")] = False,
    migrate: Annotated[
        bool, typer.Option("--migrate/--no-migrate", help="Apply database migrations first")
    ] = True,
) -> None:
    """Start the REST API (applies pending migrations first unless --no-migrate).
    Refuses to start when the database belongs to another EMS (``ems_binding``)."""
    import uvicorn

    _configure_logging()
    settings = get_settings()
    if migrate:
        schema_migrations.upgrade(settings.database_url)
    try:
        asyncio.run(check_ems_binding(settings.database_url, settings.auth.ems_base_url))
    except EmsBindingError as exc:
        typer.echo(f"procurement-api: {exc}", err=True)
        raise typer.Exit(1) from exc
    uvicorn.run(
        "procurement_api.api.main:app_factory",
        factory=True,
        host=host,
        port=port,
        reload=reload,
        log_level=settings.log_level.lower(),
    )


@app.command("migrate")
def migrate_cmd(
    revision: Annotated[str, typer.Argument(help="Target revision")] = "head",
) -> None:
    """Apply database migrations up to REVISION (default: head)."""
    _configure_logging()
    schema_migrations.upgrade(get_settings().database_url, revision)
    typer.echo(f"Database migrated to {revision}.")


@app.command("seed-sample")
def seed_sample_cmd() -> None:
    """Add the sample data (seed/sample) to the database: only missing rows, never changes one.
    Refused when EMS or SSO is the real one: sample rows must never reach a real database."""
    from ems_auth.config import simulator_hosts

    from procurement_api.sample_seed import seed_sample

    _configure_logging()
    settings = get_settings()
    if not simulator_hosts(settings.auth):
        typer.echo("procurement-api: EMS is the real one here; the sample data is only for "
                   "the simulator.", err=True)
        raise typer.Exit(1)
    schema_migrations.upgrade(settings.database_url)
    try:
        asyncio.run(check_ems_binding(settings.database_url, settings.auth.ems_base_url))
    except EmsBindingError as exc:
        typer.echo(f"procurement-api: {exc}", err=True)
        raise typer.Exit(1) from exc
    typer.echo(asyncio.run(seed_sample(settings.database_url)).line())


@app.command()
def downgrade(revision: Annotated[str, typer.Argument(help="Target revision, e.g. -1")]) -> None:
    """Revert database migrations down to REVISION."""
    _configure_logging()
    schema_migrations.downgrade(get_settings().database_url, revision)
    typer.echo(f"Database downgraded to {revision}.")


def main() -> None:
    app()


if __name__ == "__main__":
    main()
