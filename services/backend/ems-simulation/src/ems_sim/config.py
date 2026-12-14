"""Configuration module for the EMS Simulation Platform."""

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Platform runtime settings."""

    model_config = SettingsConfigDict(env_prefix="EMS_SIM_", env_file=".env", extra="ignore")

    app_name: str = "EMS API Simulation Platform"
    environment: str = "development"
    debug: bool = True

    host: str = "0.0.0.0"
    port: int = 9000  # Default port matching observed EMS backend port

    database_url: str = "sqlite+aiosqlite:///ems_simulation.db"
    echo_sql: bool = False

    catalog_dir: Path = Field(
        default_factory=lambda: Path(__file__).resolve().parent.parent.parent / "catalog"
    )

    log_level: str = "INFO"
    record_payloads: bool = True
    strict_request_validation: bool = True

    # Simulated SSO (docs/sso-simulation-and-api-data-plan.md): the SSO agent's WebSocket (the real
    # agent listens on 28083, so 28084 by default; 0 = do not start it) and the user logged in to
    # SSO when the simulator starts (empty = nobody: the agent answers LOGOUT).
    sso_agent_host: str = "127.0.0.1"
    sso_agent_port: int = 28084
    sso_user: str = "ops_user"

    # Address of this simulator as a browser reaches it: the items' fdmUrl links point here.
    public_url: str = "http://127.0.0.1:9000"
    # FDM fab id the simulated drawings carry (as FDM_FAB of ops-workflow).
    fdm_fab: str = "10001"

    # ops-workflow's workflows: the demo page lists which EMS APIs they call (missing = none listed).
    opsflow_workflows_dir: Path = Field(
        default_factory=lambda: Path(__file__).resolve().parents[3] / "ops-workflow" / "workflows"
    )


settings = Settings()
