"""Regenerate openapi/openapi.yaml from the FastAPI application.

Usage (from services/backend/ops-workflow):  python scripts/export_openapi.py
"""

from pathlib import Path

import yaml

from opsflow.api.main import create_app

TARGET = Path(__file__).resolve().parent.parent / "openapi" / "openapi.yaml"


def render() -> str:
    return yaml.safe_dump(create_app().openapi(), sort_keys=False, allow_unicode=True)


def main() -> None:
    TARGET.write_text(render(), encoding="utf-8")
    print(f"Wrote {TARGET}")


if __name__ == "__main__":
    main()
