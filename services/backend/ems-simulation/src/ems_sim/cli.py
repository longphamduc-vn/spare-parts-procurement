"""Command Line Interface for the EMS Simulation Platform."""

import asyncio
import json

import typer
import uvicorn
from rich.console import Console
from rich.table import Table

from ems_sim.config import settings
from ems_sim.database.connection import close_db, get_session_factory, init_db
from ems_sim.database.repository import SimulationRepository
from ems_sim.registry.api_registry import ApiRegistry
from ems_sim.registry.dataset_registry import DatasetRegistry

cli_app = typer.Typer(
    name="ems-sim",
    help="Configuration-Driven API Simulation Platform for Nexacro EMS APIs",
    no_args_is_help=True,
)
console = Console()


@cli_app.command()
def start(
    host: str = typer.Option(settings.host, "--host", "-h", help="Bind host"),
    port: int = typer.Option(settings.port, "--port", "-p", help="Bind port"),
    reload: bool = typer.Option(False, "--reload", "-r", help="Auto reload on code change"),
):
    """Start the API simulation HTTP server."""
    console.print(
        f"[bold green]Starting EMS Simulation Server on http://{host}:{port}[/bold green]"
    )
    uvicorn.run("ems_sim.server.app:app", host=host, port=port, reload=reload)


@cli_app.command("endpoints")
def list_endpoints():
    """List all registered API endpoints."""
    registry = ApiRegistry()
    registry.load_from_directory(settings.catalog_dir / "apis")
    apis = registry.list_all()

    table = Table(
        title="Registered Nexacro EMS API Endpoints", show_header=True, header_style="bold cyan"
    )
    table.add_column("API ID", style="dim")
    table.add_column("Domain")
    table.add_column("Method", justify="center")
    table.add_column("Path", style="green")
    table.add_column("Strategy")
    table.add_column("Handler", style="yellow")

    for a in sorted(apis, key=lambda x: (x.domain, x.endpoint.path)):
        table.add_row(
            a.id,
            a.domain,
            a.endpoint.method,
            a.endpoint.path,
            a.execution.type,
            a.execution.handler or "-",
        )

    console.print(table)
    console.print(f"[bold cyan]Total Registered APIs: {len(apis)}[/bold cyan]")


@cli_app.command("datasets")
def list_datasets():
    """List all reusable dataset schemas."""
    registry = DatasetRegistry()
    registry.load_from_directory(settings.catalog_dir / "datasets")
    datasets = registry.list_all()

    table = Table(title="Dataset Schema Catalog", show_header=True, header_style="bold magenta")
    table.add_column("Dataset ID", style="dim")
    table.add_column("Name")
    table.add_column("Columns Count", justify="right")
    table.add_column("Columns Sample", style="cyan")

    for d in sorted(datasets, key=lambda x: x.id):
        sample_cols = ", ".join(d.column_names[:5]) + ("..." if len(d.column_names) > 5 else "")
        table.add_row(d.id, d.name, str(len(d.columns)), sample_cols)

    console.print(table)
    console.print(f"[bold magenta]Total Dataset Schemas: {len(datasets)}[/bold magenta]")


@cli_app.command("seed")
def seed_database():
    """Seed SQLite simulation database from catalog/seed_data.json."""

    async def _run_seed():
        await init_db()
        seed_path = settings.catalog_dir / "seed_data.json"
        if not seed_path.exists():
            console.print(f"[red]Seed data file not found at {seed_path}[/red]")
            return
        with open(seed_path, encoding="utf-8") as f:
            data = json.load(f)

        session_factory = get_session_factory()
        async with session_factory() as session:
            repo = SimulationRepository(session)
            await repo.seed_data(data)
        await close_db()
        console.print("[bold green]Database seeded successfully![/bold green]")

    asyncio.run(_run_seed())


samples_app = typer.Typer(help="Capture real EMS answers (through ops-workflow) as sample scenarios.",
                          no_args_is_help=True)
cli_app.add_typer(samples_app, name="samples")
DEFAULT_WORKFLOW_PATH = settings.catalog_dir.parents[1] / "ops-workflow" / "workflows" / "ems-sample-capture.yml"


@samples_app.command("workflow")
def samples_workflow(
    out: str = typer.Option(str(DEFAULT_WORKFLOW_PATH), "--out", help="Where to write the capture workflow"),
):
    """Write ops-workflow's ems-sample-capture workflow from catalog/apis (read APIs only)."""
    from pathlib import Path

    from ems_sim.sample_capture import load_apis, readable, workflow_yaml

    apis = load_apis(settings.catalog_dir)
    Path(out).write_text(workflow_yaml(apis), encoding="utf-8")
    console.print(f"[green]{out}[/green]: {len(readable(apis))} read APIs of {len(apis)}")


@samples_app.command("collect")
def samples_collect(
    plan: str = typer.Argument(..., help="Plan YAML: the requests to capture (see catalog/samples/plan.example.yaml)"),
    opsflow_url: str = typer.Option("http://127.0.0.1:8000", "--opsflow-url", envvar="OPSFLOW_URL"),
    api_key: str = typer.Option("", "--api-key", envvar="OPSFLOW_API_KEY", help="Scopes runs:trigger, runs:read"),
    out_dir: str = typer.Option("", "--out-dir", help="Default: catalog/scenarios"),
    dry_run: bool = typer.Option(False, "--dry-run", help="Capture and check, write nothing"),
):
    """Run the capture workflow for each request of the plan; write anonymized scenarios (YAML)."""
    from pathlib import Path

    import httpx

    from ems_sim.sample_capture import collect, load_plan

    headers = {"X-API-Key": api_key} if api_key else {}
    with httpx.Client(base_url=opsflow_url, headers=headers, timeout=120) as client:
        results = collect(load_plan(Path(plan)), settings.catalog_dir, client,
                          Path(out_dir) if out_dir else None, dry_run=dry_run)
    for name, outcome in results:
        ok = outcome.endswith(".yaml")
        console.print(f"{'[green]' if ok else '[red]'}{name}[/]: {outcome}")
    if not all(o.endswith(".yaml") for _, o in results):
        raise typer.Exit(1)



@samples_app.command("import")
def samples_import(
    trace: str = typer.Argument(..., help="Browser capture (nexacro_api_*.yaml)"),
    name: str = typer.Option("trace", "--name", help="Scenario name prefix: <api_id>.sample.<name>-<call>"),
    anonymize: bool = typer.Option(False, "--anonymize", help="Hide names, e-mails, phones and ids first"),
    dry_run: bool = typer.Option(False, "--dry-run", help="List the files, write nothing"),
):
    """Import a browser capture: new APIs (with fixture) and one sample scenario per request."""
    from pathlib import Path

    from ems_sim.trace_import import import_trace

    written = import_trace(Path(trace), settings.catalog_dir, name=name, anonymize=anonymize, dry_run=dry_run)
    for path in written:
        console.print(f"[green]{path}[/green]")
    console.print(f"{len(written)} file(s) {'to write' if dry_run else 'written'}")

def main():
    cli_app()


if __name__ == "__main__":
    main()
