"""Guard against drift between the committed OpenAPI document and the application."""

from pathlib import Path

import yaml

from opsflow.api.main import create_app

SPEC_PATH = Path(__file__).resolve().parents[2] / "openapi" / "openapi.yaml"


def test_committed_openapi_matches_application() -> None:
    committed = yaml.safe_load(SPEC_PATH.read_text(encoding="utf-8"))
    live = create_app().openapi()

    def operations(spec: dict) -> set[tuple[str, str]]:
        return {
            (path, method)
            for path, item in spec.get("paths", {}).items()
            for method in item
            if method in {"get", "post", "put", "patch", "delete"}
        }

    assert operations(committed) == operations(live), (
        "openapi/openapi.yaml is out of date - run: python scripts/export_openapi.py"
    )
