"""Command line: ``procurement-api serve | migrate | downgrade``."""

from __future__ import annotations

import logging
from typing import Annotated

import typer

from procurement_api import schema_migrations
from procurement_api.errors import AppError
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
    """Start the REST API (applies pending migrations first unless --no-migrate)."""
    import uvicorn

    _configure_logging()
    settings = get_settings()
    if migrate:
        schema_migrations.upgrade(settings.database_url)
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


@app.command()
def downgrade(revision: Annotated[str, typer.Argument(help="Target revision, e.g. -1")]) -> None:
    """Revert database migrations down to REVISION."""
    _configure_logging()
    schema_migrations.downgrade(get_settings().database_url, revision)
    typer.echo(f"Database downgraded to {revision}.")


@app.command("seed-sample")
def seed_sample_cmd(
    if_empty: Annotated[
        bool, typer.Option("--if-empty", help="Do nothing (no error) when the database holds data")
    ] = False,
) -> None:
    """Load the sample master data and People into an empty database (profile 'sample' only)."""
    import asyncio

    from procurement_api.sample_seed import seed_sample

    _configure_logging()
    settings = get_settings()
    if settings.profile != "sample":
        typer.echo("seed-sample runs only with PROCUREMENT_API_PROFILE=sample.", err=True)
        raise typer.Exit(2)
    schema_migrations.upgrade(settings.database_url)
    try:
        result = asyncio.run(seed_sample(settings.database_url, if_empty=if_empty))
    except AppError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(1) from exc
    if result.skipped:
        typer.echo("Sample seed skipped: the database already holds data."
                   + (" Loaded what was missing: " + ", ".join(f"{k} {v}" for k, v in result.loaded.items())
                      if result.loaded else ""))
    else:
        typer.echo("Sample seed loaded: " + ", ".join(f"{k} {v}" for k, v in result.loaded.items()))


def main() -> None:
    app()


if __name__ == "__main__":
    main()
