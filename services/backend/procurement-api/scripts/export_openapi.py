"""Regenerate openapi/openapi.yaml from the FastAPI application.

Usage (from services/backend/procurement-api):  python scripts/export_openapi.py
"""

from pathlib import Path

import yaml

from procurement_api.api.main import create_app
from procurement_api.settings import Settings

TARGET = Path(__file__).resolve().parent.parent / "openapi" / "openapi.yaml"


def render() -> str:
    spec = create_app(Settings()).openapi()
    return yaml.safe_dump(spec, sort_keys=False, allow_unicode=True)


def main() -> None:
    TARGET.write_text(render(), encoding="utf-8")
    print(f"Wrote {TARGET}")


if __name__ == "__main__":
    main()
